// Builds the real-world map the game runs on:
//   1. rasterises Natural Earth land outlines into a land/sea grid,
//   2. opens canals and narrow straits by hand (content/geography.json),
//   3. snaps every port in content/world.json to open sea,
//   4. finds a sea lane between every pair of ports: the fastest one, plus a
//      safer one where pirates or storms make the fastest risky,
//   5. writes content/map.json, which the server loads at start.
//
// Run after changing ports or geography:
//   node scripts/build-map.ts <path to ne_50m_land.geojson> [preview.png]
// The land file is Natural Earth's public-domain ne_50m_land.geojson
// (github.com/nvkelso/natural-earth-vector). Only the generated grid is committed.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync, crc32 } from "node:zlib";

const ROOT = join(import.meta.dirname, "..");
const [landFile, previewFile] = process.argv.slice(2);
if (!landFile) {
  console.error("usage: node scripts/build-map.ts <ne_50m_land.geojson> [preview.png]");
  process.exit(1);
}
const started = Date.now();

// --- Grid: equirectangular, 0.25 degrees per cell; longitude wraps around.
const CELL = 0.25;
const LON0 = -180, LAT0 = 80, LAT1 = -60;            // Antarctica and the high Arctic are left out
const W = Math.round(360 / CELL), H = Math.round((LAT0 - LAT1) / CELL);
const KM = 111.2 * CELL;                              // north-south size of a cell in km

const toCell = (lat: number, lon: number): [number, number] => [(lon - LON0) / CELL, (LAT0 - lat) / CELL];
const latOf = (y: number) => LAT0 - (y + 0.5) * CELL;
const lonOf = (x: number) => LON0 + (x + 0.5) * CELL;
const wrap = (x: number) => ((x % W) + W) % W;
const idx = (x: number, y: number) => y * W + wrap(x);

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2
    + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

// --- 1. Land: even-odd scanline fill of every ring, sampled at cell centres.
const geo = JSON.parse(readFileSync(landFile, "utf8"));
const rings: [number, number][][] = [];
for (const f of geo.features) {
  const g = f.geometry;
  const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
  for (const poly of polys) for (const ring of poly) rings.push(ring);
}
const land = new Uint8Array(W * H);
const crossings: number[][] = Array.from({ length: H }, () => []);
for (const ring of rings) {
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = toCell(ring[i][1], ring[i][0]), [x2, y2] = toCell(ring[i + 1][1], ring[i + 1][0]);
    if (y1 === y2) continue;
    const lo = Math.min(y1, y2), hi = Math.max(y1, y2);
    for (let y = Math.max(0, Math.ceil(lo - 0.5)); y < H && y + 0.5 < hi; y++)
      crossings[y].push(x1 + ((y + 0.5 - y1) / (y2 - y1)) * (x2 - x1));
  }
}
for (let y = 0; y < H; y++) {
  const xs = crossings[y].sort((a, b) => a - b);
  for (let i = 0; i + 1 < xs.length; i += 2)
    for (let x = Math.max(0, Math.ceil(xs[i] - 0.5)); x < W && x + 0.5 < xs[i + 1]; x++) land[y * W + x] = 1;
}

// --- 2. Hand-made geography.
interface Geography {
  channels: { name: string; toll?: number; path: [number, number][] }[];
  zones: { name: string; lat: number; lon: number; km: number; danger: number }[];
  landmarks: { name: string; lat: number; lon: number; km: number }[];
}
const G: Geography = JSON.parse(readFileSync(join(ROOT, "content", "geography.json"), "utf8"));

// Channels become a 4-connected trail of sea cells, so ships never squeeze diagonally between land.
const channelOf = new Map<number, number>();   // cell -> index into G.channels
G.channels.forEach((ch, ci) => {
  let px: number | null = null, py: number | null = null;
  const open = (x: number, y: number) => { land[idx(x, y)] = 0; channelOf.set(idx(x, y), ci); };
  for (let i = 0; i < ch.path.length - 1; i++) {
    const [ax, ay] = toCell(...ch.path[i]), [bx, by] = toCell(...ch.path[i + 1]);
    const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * 4) + 1;
    for (let s = 0; s <= steps; s++) {
      const x = Math.floor(ax + ((bx - ax) * s) / steps), y = Math.floor(ay + ((by - ay) * s) / steps);
      if (px !== null && py !== null && x !== px && y !== py) open(x, py);   // fill the corner
      open(x, y);
      px = x; py = y;
    }
  }
});

// Pack ice: no shipping north of 68°N. It is drawn as sea, but lanes stay out.
const ICE_ROWS = Math.ceil((LAT0 - 68) / CELL);
const isSea = (x: number, y: number) => y >= ICE_ROWS && y < H && land[idx(x, y)] === 0;

// Cells next to land cost a little more, so lanes keep off the coast unless they must hug it.
const coastal = new Uint8Array(W * H);
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    if (!isSea(x, y) || channelOf.has(idx(x, y))) continue;
    for (let dy = -1; dy <= 1 && !coastal[idx(x, y)]; dy++)
      for (let dx = -1; dx <= 1; dx++) if (y + dy >= 0 && y + dy < H && !isSea(x + dx, y + dy)) { coastal[idx(x, y)] = 1; break; }
  }

// Danger per cell from the zones (only the safe lane uses it while pathfinding).
const zoneDanger = new Float32Array(W * H);
for (const z of G.zones) {
  const [cx, cy] = toCell(z.lat, z.lon);
  const ry = Math.ceil(z.km / KM) + 1;
  for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(H, cy + ry); y++) {
    const rx = Math.ceil(z.km / (KM * Math.max(0.1, Math.cos((latOf(y) * Math.PI) / 180)))) + 1;
    for (let x = Math.floor(cx - rx); x < cx + rx; x++)
      if (haversine(latOf(y), lonOf(wrap(x)), z.lat, z.lon) <= z.km) zoneDanger[idx(x, y)] += z.danger;
  }
}

// The world ocean: everything reachable from the middle of the Pacific.
const ocean = new Uint8Array(W * H);
{
  const [sx, sy] = toCell(0, -150).map(Math.floor);
  const stack = [idx(sx, sy)];
  ocean[stack[0]] = 1;
  while (stack.length) {
    const c = stack.pop()!, x = c % W, y = (c - x) / W;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!isSea(nx, ny)) continue;
      const n = idx(nx, ny);
      if (!ocean[n]) { ocean[n] = 1; stack.push(n); }
    }
  }
}

// PEEK="north,west,south,east" prints that box as text, to tune channels:
// # land, . ocean, o sea cut off from the ocean, = channel.
if (process.env.PEEK) {
  const [n, w, s, e] = process.env.PEEK.split(",").map(Number);
  const [x0, y0] = toCell(n, w).map(Math.floor), [x1, y1] = toCell(s, e).map(Math.floor);
  for (let y = y0; y <= y1; y++) {
    let row = `${latOf(y).toFixed(2).padStart(7)} `;
    for (let x = x0; x <= x1; x++) {
      const c = idx(x, y);
      row += channelOf.has(c) ? "=" : land[c] ? "#" : ocean[c] ? "." : "o";
    }
    console.log(row);
  }
  console.log(`        lon ${lonOf(x0).toFixed(2)} .. ${lonOf(x1).toFixed(2)}`);
  process.exit(0);
}

// --- 3. Ports, snapped to the nearest ocean cell.
const world = JSON.parse(readFileSync(join(ROOT, "content", "world.json"), "utf8"));
const portIds = Object.keys(world.towns);
// Each port gets its own cell: two harbours up one narrow inlet must not share one.
const portCell: Record<string, number> = {};
const takenCells = new Set<number>();
for (const id of portIds) {
  const t = world.towns[id];
  const [fx, fy] = toCell(t.lat, t.lon);
  let best = -1, bestD = Infinity;
  for (let r = 0; r <= 12 && best < 0; r++)
    for (let y = Math.floor(fy) - r; y <= Math.floor(fy) + r; y++)
      for (let x = Math.floor(fx) - r; x <= Math.floor(fx) + r; x++) {
        if (y < 0 || y >= H || !ocean[idx(x, y)] || takenCells.has(idx(x, y))) continue;
        const d = Math.hypot(x + 0.5 - fx, y + 0.5 - fy);
        if (d < bestD) { bestD = d; best = idx(x, y); }
      }
  if (best < 0) throw new Error(`${id}: no open sea within 3 degrees of ${t.lat}, ${t.lon}`);
  portCell[id] = best;
  takenCells.add(best);
  if (bestD > 2) console.log(`  note: ${id} moved ${(bestD * KM).toFixed(0)} km to reach open sea`);
}

// --- 4. Lanes. One Dijkstra per port and cost function reaches every other port.
const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
function stepKm(y: number, dx: number, dy: number): number {
  const kx = KM * Math.cos((latOf(y) * Math.PI) / 180);
  return Math.hypot(dx * kx, dy * KM);
}

const dist = new Float64Array(W * H), from = new Int32Array(W * H);
const heapI = new Int32Array(W * H * 4), heapD = new Float64Array(W * H * 4);

function dijkstra(source: number, targets: Set<number>, cost: (c: number, km: number) => number): void {
  dist.fill(Infinity); from.fill(-1);
  let n = 0;
  const push = (i: number, d: number) => {
    let k = n++;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapD[p] <= d) break;
      heapI[k] = heapI[p]; heapD[k] = heapD[p]; k = p;
    }
    heapI[k] = i; heapD[k] = d;
  };
  const pop = () => {
    const top = heapI[0], i = heapI[--n], d = heapD[n];
    let k = 0;
    while (true) {
      let c = 2 * k + 1;
      if (c >= n) break;
      if (c + 1 < n && heapD[c + 1] < heapD[c]) c++;
      if (heapD[c] >= d) break;
      heapI[k] = heapI[c]; heapD[k] = heapD[c]; k = c;
    }
    heapI[k] = i; heapD[k] = d;
    return top;
  };
  dist[source] = 0; push(source, 0);
  let left = targets.size;
  while (n > 0 && left > 0) {
    const d0 = heapD[0], c = pop();
    if (d0 > dist[c]) continue;
    if (targets.has(c)) left--;
    const x = c % W, y = (c - x) / W;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (!isSea(nx, ny)) continue;
      if (dx && dy && (!isSea(nx, y) || !isSea(x, ny))) continue;   // no cutting corners
      const nc = idx(nx, ny);
      const d = d0 + cost(nc, stepKm(y, dx, dy));
      if (d < dist[nc]) { dist[nc] = d; from[nc] = c; push(nc, d); }
    }
  }
}

// Coasts cost a little more; so do the cold, stormy high latitudes (past 50°).
const highLat = new Float32Array(H).map((_, y) => 1 + Math.max(0, Math.abs(latOf(y)) - 50) / 8);
const fastCost = (c: number, km: number) => km * (coastal[c] ? 1.25 : 1) * highLat[(c - (c % W)) / W];
const safeCost = (c: number, km: number) => fastCost(c, km) * (1 + 40 * zoneDanger[c]);

// Cells from a to b, with x unwrapped so the line is continuous across the date line.
function trace(a: number, b: number): [number, number][] {
  const cells: number[] = [];
  for (let c = b; c !== -1; c = from[c]) { cells.push(c); if (c === a) break; }
  cells.reverse();
  const pts: [number, number][] = [];
  let shift = 0, prevX = cells[0] % W;
  for (const c of cells) {
    const x = c % W, y = (c - x) / W;
    if (x - prevX > W / 2) shift -= W;
    else if (prevX - x > W / 2) shift += W;
    prevX = x;
    pts.push([x + shift, y]);
  }
  return pts;
}

// Straight stretches where the line stays at sea, so lanes look sailed, not stepped.
function clearLine(a: [number, number], b: [number, number]): boolean {
  const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 3);
  for (let s = 1; s < steps; s++) {
    const x = a[0] + 0.5 + ((b[0] - a[0]) * s) / steps, y = a[1] + 0.5 + ((b[1] - a[1]) * s) / steps;
    if (!isSea(Math.floor(x), Math.floor(y))) return false;
  }
  return true;
}
// Walk forward while the straight line stays at sea; a few more tries past the first
// failure catch lines that clip a headland and then clear it.
function simplify(pts: [number, number][]): [number, number][] {
  const out = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let j = i + 1, misses = 0;
    for (let k = i + 2; k < pts.length && misses < 12; k += 2) {
      if (clearLine(pts[i], pts[k])) { j = k; misses = 0; } else misses++;
    }
    if (j < pts.length - 1 && j + 1 < pts.length && clearLine(pts[i], pts[j + 1])) j++;
    out.push(pts[j]);
    i = j;
  }
  return out.map(([x, y]) => [Math.round((x + 0.5) * 10) / 10, Math.round((y + 0.5) * 10) / 10]);
}

function describe(pts: [number, number][]) {
  let km = 0;
  const zones = new Set<number>(), channels = new Set<number>(), marks = new Set<number>();
  pts.forEach(([x, y], i) => {
    const c = idx(x, y), lat = latOf(y), lon = lonOf(wrap(x));
    if (i) km += stepKm(y, Math.sign(x - pts[i - 1][0]), Math.sign(y - pts[i - 1][1]));
    if (channelOf.has(c)) channels.add(channelOf.get(c)!);
    if (zoneDanger[c]) G.zones.forEach((z, zi) => { if (haversine(lat, lon, z.lat, z.lon) <= z.km) zones.add(zi); });
    if (i % 4 === 0) G.landmarks.forEach((m, mi) => { if (haversine(lat, lon, m.lat, m.lon) <= m.km) marks.add(mi); });
  });
  const danger = 1 - [...zones].reduce((p, zi) => p * (1 - G.zones[zi].danger), 1);
  const toll = [...channels].reduce((s, ci) => s + (G.channels[ci].toll ?? 0), 0);
  const mark = G.landmarks.findIndex((_, mi) => marks.has(mi));
  return {
    km: Math.round(km), danger: Math.round(danger * 1000) / 1000, toll,
    name: mark >= 0 ? G.landmarks[mark].name : "the open-sea route",
    hazards: [...zones].map(zi => G.zones[zi].name),
  };
}

const E = world.economy;
const roads: Record<string, unknown> = {};
const targetCells = new Set(Object.values(portCell));
const paths: Record<string, [number, number][]> = {};
const fastest: Record<string, ReturnType<typeof describe>> = {};
const road = (lane: string, d: ReturnType<typeof describe>, pts: [number, number][]) => {
  paths[lane] = simplify(pts);
  roads[lane] = {
    name: d.name, kind: "sea", km: d.km,
    minutes: Math.round((E.portMinutes + d.km / E.kmPerMinute) * 10) / 10,
    danger: d.danger, ...(d.toll ? { toll: d.toll } : {}), ...(d.hazards.length ? { hazards: d.hazards } : {}),
  };
};
// Each lane is traced, described and simplified straight away, so only the
// finished lanes are kept in memory.
let extra = 0, done = 0;
for (const variant of ["fast", "safe"] as const) {
  for (let i = 0; i < portIds.length; i++) {
    dijkstra(portCell[portIds[i]], targetCells, variant === "fast" ? fastCost : safeCost);
    for (let j = i + 1; j < portIds.length; j++) {
      const a = portIds[i], b = portIds[j], id = `${a}-${b}`;
      if (from[portCell[b]] === -1) throw new Error(`no sea route from ${a} to ${b}`);
      const pts = trace(portCell[a], portCell[b]), d = describe(pts);
      if (variant === "fast") { fastest[id] = d; road(id, d, pts); continue; }
      // Offer the safer lane only when it is really safer and really a different way round.
      const f = fastest[id];
      if (f.danger - d.danger >= 0.02 && d.km > f.km * 1.05) { road(`${id}-2`, d, pts); extra++; }
    }
    if (++done % 40 === 0) console.log(`  ${done} of ${portIds.length * 2} searches · ${((Date.now() - started) / 1000).toFixed(0)} s`);
  }
}
const lanes = fastest;

// --- 5. Write content/map.json (grid, ports, lane facts) and content/lanes.json (lane shapes).
// The land grid is a base64 bitset, row by row.
const bits = new Uint8Array(Math.ceil((W * H) / 8));
for (let i = 0; i < W * H; i++) if (land[i]) bits[i >> 3] |= 1 << (i & 7);
const ports = Object.fromEntries(portIds.map(id => {
  const c = portCell[id], x = c % W;
  return [id, [x + 0.5, (c - x) / W + 0.5]];
}));
writeFileSync(join(ROOT, "content", "map.json"), JSON.stringify({
  _note: "Generated by scripts/build-map.ts from Natural Earth (public domain). Do not edit by hand.",
  grid: { width: W, height: H, cell: CELL, lon0: LON0, lat0: LAT0, land: Buffer.from(bits).toString("base64") },
  ports, roads,
}));
// Lane shapes are only needed when a ship sails one, so the server keeps them
// and hands them out one at a time.
writeFileSync(join(ROOT, "content", "lanes.json"), JSON.stringify(paths));
console.log(`grid ${W} x ${H}, ${rings.length} rings · ${portIds.length} ports · ${Object.keys(lanes).length} lanes + ${extra} safer alternatives · ${((Date.now() - started) / 1000).toFixed(1)} s`);

// --- Optional preview image: sea, land, danger zones, ports and lanes.
if (previewFile) {
  const rgb = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const col = land[i] ? [74, 90, 60] : zoneDanger[i] ? [70, 40, 60] : coastal[i] ? [40, 70, 110] : [24, 44, 80];
    rgb.set(col, i * 3);
  }
  const dot = (x: number, y: number, col: number[]) => { if (y >= 0 && y < H) rgb.set(col, idx(Math.floor(x), Math.floor(y)) * 3); };
  for (const [id, path] of Object.entries(paths)) {
    const col = id.endsWith("-2") ? [120, 220, 140] : [240, 200, 80];
    for (let k = 0; k < path.length - 1; k++) {
      const [ax, ay] = path[k], [bx, by] = path[k + 1];
      const steps = Math.ceil(Math.hypot(bx - ax, by - ay)) + 1;
      for (let s = 0; s <= steps; s++) dot(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps, col);
    }
  }
  for (const [x, y] of Object.values(ports)) for (let d = -2; d <= 2; d++) { dot(x + d, y, [255, 80, 80]); dot(x, y + d, [255, 80, 80]); }
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) raw.set(rgb.subarray(y * W * 3, (y + 1) * W * 3), y * (W * 3 + 1) + 1);
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  writeFileSync(previewFile, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
  console.log(`preview: ${previewFile}`);
}
