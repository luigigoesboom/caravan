// Everything about how the map looks. Tiles come from Kenney's 1-Bit Pack
// (CC0, kenney.nl), public/tiles.png: 49 x 22 tiles of 16 px, no spacing.
// Where towns and roads are comes from the server (content/world.json).

export const TILE = 16;

// [column, row] in tiles.png
const TILES = {
  grass1: [5, 0], grass2: [6, 0], grass3: [7, 0],
  tree1: [0, 1], tree2: [1, 1], tree3: [2, 1], tree4: [3, 1], tree5: [4, 1],
  mountain: [22, 0], boat: [11, 19],
  houseWhite1: [0, 21], houseWhite2: [1, 21], houseWhite3: [2, 21],
  houseBrown1: [7, 20], houseBrown2: [8, 20], tent: [2, 20],
  houseRed1: [0, 19], houseRed2: [1, 19], houseRed3: [0, 20], castle: [5, 19],
  mine: [22, 0],
  wagon: [15, 13],
  salt: [43, 16], grain: [33, 20], tools: [43, 5], cloth: [37, 1], iron: [41, 2], wine: [34, 13], spice: [44, 16],
};

const BACKGROUND = "#2e2430";
const ROAD = { road: "#5c4448", pass: "#6a6470", ferry: "#5c4448" };
const WATER = "#3d7dca", WATER_LIGHT = "#5a9ee0";
const MOUNTAIN = "#a89cb4";

let sheet = null;
const tinted = new Map();

export async function loadTiles() {
  const img = new Image();
  img.src = "tiles.png";
  await img.decode();
  sheet = img;
}

// Draw one tile, optionally recoloured (the pack's tiles are single-colour shapes).
export function drawTile(ctx, name, x, y, size = TILE, tint = null) {
  const [c, r] = TILES[name];
  if (!tint) {
    ctx.drawImage(sheet, c * TILE, r * TILE, TILE, TILE, x, y, size, size);
    return;
  }
  const key = `${name}:${tint}`;
  let tile = tinted.get(key);
  if (!tile) {
    tile = new OffscreenCanvas(TILE, TILE);
    const t = tile.getContext("2d");
    t.drawImage(sheet, c * TILE, r * TILE, TILE, TILE, 0, 0, TILE, TILE);
    t.globalCompositeOperation = "source-in";
    t.fillStyle = tint;
    t.fillRect(0, 0, TILE, TILE);
    tinted.set(key, tile);
  }
  ctx.drawImage(tile, x, y, size, size);
}

export function iconCanvas(name, tint = null, size = 16) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  c.className = "icon";
  const ctx = c.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  drawTile(ctx, name, 0, 0, size, tint);
  return c;
}

function seeded(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

export function riverX(map, y) {
  return map.river.x + Math.round(Math.sin(y / 3) * map.river.wiggle);
}

// Everything that never moves. `routes` maps road id -> list of tiles.
export function drawBase(ctx, content, routes, scale) {
  const { map, towns, roads } = content;
  const s = TILE * scale;
  const rnd = seeded(7);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, map.width * s, map.height * s);

  for (let y = 0; y < map.height; y++) {
    const rx = riverX(map, y);
    ctx.fillStyle = WATER;
    ctx.fillRect(rx * s, y * s, s, s);
    ctx.fillStyle = WATER_LIGHT;
    ctx.fillRect((rx * TILE + 6) * scale, y * s, 4 * scale, s);
  }

  const taken = new Set();
  const mark = (x, y) => taken.add(`${x},${y}`);
  for (const [id, tiles] of Object.entries(routes)) {
    const kind = roads[id].kind;
    for (const [x, y] of tiles) {
      mark(x, y);
      const onWater = x === riverX(map, y);
      if (kind === "ferry" && onWater) continue;
      ctx.fillStyle = ROAD[kind];
      ctx.fillRect((x * TILE + 1) * scale, (y * TILE + 1) * scale, 14 * scale, 14 * scale);
    }
    if (kind === "ferry") {
      const [x, y] = tiles.find(([x, y]) => x === riverX(map, y)) ?? tiles[Math.floor(tiles.length / 2)];
      drawTile(ctx, "boat", x * s, y * s, s, "#e0c090");
    }
    if (kind === "pass")
      tiles.forEach(([x, y], i) => {
        if (i % 2) return;
        for (const dy of [-1, 1]) if (!taken.has(`${x},${y + dy}`)) { drawTile(ctx, "mountain", x * s, (y + dy) * s, s, MOUNTAIN); mark(x, y + dy); }
      });
  }

  for (const t of Object.values(towns)) {
    const [x, y] = t.pos;
    for (let dx = -2; dx <= 3; dx++) for (let dy = -2; dy <= 1; dy++) mark(x + dx, y + dy);
  }
  for (let y = 0; y < map.height; y++)
    for (let x = 0; x < map.width; x++) {
      if (taken.has(`${x},${y}`) || Math.abs(x - riverX(map, y)) < 1) continue;
      const r = rnd();
      if (r < 0.06) drawTile(ctx, `tree${1 + Math.floor(rnd() * 5)}`, x * s, y * s, s);
      else if (r < 0.14) drawTile(ctx, `grass${1 + Math.floor(rnd() * 3)}`, x * s, y * s, s);
    }

  for (const t of Object.values(towns)) {
    const [x, y] = t.pos;
    t.look.forEach((name, i) => drawTile(ctx, name, (x - 1 + i) * s, (y - 1) * s, s, name === "mine" ? MOUNTAIN : null));
  }
}
