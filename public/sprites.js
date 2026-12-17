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

const ROAD = { road: "#d1a96c", pass: "#bcb5a0", ferry: "#d1a96c" };
const MOUNTAIN = "#9caea6";

let sheet = null;
const tinted = new Map();

export const hasTile = name => name in TILES;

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
export function drawBase(ctx, content, routes, scale, season = "spring") {
  const { map, towns, roads } = content;
  const s = TILE * scale;
  const rnd = seeded(7);
  ctx.imageSmoothingEnabled = false;
  const [deep, low, high, leaf, light] = {
    spring: ["#183731","#23483c","#33573e","#518754","#8fbc65"],
    summer: ["#213a31","#345039","#515e37","#709346","#c5bd56"],
    autumn: ["#372f2e","#513b30","#694c34","#bd663b","#eba644"],
    winter: ["#233842","#38535d","#536d72","#88acac","#c6dfdf"]
  }[season];
  // Sample broad, overlapping bands at quarter-tile resolution.
  const terrain = (x,y) => Math.sin(x*.45+y*.22) + Math.cos(y*.68-x*.18) + .55*Math.sin(x*.95+y);
  for (let y = 0; y < map.height; y += .25) {
    for (let x = 0; x < map.width; x += .25) {
      const h = terrain(x,y) + rnd()*.24;
      ctx.fillStyle = h < -.55 ? deep : h < .85 ? low : high;
      ctx.fillRect(x*s,y*s,s/4,s/4);
    }
  }
  for (let row = 0; row < map.height*TILE; row++) {
    const y = row/TILE;
    const center = Math.round((map.river.x+.5+Math.sin((y-.5)/3)*map.river.wiggle)*TILE);
    const width = 8 + Math.round(2*Math.sin(y*1.7));
    for (const [extra, color] of [[5,deep],[3,"#508e81"],[1,"#286575"],[-2,"#1d4b60"]]) {
      ctx.fillStyle = color;
      ctx.fillRect((center-width-extra)*scale,row*scale,2*(width+extra)*scale,scale);
    }
    if (rnd()<.19) {
      ctx.fillStyle = "#77bec0";
      ctx.fillRect((center-5+Math.floor(rnd()*8))*scale,row*scale,4*scale,scale);
    }
  }

  const taken = new Set();
  const mark = (x, y) => taken.add(`${x},${y}`);
  for (const [id, tiles] of Object.entries(routes)) {
    const kind = roads[id].kind;
    let bridged = false;
    for (const [i, [x, y]] of tiles.entries()) {
      mark(x, y);
      const onWater = x === riverX(map, y);
      if (kind === "ferry" && onWater) continue;
      const [a,b] = tiles[i-1] ?? [x,y];
      if (kind === "ferry" && a === riverX(map,b)) continue;
      if (onWater && !bridged) {
        bridged = true;
        ctx.fillStyle = "#543f32";
        ctx.fillRect((x-.45)*s,(y+.15)*s,1.9*s,.7*s);
        ctx.fillStyle = "#b47f50";
        for (let j=-6;j<23;j+=3) ctx.fillRect(x*s+j*scale,y*s+4*scale,2*scale,8*scale);
      }
      for (let j=0;j<=8;j++) {
        const u = (a+.5+(x-a)*j/8)*s, v = (b+.5+(y-b)*j/8)*s;
        ctx.fillStyle = "#755b40";
        ctx.fillRect(u-2*scale,v-2*scale,4*scale,4*scale);
      }
      ctx.fillStyle = ROAD[kind];
      ctx.fillRect((x*TILE+7)*scale,(y*TILE+7)*scale,2*scale,2*scale);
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
      if (y > 22 && x < 23 && r < .4) {
        drawTile(ctx,"mountain",x*s,y*s,s,MOUNTAIN);
      } else if (terrain(x,y)<-.35 && r<.65) {
        const tree = `tree${1 + Math.floor(rnd()*5)}`;
        drawTile(ctx,tree,x*s,y*s+2*scale,s,"#122a29");
        drawTile(ctx,tree,x*s,y*s,s,r<.18 ? light : leaf);
      } else if (r < .21) {
        drawTile(ctx,`grass${1 + Math.floor(rnd()*3)}`,x*s,y*s,s,leaf);
      }
    }

  for (const t of Object.values(towns)) {
    const [x, y] = t.pos;
    t.look.forEach((name, i) => {
      const u = (x-1+i)*s, v = (y-1)*s;
      drawTile(ctx,name,u,v+2*scale,s,"#122a29");
      drawTile(ctx,name,u,v,s,name === "mine" ? MOUNTAIN : null);
    });
  }
}
