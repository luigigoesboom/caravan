// Satellite imagery under the map: NASA Blue Marble Next Generation (public domain),
// served by NASA GIBS as 512 px tiles in plain latitude/longitude (EPSG:4326),
// the same flat projection as the game's grid, so tiles line up with no reprojection.
// Level n tiles span 288 / 2^n degrees; level 7 is about 500 m per pixel.

const TILE_URL = (n, r, c) =>
  `https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/BlueMarble_NextGeneration/default/2004-08-01/500m/${n}/${r}/${c}.jpeg`;
const MATRIX = [[2, 1], [3, 2], [5, 3], [10, 5], [20, 10], [40, 20], [80, 40], [160, 80]];   // columns, rows per level
const MAX_LEVEL = MATRIX.length - 1;
const BASE_LEVEL = 2;        // always fetched for the view, so there is something under finer tiles
const MAX_LOADING = 8;
const MAX_TILES = 500;

const tiles = new Map();     // "n/r/c" -> { img, ready }
let loading = 0;
const queue = [];

const span = n => 288 / 2 ** n;

function request(key, n, r, c) {
  if (tiles.has(key)) return;
  const tile = { img: new Image(), ready: false };
  tiles.set(key, tile);
  queue.push([tile, n, r, c]);
  pump();
}

function pump() {
  while (loading < MAX_LOADING && queue.length) {
    const [tile, n, r, c] = queue.pop();   // newest first: what the player is looking at now
    loading++;
    tile.img.onload = () => { tile.ready = true; loading--; pump(); };
    tile.img.onerror = () => { loading--; pump(); };
    tile.img.src = TILE_URL(n, r, c);
  }
  // Forget the oldest tiles once the cache is big; they are fetched again if needed.
  if (tiles.size > MAX_TILES)
    for (const key of [...tiles.keys()].slice(0, tiles.size - MAX_TILES)) if (tiles.get(key).ready) tiles.delete(key);
}

// The tile level whose pixels are at least as fine as the screen's.
function levelFor(screenPxPerCell, cell) {
  const nativePerCell = n => (512 / span(n)) * cell;
  let n = 0;
  while (n < MAX_LEVEL && nativePerCell(n) < screenPxPerCell) n++;
  return n;
}

// Draw the imagery for one copy of the world. The context is already in map space
// (one unit per grid cell); view is the visible box in cells for this copy.
export function drawSatellite(ctx, map, view, screenPxPerCell) {
  const { cell, lon0, lat0 } = map;
  const lonMin = Math.max(-180, lon0 + view.x0 * cell), lonMax = Math.min(180, lon0 + view.x1 * cell);
  const latMax = Math.min(90, lat0 - view.y0 * cell), latMin = Math.max(-90, lat0 - view.y1 * cell);
  if (lonMin >= lonMax || latMin >= latMax) return;
  const want = levelFor(screenPxPerCell, cell);
  ctx.imageSmoothingEnabled = true;
  for (let n = Math.min(BASE_LEVEL, want); n <= want; n++) {
    const d = span(n), [cols, rows] = MATRIX[n];
    const c0 = Math.max(0, Math.floor((lonMin + 180) / d)), c1 = Math.min(cols - 1, Math.floor((lonMax + 180) / d));
    const r0 = Math.max(0, Math.floor((90 - latMax) / d)), r1 = Math.min(rows - 1, Math.floor((90 - latMin) / d));
    const size = d / cell;
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const key = `${n}/${r}/${c}`;
        const tile = tiles.get(key);
        if (!tile) { if (n === want || n === Math.min(BASE_LEVEL, want)) request(key, n, r, c); continue; }
        if (!tile.ready) continue;
        // A hair of overlap hides seams between neighbouring tiles.
        ctx.drawImage(tile.img, (-180 + c * d - lon0) / cell, (lat0 - (90 - r * d)) / cell, size + 0.05, size + 0.05);
      }
  }
}
