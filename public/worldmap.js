// Draws the real-world map from the land/sea grid in content/map.json:
// one pixel per grid cell (0.25 degrees), so zooming in shows chunky pixel coasts.

const OCEAN = [22, 40, 70], DEEP = [17, 32, 58], SHALLOW = [38, 72, 108];
const GRATICULE = [30, 52, 86];

// Land colour by distance from the equator, blended between these stops.
const BIOMES = [
  [0, [44, 100, 56]],      // rainforest
  [9, [92, 124, 64]],      // savanna
  [19, [170, 150, 98]],    // desert belt
  [31, [148, 136, 90]],    // dry scrub
  [40, [86, 118, 70]],     // temperate
  [52, [60, 96, 62]],      // boreal forest
  [62, [142, 148, 132]],   // tundra
  [69, [222, 226, 230]],   // snow
];

function biome(a) {
  for (let i = 1; i < BIOMES.length; i++) {
    const [l1, c1] = BIOMES[i];
    if (a <= l1) {
      const [l0, c0] = BIOMES[i - 1], k = (a - l0) / (l1 - l0);
      return c0.map((v, j) => v + (c1[j] - v) * k);
    }
  }
  return BIOMES[BIOMES.length - 1][1];
}

// Smooth value noise in [-1, 1], so biome borders wander instead of following parallels.
function hash(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295 * 2 - 1;
}
function noise(x, y, size, wrapW) {
  const gx = Math.floor(x / size), gy = Math.floor(y / size), fx = x / size - gx, fy = y / size - gy;
  const n = Math.ceil(wrapW / size);
  const v = (i, j) => hash(((gx + i) % n + n) % n, gy + j);
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const top = v(0, 0) + (v(1, 0) - v(0, 0)) * sx, bottom = v(0, 1) + (v(1, 1) - v(0, 1)) * sx;
  return top + (bottom - top) * sy;
}

// Winter pushes the snow south in the northern hemisphere.
function landColour(lat, x, y, W, season) {
  const wobble = noise(x, y, 40, W) * 7 + noise(x, y, 12, W) * 2.5;
  const a = Math.max(0, Math.abs(lat) + wobble + (lat > 0 && season === "winter" ? 9 : 0));
  const grain = 1 + hash(x, y) * 0.035;
  return biome(a).map(v => v * grain);
}

export function decodeLand(map) {
  const bytes = Uint8Array.from(atob(map.land), ch => ch.charCodeAt(0));
  const land = new Uint8Array(map.width * map.height);
  for (let i = 0; i < land.length; i++) land[i] = (bytes[i >> 3] >> (i & 7)) & 1;
  return land;
}

// Paint the whole world into `canvas` (map.width x map.height pixels).
export function drawWorld(canvas, map, land, season) {
  const { width: W, height: H, cell, lat0, lon0 } = map;
  const img = new ImageData(W, H);
  const at = (x, y) => land[y * W + ((x + W) % W)];
  for (let y = 0; y < H; y++) {
    const lat = lat0 - (y + 0.5) * cell;
    for (let x = 0; x < W; x++) {
      let c;
      if (at(x, y)) {
        c = landColour(lat, x, y, W, season);
        // A darker rim where land meets sea gives the coast some weight.
        if (!at(x - 1, y) || !at(x + 1, y) || (y > 0 && !at(x, y - 1)) || (y < H - 1 && !at(x, y + 1)))
          c = c.map(v => v * 0.78);
      } else {
        let near = 0;
        for (let d = 1; d <= 3 && !near; d++)
          if (at(x - d, y) || at(x + d, y) || (y >= d && at(x, y - d)) || (y + d < H && at(x, y + d))) near = d;
        c = near === 1 ? SHALLOW : near ? OCEAN : DEEP;
        const lon = lon0 + (x + 0.5) * cell;
        if (Math.abs(lat % 30) < cell / 2 || Math.abs(lon % 30) < cell / 2) c = GRATICULE;
      }
      img.data.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
    }
  }
  canvas.getContext("2d").putImageData(img, 0, 0);
}
