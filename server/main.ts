import {snapshot,blueprints,overview} from "./industry.ts";
import {auction} from "./expansion.ts";
import {passages,canalPosition,SUEZ} from "./suez.ts";
// HTTP server: serves public/, exposes the JSON API, ticks and saves the world.
// Run with: node server/main.ts   (Node 22.18+, no npm packages needed)

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, normalize, extname, dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  newWorld, migrate, tick, act, getCompany, sight, season, marketOffers, driverWage, roadsFrom, shipName, stockTarget, ActionError, CART_PRICE, UPGRADE_PRICE,
  type World, type Action, type Sighting,
} from "./world.ts";
import { content } from "./content.ts";
import { dashboard, plans, region, hasFeed } from "./campaign.ts";
import { assets } from "./accounts.ts";

const PORT = Number(process.env.PORT ?? 8080);
const SPEED = Number(process.env.SPEED ?? 1);   // SPEED=10 makes trips 10x faster while testing
if (!Number.isFinite(SPEED) || SPEED <= 0) throw new Error("SPEED must be a positive finite number.");
const TICK_MS = 5000;
const ROOT = join(import.meta.dirname, "..");
const PUBLIC = join(ROOT, "public");
const PLAYER = "local";                          // single player until accounts exist
const MAX_BODY = 4096;

// --- Persistence: the whole world as one JSON row. Fine for a handful of players.
// CARAVAN_DB picks another save file, e.g. to play-test without touching the real world.
const DB_FILE = process.env.CARAVAN_DB ?? join(ROOT, "data", "world.db");
mkdirSync(dirname(DB_FILE), { recursive: true });
const db = new DatabaseSync(DB_FILE);
db.exec("CREATE TABLE IF NOT EXISTS world (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL)");

function load(): World {
  const row = db.prepare("SELECT json FROM world WHERE id = 1").get() as { json: string } | undefined;
  return row ? migrate(JSON.parse(row.json), Date.now()) : newWorld(Date.now());
}

function save(w: World): void {
  db.prepare("INSERT INTO world (id, json) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json")
    .run(JSON.stringify(w));
}

const world = load();
getCompany(world, PLAYER, Date.now());
save(world);

setInterval(() => { tick(world, Date.now(), SPEED); save(world); }, TICK_MS);

// --- HTTP
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
};

// Gzip when the browser accepts it: the lane table alone is a couple of megabytes raw.
function sendJson(res: ServerResponse, status: number, body: unknown, gzip = false, cache = "no-store"): void {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  if (gzip && text.length > 1024) {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": cache, "Content-Encoding": "gzip", "Vary": "Accept-Encoding" });
    res.end(gzipSync(text));
    return;
  }
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": cache });
  res.end(text);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", chunk => {
      data += chunk;
      if (data.length > MAX_BODY) { reject(new Error("too large")); req.destroy(); }
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

// Only what this player may see: live prices where they have a cart,
// everything else comes from their (possibly stale) `known` sightings.
// Events, other merchants' purses and cargo stay on the server.
function state(now: number) {
  const c = getCompany(world, PLAYER, now);
  const here: Record<string, Sighting> = {};
  if(c.progress) for(const id of Object.keys(content.towns)) if(hasFeed(c,id)) here[id]=sight(world.towns[id],now);
  for (const cart of c.carts) if (cart.town) here[cart.town] = sight(world.towns[cart.town], now);
  return {
    industry:overview(world,c),campaign:dashboard(world,c,now,SPEED),
    auction:auction(world,c,now,SPEED),
    offers: marketOffers(world, c, SPEED),
    assets: assets(c), epoch: world.epoch,
    // Wages only for lanes this player could use now: from ports with a ship, and driver routes.
    wages: Object.fromEntries([...new Set(c.carts.flatMap(k => [...(k.town ? roadsFrom(k.town) : []), ...(k.driver ? [k.driver.road] : [])]))]
      .map(r => [r, driverWage(world, r, now, SPEED)])),
    now, speed: SPEED, season: season(world, now, SPEED), here,
    company: { ...c, carts: c.carts.map(k => ({ ...k, name: shipName(k), type: k.type ?? content.economy.startShip })) },
    traders: world.traders.map(t => ({ id: t.id, name: t.name, town: t.town, trip: t.trip })),
    // Canal crises are world news: everyone sees them, and route times include them.
    crises: world.events.filter(e => e.route && e.until > now).map(e => ({ route: e.route, slow: e.route===SUEZ?1:e.slow, until:e.until, text:e.route===SUEZ?"Suez Canal closed after a grounding.":e.text, suez:e.route===SUEZ?canalPosition:undefined })),
  };
}

// The fixed map and rules the browser needs to draw and explain things.
const publicContent = {
  pack:content.pack,blueprints,
  targetStock: content.economy.targetStock,
  warehouse: { rent: content.economy.warehouseRent, capacity: content.economy.warehouseCapacity },
  orders: content.orders, start: content.economy.startTown,
  shipTypes: content.shipTypes, startShip: content.economy.startShip,
  map: content.map, goods: content.goods, seasons: content.seasons,
  // Each port with its normal stock level, so the browser can show shortages and surpluses.
  towns: Object.fromEntries(Object.entries(content.towns).map(([id, t]) => [id, { ...t, area:content.pack?region(id):undefined, target: stockTarget(id) }])),
  // Lane facts without their shapes; the browser fetches a shape from /api/lane when a ship sails it.
  roads: Object.fromEntries(Object.entries(content.roads).map(([id, { path, hazards, ...r }]) => [id, {...r,suez:passages[id]}])),
  prices: { cart: CART_PRICE, upgrade: UPGRADE_PRICE },
};
const publicContentJson = JSON.stringify(publicContent);
const publicContentGzip = gzipSync(publicContentJson);

async function serveStatic(path: string, res: ServerResponse): Promise<void> {
  const rel = normalize(path === "/" ? "/index.html" : path).replace(/^([/\\])+/, "");
  const file = join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC) || !TYPES[extname(file)]) { res.writeHead(404).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const now = Date.now();
  try {
    const gz = /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
    if (url.pathname === "/api/content" && req.method === "GET") {
      if (!gz) return sendJson(res, 200, publicContentJson);
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store", "Content-Encoding": "gzip", "Vary": "Accept-Encoding" });
      return res.end(publicContentGzip);
    }
    // One lane’s shape; they never change while the server runs, so the browser may cache them.
    if (url.pathname === "/api/lane" && req.method === "GET") {
      const lane = content.roads[url.searchParams.get("id") ?? ""];
      if (!lane?.path) return sendJson(res, 404, { error: "No such lane." });
      return sendJson(res, 200, lane.path, gz, "max-age=3600");
    }
    if(url.pathname==="/api/industry"&&req.method==="GET"){
      tick(world,now,SPEED);
      return sendJson(res,200,snapshot(world,getCompany(world,PLAYER,now),url.searchParams.get("port")??""),gz);
    }
    if (url.pathname === "/api/circuits" && req.method==="GET") {
      tick(world,now,SPEED);
      const company=getCompany(world,PLAYER,now);
      const ship=company.carts.find(k=>k.id===Number(url.searchParams.get("ship")));
      return sendJson(res,200,ship && company.career ? plans(world,company,ship,SPEED,url.searchParams.getAll("via")) : [],gz);
    }
    if (url.pathname === "/api/state" && req.method === "GET") {
      tick(world, now, SPEED);
      return sendJson(res, 200, state(now), gz);
    }
    if (url.pathname === "/api/act" && req.method === "POST") {
      let action: Action;
      try { action = JSON.parse(await readBody(req)); }
      catch { return sendJson(res, 400, { error: "Bad request." }); }
      if (!action || typeof action !== "object") return sendJson(res, 400, { error: "Bad request." });
      tick(world, now, SPEED);
      try {
        act(world, getCompany(world, PLAYER, now), action, now, SPEED);
      } catch (e) {
        if (e instanceof ActionError) return sendJson(res, 400, { error: e.message });
        throw e;
      }
      save(world);
      return sendJson(res, 200, state(now), gz);
    }
    if (req.method === "GET") return serveStatic(url.pathname, res);
    res.writeHead(405).end();
  } catch (e) {
    console.error(e);
    if (!res.headersSent) sendJson(res, 500, { error: "Server error." });
  }
}).listen(PORT, () => console.log(`Caravan running on http://localhost:${PORT} (speed x${SPEED})`));
