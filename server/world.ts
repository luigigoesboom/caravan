import * as industry from "./industry.ts";
import * as expansion from "./expansion.ts";
import {SUEZ,delay,queue} from "./suez.ts";
import * as campaign from "./campaign.ts";
// The simulation. Plain data and pure functions: no HTTP, no database.
// Fixed content (towns, goods, roads) comes from content/world.json.

import { content, roadEnds } from "./content.ts";
import { record, type Accounts } from "./accounts.ts";

export type GoodId = string;
export const GOODS: GoodId[] = Object.keys(content.goods);
const E = content.economy;
// Money is stored as whole dollars. The test world uses small numbers (scale 1);
// the real world sets economy.moneyScale so fixed costs below match its prices.
const MONEY = E.moneyScale ?? 1;
export const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;

// Ships are still called "carts" in the save format; players only see ship names.
const SHIP_NAMES = ["Aurora", "Northern Star", "Kestrel", "Meridian", "Albatross", "Halcyon", "Sea Lark", "Corsair", "Bluefin",
  "Westwind", "Polaris", "Tradewind", "Marlin", "Cormorant", "Seahorse", "Endeavour", "Pelican", "Orion", "Selkie", "Gannet"];
// The ship's type, if the world has types (the small test world does not).
export function shipType(cart: { type?: string }) {
  return content.shipTypes?.[cart.type ?? E.startShip ?? ""];
}
export function canCarry(cart: { type?: string; certificates?:string[] }, good: string): boolean {
  const required=content.pack?.goods[good]?.requires;
  if (required && !cart.certificates?.includes(required)) return false;
  const cargo = shipType(cart)?.cargo;
  return !cargo || cargo.includes(good);
}
// Fuel for one lane: distance times the type's burn.
export function fuelCost(cart: Pick<Cart,"type"|"cover"|"engine"|"wear"|"fuelSaving">, road: string): number {
  const km=content.roads[road].km ?? 0;
  const burn=km*(shipType(cart)?.fuelPerKm ?? 0);
  if (!content.campaign) return Math.round(burn);
  // Running costs include a maintenance reserve. At 30,000 km the next
  // scheduled overhaul is covered, so unattended lines never get stranded.
  return Math.round(burn*(1-(cart.fuelSaving??0)/100)*(cart.engine ? .8 : 1)*(1+(cart.wear??0)/150000)
    + km*.18 + 200 + (cart.cover?450+km*.1:0));
}
const unitWord = (cart: { type?: string }) => shipType(cart)?.unit ?? "containers";

export const shipName = (cart: { id: number; name?: string }) => cart.name
  ?? `MV ${SHIP_NAMES[(cart.id - 1) % SHIP_NAMES.length]}${cart.id > SHIP_NAMES.length ? ` ${Math.ceil(cart.id / SHIP_NAMES.length)}` : ""}`;

export interface Market {
  elasticity?: number;
  eq: number;      // price when stock sits at target
  stock: number;
  target: number;  // stock drifts back toward this
  rate: number;    // stock per minute: + made here, - used up here
}

export interface Town {
  id: string;
  name: string;
  market: Record<GoodId, Market>;
}

export interface Trip {
  hold?: {at:number;until:number};
  road: string;
  from: string;
  to: string;
  departAt: number;
  arriveAt: number;
}

export interface Cart {
  paid?:number;
  project?:string;
  certificates?:string[];
  fuelSaving?:number;
  shuttle?:industry.Shuttle;
  loop?: campaign.Circuit;
  job?: campaign.Job;
  cover?: boolean;
  wear?: number;
  engine?: boolean;
  distanceKm?: number;
  hull?: string;
  type?: string;         // ship type id; older saves use economy.startShip
  name?: string;         // the ship's name; older saves fall back to shipName()
  origins?: Record<GoodId,string>;
  driver?: Driver;
  costs?: Record<GoodId, number>; // acquisition cost of remaining cargo
  sealed?: number; // cargo bought at the source for the active guild order
  id: number;
  town: string | null;   // null while travelling
  trip: Trip | null;
  plan?: string[];       // roads still to take after this trip (multi-stop route)
  capacity: number;
  cargo: Record<GoodId, number>;
}

const MAX_PLAN = 12;
const PRICE_TOLERANCE = 0.01;   // how much worse than the quoted total a trade may settle

interface LoadRule { good: GoodId; qty: number; maxBuy: number; minSell: number }
interface Driver {
  home: string;
  road: string;
  out: LoadRule;
  back: LoadRule | null;
  paused?: string;
  legs: number;
}

export function driverWage(w: World, road: string, now: number, speed: number) {
  return MONEY * (2 + Math.ceil(sailingMinutes(w,road,now,speed)/3));
}

export interface Sighting {
  stock?: Record<GoodId, number>;
  at: number;
  buy: Record<GoodId, number>;
  sell: Record<GoodId, number>;
}

interface Warehouse {
  rule?: campaign.Rule;
  next?: number;
  until: number;
  cargo: Record<GoodId, number>;
  costs?: Record<GoodId, number>;
}

export interface Company {
  industrial?:industry.Portfolio;
  progress?:expansion.Progress;
  career?: campaign.Career;
  name?: string;         // the company's name, chosen by the player
  flag?: string;
  accounts?: Accounts;
  warehouses?: Record<string, Warehouse>;
  history?: Record<string, Sighting[]>;
  guild?: { completed: number; sold: number };
  id: string;
  coins: number;
  carts: Cart[];
  nextCartId: number;
  known: Record<string, Sighting>;  // town id -> prices as last seen
  heard: number[];                   // ids of events this company has heard about
  log: { at: number; text: string }[];
}

// A merchant run by the world. Same rules as players: a purse, a wagon,
// and prices only as fresh as the last time it was in a town.
export interface Trader {
  volume?: number;
  regions?: Record<string,number>;
  ships?: number;
  id: number;
  name: string;
  town: string | null;
  trip: Trip | null;
  good: GoodId | null;
  qty: number;
  coins: number;
  known: Record<string, Pick<Sighting,"sell">>;
  restUntil: number;
}

// Something happening in a town (or on a road) for a while.
export interface WorldEvent {
  id: number;
  kind: string;
  town: string;
  road: string | null;
  goods: GoodId[];
  makeMul: number;
  needMul: number;
  danger: number;
  until: number;
  text: string;
  route?: string;        // a canal crisis: every lane with this name is slowed
  slow?: number;         // ... by this factor while it lasts
}

export interface World {
  industry?:industry.Industry;
  production?:Record<string,number>;
  forecast?: {town:string; good:string; start:number; until:number; active:boolean};
  version: number;
  epoch: number;         // when the calendar started
  lastTick: number;
  towns: Record<string, Town>;
  companies: Record<string, Company>;
  traders: Trader[];
  nextTraderId: number;
  events: WorldEvent[];
  nextEventId: number;
  moneyScale?: number;   // dollars per old coin when this world was made (absent = 1)
}

export const VERSION = 5;
export const CART_PRICE = E.cartPrice;
export const UPGRADE_PRICE = E.upgradePrice;
const SPREAD = 0.1;            // buy 10% above mid price, sell 10% below
const ELASTICITY = 0.8;
const sensitivity: Record<string, number> = {
  salt: .55, tools: .65, iron: .75, cloth: .85, grain: .95, wine: 1.05, spice: 1.2,
};
const RECOVERY_PER_MIN = 0.02; // share of the gap to target closed per minute (local trade, spoilage)
const STEP_MIN = 5;            // long catch-ups are simulated in steps of this many minutes
const LOG_LIMIT = 60;
const TRADER_COUNT = Math.min(80, Math.max(6, Math.round(Object.keys(content.towns).length * 0.75)));   // about three for every four ports, at most 80
const TRADER_CAPACITY = 8;
const TRADER_START_COINS = 300 * MONEY;
const TRADER_REST_MIN = 3;
const TRADER_BROKE = 15 * MONEY;
const TRADER_WAGES_PER_MIN = 2.5 * MONEY;   // crews and fuel: money has to leave the world somewhere
const EVENT_CHANCE_PER_MIN = 1 / 16;
const TRADER_NAMES = ["Hadda", "Orm", "Ilse", "Bekk", "Tamsin", "Corwen", "Yara", "Piet", "Maud", "Ansel", "Brin", "Odo", "Sefa", "Wenna", "Kofi", "Ines", "Ravi", "Mei", "Tomás", "Aiko", "Lars", "Nadia", "Joon", "Amara", "Olu", "Freya", "Hamid", "Lucía", "Sven", "Thandi", "Kenji", "Rosa", "Dmitri", "Leilani", "Omar", "Ingrid", "Chidi", "Paulo", "Sakura", "Yusuf", "Elin", "Matteo", "Zara", "Bao", "Inti", "Noor", "Kai", "Esther", "Ruslan", "Ayla", "Teo", "Mira", "Jonas", "Sione", "Farah", "Lena", "Andrés", "Priya", "Wiremu", "Halima", "Erik", "Soraya", "Akin", "Valentina", "Hugo", "Nalani", "Bram", "Suki", "Idris", "Clara", "Tariq", "Maren", "Kwame", "Ilona", "Rafael", "Yuki", "Dagny", "Anouk", "Selim", "Pita"];

// --- Events: what can happen, and to whom.
interface EventKind {
  kind: string;
  goods: GoodId[];
  where: "maker" | "any" | "road" | "canal";
  weight?: number;       // how often, relative to 1
  route?: string;        // canal crises: the lane name they slow down
  slow?: number;
  makeMul?: number;
  needMul?: number;
  danger?: number;
  minutes: [number, number];
  text: string;
}

const EVENT_KINDS: EventKind[] = [
  { kind: "rush", goods: ["grain","wine","tools","cloth","spice","iron","salt"], where: "any",
    needMul: 2, minutes: [15,30], text: "A buying rush in {town} has emptied the {good} warehouses." },
  { kind: "harvest_failure", goods: ["grain"], where: "maker", makeMul: 0, minutes: [40, 90], text: "The harvest failed around {town}." },
  { kind: "bumper_harvest", goods: ["grain"], where: "maker", makeMul: 3, minutes: [30, 60], text: "A bumper harvest in {town}: grain is everywhere." },
  { kind: "mine_collapse", goods: ["coal", "ore", "salt", "iron"], where: "maker", makeMul: 0, minutes: [40, 90], text: "A mine collapse near {town} has stopped ore and coal trains." },
  { kind: "festival", goods: ["wine", "grain", "spice"], where: "any", needMul: 3, minutes: [20, 45], text: "{town} is celebrating: wine, bread and spice run short." },
  { kind: "fashion", goods: ["textiles", "cloth"], where: "any", needMul: 3, minutes: [30, 60], text: "A clothing boom in {town}: retailers want textiles." },
  { kind: "strike", goods: ["cars", "electronics", "steel"], where: "any", makeMul: 0, minutes: [20, 45], text: "Dock workers in {town} are on strike: factory goods are piling up inland." },
  // Canal crises: rare, world news, and every route through the canal is slowed.
  { kind: "suez_blocked", goods: [], where: "canal", weight: 0.12, route: SUEZ, minutes: [40, 90],
    text: "Suez Canal closed after a grounding." },
  { kind: "panama_drought", goods: [], where: "canal", weight: 0.12, route: "the Panama route", slow: 1.8, minutes: [60, 120],
    text: "Drought in Panama: the canal is limiting crossings, and ships on the Panama route wait in line." },
  { kind: "bandits", goods: [], where: "road", danger: 0.35, minutes: [30, 60], text: "Pirates are working {road} near {town}." },
];

// --- Building the world

const TIER_SIZE: Record<string, number> = { hub: 3, large: 2, medium: 1.3, small: 0.8 };

// A port's normal stock of each good: bigger ports hold more.
export function stockTarget(townId: string): number {
  const tier = content.towns[townId].tier;
  return Math.round(E.targetStock * (tier ? TIER_SIZE[tier] ?? 1 : 1));
}

export function freshMarkets(townId: string): Record<GoodId, Market> {
  const def = content.towns[townId];
  const markets: Record<GoodId, Market> = {};
  // Bigger ports hold more stock and move more goods, so one load moves their prices less.
  const size = def.tier ? TIER_SIZE[def.tier] ?? 1 : 1;
  for (const [g, good] of Object.entries(content.goods)) {
    const staple = g === "grain" || g === "salt";
    const maker = staple ? E.makerPrice : E.tradeGoodsMakerPrice;
    const buyer = staple ? E.needPrice : E.tradeGoodsNeedPrice;
    // Real-world ports carry a trade signal from -1 (big importer) to +1 (big exporter);
    // the small test world only says "makes" or "needs".
    const s = def.trade?.[g] ?? (def.makes.includes(g) ? 1 : def.needs.includes(g) ? -1 : 0);
    markets[g] = {
      elasticity: sensitivity[g],
      eq: good.price * (s > 0 ? 1 - (1 - maker) * s : 1 + (buyer - 1) * -s),
      stock: Math.round(E.targetStock * size),
      target: Math.round(E.targetStock * size),
      rate: (s > 0 ? E.makeRate * s : E.needRate * s) * (E.turnover[g] ?? 1) * size,
    };
  }
  return markets;
}

function freshTowns(): Record<string, Town> {
  return Object.fromEntries(Object.entries(content.towns).map(([id, t]) => [id, { id, name: t.name, market: freshMarkets(id) }]));
}

function emptyCargo(): Record<GoodId, number> {
  return Object.fromEntries(GOODS.map(g => [g, 0]));
}

function pick<T>(list: T[], rng: () => number): T {
  return list[Math.floor(rng() * list.length)];
}

function newTrader(w: World, town: string, now: number, rng: () => number): Trader {
  const used = new Set(w.traders.map(t => t.name));
  const free = TRADER_NAMES.filter(n => !used.has(n));
  const known: Trader["known"] = {};
  for (const id of Object.keys(w.towns)) known[id] = rivalPrices(w.towns[id]);
  return {
    id: w.nextTraderId++, name: pick(free.length ? free : TRADER_NAMES, rng), town, trip: null,
    good: null, qty: 0, coins: TRADER_START_COINS, known, restUntil: 0,
  };
}

export function newWorld(now: number, rng: () => number = Math.random): World {
  const w: World = {
    version: VERSION, epoch: now, lastTick: now, towns: freshTowns(), companies: {},
    traders: [], nextTraderId: 1, events: [], nextEventId: 1, moneyScale: MONEY,
  };
  if(content.pack)for(const town of Object.values(w.towns))
    for(const g of content.pack.industry.startEmpty)town.market[g].stock=0;
  // A clearance shipment supplies alternatives to the guided steel order.
  // Only fresh worlds get it. Normal demand and rivals consume the surplus.
  if (content.campaign) {
    const market=w.towns[E.startTown].market;
    market.electronics.stock*=1.22;
    market.spice.stock*=1.06;
  }
  const townIds = Object.keys(w.towns);
  for (let i = 0; i < TRADER_COUNT; i++) w.traders.push(newTrader(w, townIds[i % townIds.length], now, rng));
  industry.init(w);
  return w;
}

// Bring a saved world up to the current version.
export function migrate(w: World, now: number): World {
  // A save from a different map (the seven-town world before the real-world map)
  // can't be carried over: its towns, goods and roads don't exist here. Start fresh.
  const saved = Object.keys(w.towns ?? {}), here = Object.keys(content.towns);
  if (w.version >= 3 && (saved.length !== here.length || saved.some(id => !content.towns[id]))) return newWorld(now);
  // Prices and cash saved in a different currency scale (coins before dollars) start fresh too.
  if ((w.moneyScale ?? 1) !== MONEY) return newWorld(now);
  if (w.version < 3) {
    // Version 3 replaced the three-town map. Keep each company's coins, carts and
    // cargo; land travelling carts where they were going; rebuild the rest.
    const fresh = newWorld(now);
    for (const c of Object.values(w.companies)) {
      for (const cart of c.carts) {
        const to = cart.trip?.to ?? cart.town;
        cart.town = to && content.towns[to] ? to : E.startTown;
        cart.trip = null;
        cart.cargo = { ...emptyCargo(), ...cart.cargo };
      }
      c.known = Object.fromEntries(Object.entries(c.known).filter(([id]) => content.towns[id]));
      c.heard = [];
      log(c, now, "The map grew: new ports, goods and routes.");
      fresh.companies[c.id] = c;
    }
    return fresh;
  }
  if (w.version === 3 || w.version === 4) {
    // Reprice future trades without restocking towns or rewriting old sightings.
    // Version 5 also moved trade profiles from country-wide to port-wide.
    for (const town of Object.values(w.towns)) {
      const markets = freshMarkets(town.id);
      for (const g of GOODS) markets[g].stock = town.market[g].stock;
      town.market = markets;
    }
    // Ships from before ship types are the starting type.
    if (E.startShip) for (const c of Object.values(w.companies)) for (const k of c.carts) k.type ??= E.startShip;
    w.version = VERSION;
  }
  expansion.migrate(w);
  industry.init(w);
  return w;
}

// --- Prices, roads, seasons

function midPrice(m: Market): number {
  // Scarcity still pays, but the final few units cannot set a runaway price.
  const ratio = m.target / Math.max(m.stock, m.target * .25);
  return m.eq * Math.pow(ratio, m.elasticity ?? ELASTICITY);
}

export function buyPrice(m: Market): number {
  return Math.max(1, Math.round(midPrice(m) * (1 + SPREAD)));
}

export function sellPrice(m: Market): number {
  return Math.max(1, Math.round(midPrice(m) * (1 - SPREAD)));
}

// Rival captains use only sale prices. Avoid persisting thousands of
// copies of unused inventory and purchase snapshots in the SQLite row.
export function rivalPrices(town:Town) {
  const sell:Record<string,number>={};
  for (const g of GOODS) sell[g]=sellPrice(town.market[g]);
  return {sell};
}

export function sight(town: Town, now: number): Sighting {
  const buy = emptyCargo(), sell = emptyCargo();
  for (const g of GOODS) {
    buy[g] = buyPrice(town.market[g]);
    sell[g] = sellPrice(town.market[g]);
  }
  return { at: now, buy, sell, stock: Object.fromEntries(GOODS.map(g => [g, town.market[g].stock])) };
}

// Keep observations only while present. Multiple trades in one sampling window
// update its closing quote without pushing the rest of the history out.
export function observe(c: Company, town: Town, now: number, speed: number) {
  const history = (c.history ??= {})[town.id] ??= [];
  const previous = c.known[town.id];
  if (!history.length && previous) history.push(previous);
  const quote = sight(town, now);
  c.known[town.id] = quote;
  const last = history.at(-1);
  if (last && last.at === now) history[history.length-1] = quote;
  else if (last && history.length > 1 && now - last.at < 5*60000/speed &&
    last.at - history[history.length-2].at < 5*60000/speed)
    history[history.length-1] = quote;
  else history.push(quote);
  if (history.length > 32) history.shift();
}

export function season(w: World, now: number, speed: number): number {
  const gameMinutes = ((now - w.epoch) * speed) / 60000;
  return Math.floor(gameMinutes / content.seasons.minutes) % content.seasons.names.length;
}

const WINTER = content.seasons.names.indexOf("winter");

// Lanes from each port, built once: with 160 ports there are thousands of lanes.
const ROADS_FROM: Record<string, string[]> = {};
for (const id of Object.keys(content.roads)) for (const t of roadEnds(id)) (ROADS_FROM[t] ??= []).push(id);
export function roadsFrom(town: string): string[] {
  return ROADS_FROM[town] ?? [];
}

function otherEnd(road: string, town: string): string {
  const [a, b] = roadEnds(road);
  return a === town ? b : a;
}

function sailingMinutes(w: World, road: string, now: number, speed: number): number {
  const r = content.roads[road];
  const slow = r.kind === "pass" && season(w, now, speed) === WINTER ? content.seasons.passSlowdownInWinter : 1;
  // Panama has reduced throughput. Suez is a timed closure at the crossing.
  const crisis = w.events.find(e => e.route && e.route!==SUEZ && e.route === r.name && e.until > now);
  return r.minutes * slow * (crisis?.slow ?? 1);
}

export function roadMinutes(w:World,road:string,now:number,speed:number,from=roadEnds(road)[0],shipSpeed=1) {
  const minutes=sailingMinutes(w,road,now,speed)/shipSpeed;
  const hold=delay(w,road,from,now,minutes*60000/speed,now);
  return minutes+(hold?(hold.until-hold.at)*speed/60000:0);
}

export function roadDanger(w: World, road: string): number {
  return content.roads[road].danger + w.events.filter(e => e.road === road).reduce((s, e) => s + e.danger, 0);
}

function toll(road: string): number {
  return content.roads[road].toll ?? 0;
}

export function startTrip(w: World, road: string, from: string, now: number, speed: number, shipSpeed = 1): Trip {
  const trip:Trip={road,from,to:otherEnd(road,from),departAt:now,
    arriveAt:now+sailingMinutes(w,road,now,speed)*60000/speed/shipSpeed};
  queue(w,trip,now);
  return trip;
}

// --- News

export function log(c: Company, now: number, text: string): void {
  c.log.unshift({ at: now, text });
  c.log.length = Math.min(c.log.length, LOG_LIMIT);
}

function hear(c: Company, e: WorldEvent, now: number): void {
  if (c.heard.includes(e.id)) return;
  c.heard.push(e.id);
  if (c.heard.length > 100) c.heard.shift();
  log(c, now, `News from ${content.towns[e.town].name}: ${e.text}`);
}

// Everyone with a cart standing in `town` hears this.
function tell(w: World, town: string, now: number, text: string): void {
  for (const c of Object.values(w.companies))
    if (c.carts.some(k => k.town === town)) log(c, now, text);
}

function tellEvent(w: World, e: WorldEvent, now: number): void {
  for (const c of Object.values(w.companies))
    if (e.route || c.carts.some(k => k.town === e.town)) hear(c, e, now);
}

// --- Companies

export function getCompany(w: World, id: string, now: number): Company {
  let c = w.companies[id];
  if (!c) {
    const start = E.startTown;
    c = {
      id,
      coins: E.startCoins,
      carts: [{ id: 1, town: start, trip: null, capacity: content.shipTypes?.[E.startShip ?? ""]?.capacity ?? 10, cargo: emptyCargo(),
        ...(E.startShip && content.shipTypes ? { type: E.startShip } : {}) }],
      nextCartId: 2,
      known: { [start]: sight(w.towns[start], now) },
      heard: [],
      log: [],
    };
    // The innkeeper's tip: the best place nearby to sell what this town makes.
    const made = content.towns[start].makes[0];
    const tips = roadsFrom(start).filter(r => content.towns[otherEnd(r, start)].needs.includes(made))
      .sort((a, b) => content.roads[a].minutes - content.roads[b].minutes).map(r => otherEnd(r, start));
    let text = `Your shipping company opens in ${content.towns[start].name} with ${shipName({ id: 1 })} and ${usd(E.startCoins)}.`;
    if (made && tips.length) {
      c.known[tips[0]] = sight(w.towns[tips[0]], now);
      text += ` The harbour master says ${content.towns[tips[0]].name} pays well for ${made}.`;
    }
    if (content.campaign) text+=" Check Freight for local electronics and spice opportunities.";
    log(c, now, text);
    w.companies[id] = c;
  }
  campaign.init(w,c,now);
  expansion.init(c);
  return c;
}

// --- Ticking

function effectiveRate(w: World, townId: string, g: GoodId, base: number): number {
  let rate = base;
  for (const e of w.events) {
    if (e.town !== townId || !e.goods.includes(g)) continue;
    if (rate > 0) rate *= e.makeMul;
    else if (rate < 0) rate *= e.needMul;
    else if (e.needMul > 1) rate = -E.needRate * (e.needMul - 1) * 0.5;
  }
  return rate;
}

function stepMarkets(w: World, minutes: number, now: number, speed: number): void {
  const time = content.seasons.names[season(w, now, speed)];
  const k = 1 - Math.pow(1 - RECOVERY_PER_MIN, minutes);
  for (const t of Object.values(w.towns))
    for (const g of GOODS) {
      const m = t.market[g];
      let rate = effectiveRate(w, t.id, g, m.rate);
      if (g === "grain") {
        if (time === "autumn" && rate > 0) rate *= 3;
        if (time === "winter") rate = rate > 0 ? -.38 : rate < 0 ? rate * 2.2 : -.12;
      }
      if (g === "wine" && time === "autumn" && rate > 0) rate *= 2;
      if (g === "cloth" && time === "winter" && rate < 0) rate *= 1.8;
      m.stock += rate * minutes;
      m.stock += (m.target - m.stock) * k;
      m.stock = Math.min(Math.max(m.stock, 2), m.target * 4);
    }
}

function maybeStartEvent(w: World, now: number, minutes: number, speed: number, rng: () => number): void {
  if (rng() >= 1 - Math.pow(1 - EVENT_CHANCE_PER_MIN, minutes)) return;
  // Weighted: canal crises are much rarer than local events.
  let roll = rng() * EVENT_KINDS.reduce((s, k) => s + (k.weight ?? 1), 0), kind = EVENT_KINDS[0];
  for (const k of EVENT_KINDS) { roll -= k.weight ?? 1; if (roll < 0) { kind = k; break; } }
  let town: string, road: string | null = null;
  if (kind.where === "canal") {
    const lanes = Object.keys(content.roads).filter(r => content.roads[r].name === kind.route);
    if (!lanes.length || w.events.some(e => e.kind === kind.kind)) return;
    town = roadEnds(lanes[0])[0];   // only needed for bookkeeping: everyone hears canal news
  } else if (kind.where === "road") {
    road = pick(Object.keys(content.roads), rng);
    town = pick(roadEnds(road), rng);
  } else {
    const towns = Object.keys(content.towns).filter(t => kind.where === "any" || kind.goods.some(g => content.towns[t].makes.includes(g)));
    if (!towns.length) return;
    town = pick(towns, rng);
  }
  if (w.events.some(e => e.kind === kind.kind && e.town === town)) return;
  const [lo, hi] = kind.minutes;
  const length = lo + rng() * (hi - lo);
  const needs = content.towns[town].needs;
  const goods = kind.kind === "rush" ? [pick(needs.length ? needs : GOODS, rng)] : kind.goods;
  if (kind.kind === "rush") {
    const m = w.towns[town].market[goods[0]];
    const next=Math.min(m.stock,Math.max(2, Math.min(m.stock * .4, m.target * .35)));
    industry.flow(w,"consumed",goods[0],m.stock-next);
    m.stock=next;
    // Word reaches idle competitors one road away. They must still buy
    // the goods, pay the toll and reach the market before prices recover.
    // With a whole world of ports, "nearby" means a short hop away.
    const nearby = roadsFrom(town).filter(r => content.roads[r].minutes <= 15).map(r => otherEnd(r,town));
    for (const trader of w.traders) {
      if (trader.town && nearby.includes(trader.town)) {
        trader.known[town] = rivalPrices(w.towns[town]);
        trader.restUntil = now;
      }
    }
  }
  const text = kind.text.replace("{good}", goods[0])
    .replace("{town}", content.towns[town].name)
    .replace("{road}", road ? content.roads[road].name : "");
  const e: WorldEvent = {
    id: w.nextEventId++, kind: kind.kind, town, road, goods,
    ...(kind.route ? { route: kind.route, slow: kind.slow } : {}),
    makeMul: kind.makeMul ?? 1, needMul: kind.needMul ?? 1, danger: kind.danger ?? 0,
    until: now + (length * 60000) / speed, text,
  };
  w.events.push(e);
  tellEvent(w, e, now);
}

function banditsStrike(w: World, trip: Trip, carrying: boolean, rng: () => number): boolean {
  return carrying && rng() < roadDanger(w, trip.road);
}

function arriveCart(w: World, c: Company, cart: Cart, speed: number, rng: () => number): void {
  const trip = cart.trip!;
  if (c.career) {
    cart.wear=((cart.wear??0)+(content.roads[trip.road].km??0))%30000;
  }
  cart.distanceKm = (cart.distanceKm ?? 0) + (content.roads[trip.road].km ?? 0);
  cart.town = trip.to;
  cart.trip = null;
  record(c,cart,trip.arriveAt,{ trips:1 });
  const to = w.towns[trip.to];
  let note = "";
  if (banditsStrike(w, trip, GOODS.some(g => cart.cargo[g] > 0), rng)) {
    for (const g of GOODS) {
      const held = cart.cargo[g];
      if (!held) continue;
      cart.cargo[g] = Math.floor(held / 2);
      industry.flow(w,"lost",g,held-cart.cargo[g]);
      if (cart.costs?.[g] !== undefined) {
        const losses = Math.round(cart.costs[g] * (held-cart.cargo[g])/held);
        cart.costs[g] -= losses;
        const refund=cart.cover?Math.floor(losses*.8):0;
        c.coins+=refund;
        record(c,cart,trip.arriveAt,{losses:losses-refund},g);
      }
    }
    if (cart.sealed) cart.sealed = Math.floor(cart.sealed / 2);
    note = ` Half the cargo was lost on ${content.roads[trip.road].name}.`;
  }
  // Passing through still counts as visiting: you see prices and hear news.
  observe(c, to, trip.arriveAt, speed);
  for (const e of w.events) if (e.town === to.id) hear(c, e, trip.arriveAt);

  if(w.industry&&cart.job?.kind==="Charter")to.market[cart.job.good].stock+=cart.job.qty;
  campaign.arrival(c,cart,trip.arriveAt);
  expansion.dock(w,c,cart,trip,speed,rng);
  const next = cart.plan?.shift();
  if (!next) {
    delete cart.plan;
    log(c, trip.arriveAt, `${shipName(cart)} docked in ${to.name}.${note}`);
    if (cart.loop) campaign.runLoop(w,c,cart,trip.arriveAt,speed,true);
    if (cart.driver && !cart.driver.paused) {
      if (note) pauseDriver(c,cart,trip.arriveAt,"Bandit losses. Check cargo before continuing.");
      else {
        if (c.career && cart.driver.legs%4===0) c.career.rep++;
        drive(w,c,cart,trip.arriveAt,speed);
      }
    }
    return;
  }
  const nextToll = toll(next), nextFuel = fuelCost(cart, next), fee = nextToll + nextFuel;
  if (c.coins < fee) {
    delete cart.plan;
    log(c, trip.arriveAt, `${shipName(cart)} stopped in ${to.name}: can't pay ${usd(fee)} for fuel and tolls on ${content.roads[next].name}.${note}`);
    return;
  }
  c.coins -= fee;
  record(c,cart,trip.arriveAt,{tolls:nextToll,fuel:nextFuel});
  cart.trip = startTrip(w, next, to.id, trip.arriveAt, speed, shipType(cart)?.speed ?? 1);
  cart.town = null;
  if (!cart.plan!.length) delete cart.plan;
  log(c, trip.arriveAt, `${shipName(cart)} called at ${to.name}, on to ${w.towns[cart.trip.to].name}.${costNote(nextToll, nextFuel)}${note}`);
}

function costNote(tollPaid: number, fuel: number): string {
  return (fuel ? ` Fuel ${usd(fuel)}.` : "") + (tollPaid ? ` Toll ${usd(tollPaid)}.` : "");
}

// Sell one unit at a time so each sale moves the price.
function sellAll(m: Market, qty: number): number {
  let total = 0;
  for (let i = 0; i < qty; i++) { total += sellPrice(m); m.stock += 1; }
  return total;
}

// An idle trader in a town: sell what it carries, then weigh every road and
// good by what it *remembers* the other end paying, minus tolls and risk.
function traderTurn(w: World, t: Trader & { town: string }, i: number, now: number, speed: number, rng: () => number): void {
  const here = w.towns[t.town];
  if (t.good && t.qty > 0) {
    t.coins += sellAll(here.market[t.good], t.qty);
    t.volume=(t.volume??0)+t.qty;
    if (content.campaign) {
      campaign.rivalSold(w,t.town,t.good,now,speed);
      const area=campaign.region(t.town);
      (t.regions??={})[area]=(t.regions[area]??0)+t.qty;
    }
    if (content.campaign && (t.ships??1)<3 && t.coins>TRADER_START_COINS+E.cartPrice) {
      t.coins-=E.cartPrice;
      t.ships=(t.ships??1)+1;
    }
  }
  const capacity=TRADER_CAPACITY*(t.ships??1);
  t.good = null;
  t.qty = 0;
  t.known[t.town] = rivalPrices(here);
  if (now < t.restUntil) return;

  let best: { road: string; good: GoodId; sell: number; score: number } | null = null;
  const asks=GOODS.map(g=>buyPrice(here.market[g]));
  for (const road of roadsFrom(t.town)) {
    const to = otherEnd(road, t.town), seen = t.known[to];
    if (!seen) continue;
    const minutes = roadMinutes(w, road, now, speed,t.town), danger = roadDanger(w, road), fee = toll(road);
    for (let j=0;j<GOODS.length;j++) {
      const g=GOODS[j],price=asks[j],sell=seen.sell[g];
      if (sell===undefined) continue;
      const qty = Math.min(capacity, Math.floor((t.coins - fee) / price));
      if (sell <= price || qty < 1) continue;
      const value = (sell - price) * qty - fee - danger * qty * sell * 0.5;
      const specialist=content.campaign && g===GOODS[t.id%GOODS.length];
      const score = (value / minutes) * (0.6 + rng() * 0.8)*(specialist?1.6:1);
      if (value > 0 && (!best || score > best.score)) best = { road, good: g, sell, score };
    }
  }

  let qty = 0;
  if (best) {
    const m = here.market[best.good], fee = toll(best.road);
    while (qty < capacity && m.stock > 2 && buyPrice(m) < best.sell && t.coins - fee >= buyPrice(m)) {
      t.coins -= buyPrice(m);
      m.stock -= 1;
      qty++;
    }
  }
  if (!best || qty === 0) {
    if (t.coins < TRADER_BROKE) {
      const fresh = newTrader(w, pick(Object.keys(w.towns), rng), now, rng);
      tell(w, t.town, now, `${t.name} Lines went bankrupt in ${here.name} and sold its ship.`);
      tell(w, fresh.town!, now, `A new shipping line, ${fresh.name} Lines, opens an office in ${content.towns[fresh.town!].name}.`);
      w.traders[i] = fresh;
    } else {
      t.restUntil = now + (TRADER_REST_MIN * 60000) / speed;
    }
    return;
  }
  t.coins -= toll(best.road);
  t.good = best.good;
  t.qty = qty;
  t.trip = startTrip(w, best.road, t.town, now, speed);
  (t as Trader).town = null;
}

function step(w: World, now: number, minutes: number, speed: number, rng: () => number): void {
  if(w.industry) industry.step(w,now,speed);
  else stepMarkets(w, minutes, now, speed);
  expansion.production(w,now,speed);
  for(const c of Object.values(w.companies)) expansion.update(c,now);
  w.events = w.events.filter(e => e.until > now);
  maybeStartEvent(w, now, minutes, speed, rng);
  if (w.events.some(e=>e.route===SUEZ)) {
    for (const c of Object.values(w.companies)) for (const k of c.carts) {
      if (!k.trip || k.trip.hold) continue;
      queue(w,k.trip,now);
      if (k.trip.hold) log(c,now,shipName(k)+" will wait at Suez until the canal reopens.");
    }
    for (const t of w.traders) if (t.trip) queue(w,t.trip,now);
    for(const l of w.industry?.loads??[])if(l.trip){queue(w,l.trip,now);l.due=l.trip.arriveAt}
  }
  campaign.forecast(w,now,speed,rng);

  for (const c of Object.values(w.companies))
    for (const cart of c.carts)
      if (cart.trip && cart.trip.arriveAt <= now) arriveCart(w, c, cart, speed, rng);

  w.traders.forEach((t, i) => {
    t.coins -= TRADER_WAGES_PER_MIN * minutes;
    if (t.trip && t.trip.arriveAt <= now) {
      if (banditsStrike(w, t.trip, t.qty > 0, rng)){
        if(t.good)industry.flow(w,"lost",t.good,Math.ceil(t.qty/2));
        t.qty=Math.floor(t.qty/2);
      }
      t.town = t.trip.to;
      t.trip = null;
    }
    if (t.town) traderTurn(w, t as Trader & { town: string }, i, now, speed, rng);
  });
  for (const c of Object.values(w.companies)) {
    campaign.upkeep(w,c,now,speed);
    for(const k of c.carts)if(k.shuttle&&k.town)industry.sail(w,c,k,now,speed);
    if(c.progress?.imports) for(const id of Object.keys(c.progress.imports))
      if(!c.known[id] && campaign.hasFeed(c,id)) c.known[id]=sight(w.towns[id],now);
    for (const id of new Set(c.carts.map(k => k.town))) {
      if (id && (!c.history?.[id] || now - c.known[id].at >= 5*60000/speed))
        observe(c,w.towns[id],now,speed);
    }
  }
}

// Advance the world to `now`. A long gap (server was off) is caught up in steps.
export function tick(w: World, now: number, speed = 1, rng: () => number = Math.random): void {
  const stepMs = (STEP_MIN * 60000) / speed;
  while (w.lastTick < now) {
    let end = Math.min(now, w.lastTick + stepMs);
    if (end <= w.lastTick) throw new Error("Simulation step is too small to advance the clock.");
    // During offline catch-up a driver trades against the market at arrival.
    for (const c of Object.values(w.companies)) for (const k of c.carts) {
      if ((k.driver || k.loop || k.job || k.shuttle) && k.trip && k.trip.arriveAt > w.lastTick) end = Math.min(end,k.trip.arriveAt);
    }
    const minutes = (end - w.lastTick) * speed / 60000;
    w.lastTick = end;
    step(w, end, minutes, speed, rng);
  }
}

// --- Player actions

export type Action =
  | industry.IndustrialAction
  | expansion.ExpansionAction
  | campaign.Command
  | { type: "livery"; cartId: number; hull: string; flag: string }
  | { type: "loadSail"; cartId: number; roads: string[]; good: GoodId; qty: number; expectedTotal: number }
  | { type: "hire"; cartId: number; road: string; out: LoadRule; back: LoadRule | null }
  | { type: "release" | "resume"; cartId: number }
  | { type: "rent"; cartId: number }
  | { type: "store" | "withdraw"; cartId: number; good: GoodId; qty: number }
  | { type: "buy" | "sell"; cartId: number; good: GoodId; qty: number; expectedTotal?: number }
  | { type: "send"; cartId: number; roads: string[] }   // one road, or a chain of them
  | { type: "stop"; cartId: number }                     // drop the rest of the route
  | { type: "rename"; cartId?: number; name: string }    // a ship, or the company when there is no cartId
  | { type: "buyCart"; cartId: number; shipType?: string; auction?:string }
  | { type: "upgrade"; cartId: number };

export class ActionError extends Error {}

function cartIn(c: Company, id: number): Cart & { town: string } {
  const cart = c.carts.find(k => k.id === id);
  if (!cart) throw new ActionError("No such ship.");
  if (!cart.town) throw new ActionError("That ship is at sea.");
  return cart as Cart & { town: string };
}

export function load(cart: Cart | Warehouse): number {
  return GOODS.reduce((s, g) => s + cart.cargo[g], 0);
}

// Simulate the same price changes for previews and execution, without moving stock.
function quoteTrade(market: Market, c: Company, cart: Cart, g: GoodId, buying: boolean, limit: number) {
  const m = { ...market };
  if (!buying) {
    const qty = Math.min(limit, cart.cargo[g]);
    return { qty, total: sellAll(m, qty) };
  }
  if (!canCarry(cart, g)) return { qty: 0, total: 0 };
  const room = Math.min(limit, cart.capacity - load(cart));
  let qty = 0, total = 0;
  while (qty < room && m.stock > 2) {
    const price = buyPrice(m);
    if (total + price > c.coins) break;
    total += price;
    m.stock--;
    qty++;
  }
  return { qty, total };
}

// A later visit by another trader must never change a remembered quote.
// Walk both sides of the spread until the next unit stops adding profit.
function opportunities(w: World, c: Company, cart: Cart, from: Town, speed: number) {
  const deals = [];
  // A mission may justify transporting units below their ordinary resale margin.
  const objectives=new Map<string,number>();
  if(c.progress&&content.pack)for(const [id,line] of Object.entries(content.pack.campaigns)){
    if(!expansion.unlocked(c,line.era))continue;
    const run=c.progress.missions[id];
    const m=line.missions.find(step=>!run?.done.includes(step.id));
    if(m?.good) objectives.set(m.port+":"+m.good,m.qty-(run?.units??0));
  }
  for (const [to, remembered] of Object.entries(c.known)) {
    if (to === from.id || !content.towns[to]) continue;
    const live = campaign.hasFeed(c,to) || c.carts.some(k => k.town === to);
    const destination = live ? w.towns[to].market : freshMarkets(to);
    for (const g of GOODS) {
      if (!live && remembered.sell[g] === undefined) continue;
      if (!cart.cargo[g] && !canCarry(cart, g)) continue;
      const observed = remembered.stock?.[g];
      const selling = { ...destination[g] };
      if (!live && observed !== undefined) {
        // Blend toward ordinary local supply over 40 game minutes. This uses
        // no unseen trades, events or current stock from the destination.
        const age = Math.max(0, w.lastTick - remembered.at) * speed / 60000;
        const normal = selling.target + selling.rate * 40;
        selling.stock = observed + (normal - observed) * (1 - Math.exp(-age / 40));
      }
      // Older saves have a unit quote only, so estimate a single unit.
      const unitOnly = !live && observed === undefined;
      const needed=objectives.get(to+":"+g)??0;
      const source = { ...from.market[g] };
      const held = cart.cargo[g];
      const limit = Math.min(unitOnly ? 1 : 1000, held || cart.capacity - load(cart));
      let total = 0, gross = 0, qty = 0;
      while (qty < limit) {
        const sale = unitOnly ? remembered.sell[g] : sellPrice(selling);
        if (!held) {
          const price = buyPrice(source);
          if ((price >= sale && qty>=needed) || source.stock <= 2 || total + price > c.coins) break;
          total += price;
          source.stock--;
        }
        gross += sale;
        selling.stock++;
        qty++;
      }
      if (!qty) continue;
      const basis = cart.costs?.[g];
      const cost = !held ? total : basis === undefined ? null : Math.round(basis * qty / held);
      deals.push({ to, good: g, held: !!held, qty, cost, gross });
    }
  }
  return deals;
}

export function marketOffers(w: World, c: Company, speed = 1) {
  const order = campaign.tutorial(c);
  const remaining = order ? order.qty - (c.guild?.sold ?? 0) : 0;
  const sealed = c.carts.reduce((n,k) => n + (k.sealed ?? 0), 0);
  return Object.fromEntries(c.carts.filter(k => k.town).map(cart => {
    const town = w.towns[cart.town!];
    const goods = Object.fromEntries(GOODS.map(g => {
      const quote = (buy: boolean, n: number) => quoteTrade(town.market[g], c, cart, g, buy, n);
      return [g, [1,5,1000].map(n => ({ buy: quote(true,n), sell: quote(false,n) }))];
    }));
    let job = null;
    if (order && (cart.town === order.from || cart.town === order.to)) {
      const buy = cart.town === order.from;
      const qty = buy ? Math.max(0, remaining - sealed) : Math.min(remaining, cart.sealed ?? 0);
      job = { type: buy ? "buy" : "sell",
        ...quoteTrade(town.market[order.good], c, cart, order.good, buy, qty) };
    }
    return [cart.id, { goods, job, deals: opportunities(w,c,cart,town,speed) }];
  }));
}

// Only purchases made during the current commission carry its seal.
function guildTrade(c: Company, cart: Cart, good: GoodId, buying: boolean, qty: number, now: number) {
  const guild = c.guild ??= { completed: 0, sold: 0 };
  const order = campaign.tutorial(c);
  if (!order || order.good !== good) return;
  if (buying) {
    if (cart.town === order.from) {
      const sealed = c.carts.reduce((n,k) => n + (k.sealed ?? 0), 0);
      cart.sealed = (cart.sealed ?? 0) + Math.min(qty, Math.max(0, order.qty - guild.sold - sealed));
    }
    return;
  }
  if (!cart.sealed) return;
  // Use sealed cargo first at the destination, last everywhere else.
  if (cart.town !== order.to) {
    cart.sealed = Math.min(cart.sealed, cart.cargo[good]);
    return;
  }
  const delivered = Math.min(qty, cart.sealed);
  cart.sealed -= delivered;
  guild.sold += delivered;
  if (guild.sold < order.qty) return;
  c.coins += order.bonus;
  record(c,cart,now,{bonuses:order.bonus});
  if (c.career) {
    c.career.rep+=2;
    c.career.deliveries++;
    c.career.legacy=false;
  }
  guild.completed++;
  guild.sold = 0;
  for (const k of c.carts) delete k.sealed;
  log(c, now, `Contract · ${order.title} complete! Bonus ${usd(order.bonus)}.`);
}

function transfer(from: Cart | Warehouse, to: Cart | Warehouse, g: GoodId, qty: number) {
  const cost = from.costs?.[g];
  if (cost !== undefined && from.costs) {
    const moved = Math.round(cost * qty / from.cargo[g]);
    from.costs[g] -= moved;
    if (!to.cargo[g] || to.costs?.[g] !== undefined)
      (to.costs ??= {})[g] = (to.costs?.[g] ?? 0) + moved;
  } else if (to.costs) delete to.costs[g];
  from.cargo[g] -= qty;
  to.cargo[g] += qty;
}

function pauseDriver(c: Company, cart: Cart, now: number, reason: string) {
  cart.driver!.paused = reason;
  log(c,now,`${shipName(cart)}'s liner service paused. ${reason}`);
}

function drive(w: World, c: Company, cart: Cart, now: number, speed: number) {
  const d = cart.driver!;
  const town = w.towns[cart.town!];
  const home = town.id === d.home;
  const inbound = home ? d.back : d.out;
  const outgoing = home ? d.out : d.back;
  const pause = (reason: string) => pauseDriver(c,cart,now,reason);
  const cartId = cart.id;
  if (load(cart)) {
    if (!inbound || cart.cargo[inbound.good] !== load(cart)) return pause("Check the load.");
    const {good,minSell} = inbound;
    const market = {...town.market[good]};
    const qty = cart.cargo[good];
    market.stock += qty - 1;
    if (sellPrice(market) < minSell) return pause(`Cannot sell all ${good} at ${usd(minSell)} or more.`);
    execute(w,c,{type:"sell",cartId,good,qty},now,speed);
  }
  const wage = driverWage(w,d.road,now,speed);
  const travel = wage + toll(d.road) + fuelCost(cart, d.road);
  if (c.coins < travel) return pause("Not enough cash for crew, fuel and tolls.");
  if (outgoing) {
    const {good,qty,maxBuy} = outgoing;
    const market = town.market[good];
    const last = {...market,stock:market.stock-qty+1};
    if (last.stock <= 2 || buyPrice(last)>maxBuy) return pause(`Cannot buy ${qty} ${good} at ${usd(maxBuy)} or less.`);
    const quote = quoteTrade(market,c,cart,good,true,qty);
    if (quote.qty !== qty || quote.total + travel > c.coins) return pause("Not enough cash for cargo, crew, fuel and tolls.");
    execute(w,c,{type:"buy",cartId,good,qty},now,speed);
  }
  c.coins -= wage;
  record(c,cart,now,{wages:wage});
  d.legs++;
  execute(w,c,{type:"send",cartId,roads:[d.road]},now,speed);
}

// Names: trimmed, single spaces, printable, 1 to 30 characters.
function cleanName(raw: unknown): string {
  if (typeof raw !== "string") throw new ActionError("Choose a name.");
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (!name || name.length > 30) throw new ActionError("Names are 1 to 30 characters.");
  return name;
}

export function act(w: World, c: Company, a: Action, now: number, speed: number): void {
  if (a.type === "rename") {
    const name = cleanName(a.name);
    if (a.cartId === undefined) {
      c.name = name;
      log(c, now, `The company is now called ${name}.`);
      return;
    }
    const ship = c.carts.find(k => k.id === a.cartId);
    if (!ship) throw new ActionError("No such ship.");
    const old = shipName(ship);
    ship.name = name;
    log(c, now, `${old} was renamed ${name}.`);
    return;
  }
  const cart = c.carts.find(k=>k.id===a.cartId);
  if (!cart) throw new ActionError("No such ship.");
  if (a.type === "livery") {
    for (const color of [a.hull, a.flag]) {
      if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) throw new ActionError("Invalid paint colour.");
    }
    cart.hull = a.hull;
    c.flag = a.flag;
    log(c,now,`Updated ${shipName(cart)} and the company flag.`);
    return;
  }
  if (a.type==="industry") return industry.command(w,c,cart,a,now);
  if(cart.shuttle)throw new ActionError("Release the industrial shuttle first.");
  if (a.type==="expand") return expansion.command(w,c,cart,a,now,speed);
  if (a.type==="office" || a.type==="report" || a.type==="repeat" || a.type==="take" || a.type==="drop" || a.type==="cover" || a.type==="repair" ||
      a.type==="engine" || a.type==="endLoop" || a.type==="retryLoop" || a.type==="orders" || a.type==="circuit")
    return campaign.command(w,c,cart,a,now,speed);
  if (cart.loop) throw new ActionError("End the circuit before taking manual control.");
  if (cart.job && a.type==="hire") throw new ActionError("Finish the current job first.");
  if (a.type==="release") {
    if (!cart.driver) throw new ActionError("This ship has no liner service.");
    delete cart.driver;
    log(c,now,`${shipName(cart)} is back under your orders.`);
    return;
  }
  if (a.type==="resume") {
    if (!cart.driver?.paused || !cart.town) throw new ActionError("The liner service is not paused.");
    delete cart.driver.paused;
    return drive(w,c,cart,now,speed);
  }
  if (cart.driver) throw new ActionError("End the liner service before giving this ship orders.");
  if (a.type==="hire") {
    if (c.career && c.career.rep<10) throw new ActionError("Fixed liner services require 10 reputation.");
    if (!cart.town || load(cart)) throw new ActionError("Start with an empty ship in port.");
    if (!roadsFrom(cart.town).includes(a.road)) throw new ActionError("Choose a route from this port.");
    function rule(r: LoadRule): LoadRule {
      if (!r || !GOODS.includes(r.good) || !Number.isInteger(r.qty) || r.qty < 1 ||
          r.qty > Math.min(1000,cart!.capacity) || !canCarry(cart!, r.good) || ![r.maxBuy,r.minSell].every(n=>Number.isSafeInteger(n) && n>0))
        throw new ActionError("Check goods, quantity and unit limits.");
      return {good:r.good,qty:r.qty,maxBuy:r.maxBuy,minSell:r.minSell};
    }
    cart.driver = { home:cart.town, road:a.road, out:rule(a.out), back:a.back===null?null:rule(a.back), legs:0 };
    return drive(w,c,cart,now,speed);
  }
  execute(w,c,a,now,speed);
}

export function execute(w: World, c: Company, a: Action, now: number, speed: number): void {
  if (a.type === "stop") {
    const cart = c.carts.find(k => k.id === a.cartId);
    if (!cart?.trip) throw new ActionError("That ship isn't at sea.");
    if (!cart.plan) throw new ActionError("It's already stopping at the next port.");
    delete cart.plan;
    log(c, now, `${shipName(cart)} will stop in ${w.towns[cart.trip.to].name}.`);
    return;
  }
  if (a.cartId===undefined) throw new ActionError("Select a ship.");
  const cart = cartIn(c, a.cartId);
  const town = w.towns[cart.town];

  if (a.type === "rent") {
    const old = c.warehouses?.[town.id];
    if (old && old.until > now) throw new ActionError("This lease is still active.");
    if (c.coins < E.warehouseRent) throw new ActionError("Not enough cash to lease terminal space.");
    const until = now + content.seasons.minutes * 60000 / speed;
    (c.warehouses ??= {})[town.id] = { cargo: emptyCargo(), ...old, until };
    c.coins -= E.warehouseRent;
    record(c,cart,now,{rent:E.warehouseRent});
    log(c,now,`Leased terminal space in ${town.name} for ${usd(E.warehouseRent)}.`);
    return;
  }
  if (a.type === "store" || a.type === "withdraw") {
    const wh = c.warehouses?.[town.id];
    if (!wh) throw new ActionError("No terminal space leased here.");
    const { good: g, qty } = a;
    if (a.type === "withdraw" && !canCarry(cart, g)) throw new ActionError(`${shipName(cart)} can't carry ${g}.`);
    if (!GOODS.includes(g) || !Number.isSafeInteger(qty) || qty < 1) throw new ActionError("Invalid transfer.");
    if (a.type === "store") {
      if (wh.until <= now) throw new ActionError("Renew before depositing goods.");
      const sealed = campaign.tutorial(c)?.good === g ? cart.sealed ?? 0 : 0;
      if (cart.cargo[g] - sealed - (cart.job?.good===g?cart.job.loaded:0) < qty) throw new ActionError("Contract cargo can't be stored.");
      if (load(wh) + qty > E.warehouseCapacity) throw new ActionError("Terminal space full.");
      transfer(cart, wh, g, qty);
    } else {
      if (wh.cargo[g] < qty || load(cart) + qty > cart.capacity) throw new ActionError("Check stock and space aboard.");
      transfer(wh, cart, g, qty);
      if (cart.origins) delete cart.origins[g];
    }
    log(c,now,`${a.type === "store" ? "Landed" : "Loaded"} ${qty} ${g} ${a.type === "store" ? "into" : "from"} the terminal in ${town.name}.`);
    return;
  }
  if (a.type === "buy" || a.type === "sell") {
    if (!GOODS.includes(a.good)) throw new ActionError("Unknown good.");
    if (a.type === "buy" && !canCarry(cart, a.good)) throw new ActionError(`${shipName(cart)} is a ${shipType(cart)!.name.toLowerCase()}: it can't carry ${a.good}.`);
    if (!Number.isInteger(a.qty) || a.qty < 1 || a.qty > 1000) throw new ActionError("Bad amount.");
    const m = town.market[a.good];
    const { qty, total } = quoteTrade(m, c, cart, a.good, a.type === "buy", a.qty);
    // Prices drift a little between the browser's last poll and the click as stock
    // recovers. Trade at today's price if it is at most 1% worse than what the player
    // saw (a better price is always fine); a bigger move or a different quantity
    // asks them to look again.
    if (a.expectedTotal !== undefined) {
      const worse = a.type === "buy" ? total - a.expectedTotal : a.expectedTotal - total;
      if (a.qty !== qty || worse > Math.abs(a.expectedTotal) * PRICE_TOLERANCE)
        throw new ActionError("Offer changed. Check the updated price and try again.");
    }
    const held = cart.cargo[a.good];
    const cost = cart.costs?.[a.good];
    let margin = "";
    if (a.type === "buy") {
      if (!qty) throw new ActionError("Check stock, cash and space aboard.");
      if (!held || cost !== undefined) (cart.costs ??= {})[a.good] = (cost ?? 0) + total;
      m.stock -= qty;
      c.coins -= total;
      record(c,cart,now,{purchases:total});
      if (cart.origins) delete cart.origins[a.good];
      cart.cargo[a.good] += qty;
    } else {
      if (qty === 0) throw new ActionError("Nothing to sell.");
      if (cost !== undefined && cart.costs) {
        const basis = Math.round(cost * qty / held);
        cart.costs[a.good] -= basis;
        const gain = total - basis;
        record(c,cart,now,{sales:total,cost:basis},a.good);
        margin = ` Margin ${gain >= 0 ? "+" : "-"}${usd(Math.abs(gain))}.`;
      } else record(c,cart,now,{sales:total,unpriced:total});
      expansion.sold(c,cart,a.good,qty,total,now);
      m.stock += qty;
      c.coins += total;
      cart.cargo[a.good] -= qty;
    }
    // Buying the contract's good anywhere but its source is easy to do by mistake: say so.
    const order = campaign.tutorial(c);
    const offContract = a.type === "buy" && order?.good === a.good && town.id !== order.from
      ? ` These don't count for the contract: only ${a.good} bought in ${content.towns[order.from].name} does.` : "";
    log(c, now, `${shipName(cart)} ${a.type === "buy" ? "loaded" : "sold"} ${qty} ${a.good} in ${town.name} for ${usd(total)}.${margin}${offContract}`);
    if (!cart.loop) guildTrade(c, cart, a.good, a.type === "buy", qty, now);
    campaign.trade(c,cart,a.good,a.type==="buy",qty,now);
  } else if (a.type === "send" || a.type === "loadSail") {
    const roads = a.roads;
    if (!Array.isArray(roads) || roads.length < 1 || roads.length > MAX_PLAN) throw new ActionError("Bad route.");
    // Each road must start where the previous one ended.
    let at = cart.town;
    for (const r of roads) {
      if (typeof r !== "string" || !content.roads[r] || !roadEnds(r).includes(at)) throw new ActionError("That route doesn't connect.");
      at = otherEnd(r, at);
    }
    if (a.type === "loadSail") {
      // Validate the entire itinerary before touching stock. Reserve the actual
      // cost of every leg even when the quote is within price tolerance.
      if (!Number.isSafeInteger(a.expectedTotal) || a.expectedTotal < 1 ||
          !GOODS.includes(a.good) || !Number.isInteger(a.qty) || a.qty < 1 || a.qty > 1000)
        throw new ActionError("Check the load and price.");
      const purchase = quoteTrade(town.market[a.good], c, cart, a.good, true, a.qty);
      const fees = roads.reduce((sum,r) => sum + toll(r) + fuelCost(cart,r), 0);
      if (purchase.total + fees > c.coins) throw new ActionError("Keep enough cash for fuel and tolls.");
      execute(w,c,{ ...a, type:"buy" },now,speed);
    }
    const [first, ...rest] = roads;
    const tollDue = toll(first), fuel = fuelCost(cart, first), fee = tollDue + fuel;
    if (c.coins < fee) throw new ActionError(`This voyage needs ${usd(fee)} for fuel and tolls.`);
    c.coins -= fee;
    cart.origins = Object.fromEntries(GOODS.filter(g=>cart.cargo[g]).map(g=>[g,cart.town]));
    record(c,cart,now,{tolls:tollDue,fuel});
    cart.trip = startTrip(w, first, cart.town, now, speed, shipType(cart)?.speed ?? 1);
    if (rest.length) cart.plan = rest; else delete cart.plan;
    const goal = rest.length ? ` (route to ${w.towns[at].name})` : "";
    log(c, now, `${shipName(cart)} sailed from ${town.name} for ${w.towns[cart.trip.to].name} by ${content.roads[first].name}${goal}.${costNote(tollDue, fuel)}`);
    (cart as Cart).town = null;
  } else if (a.type === "buyCart") {
    const typeId = a.shipType ?? E.startShip;
    const t = content.shipTypes ? content.shipTypes[typeId ?? ""] : undefined;
    if (content.shipTypes && (!t || typeof typeId!=="string" || !Object.hasOwn(content.shipTypes,typeId))) throw new ActionError("No such ship type.");
    const quote=content.pack ? expansion.shipQuote(w,c,typeId!,now,speed,a.auction) : null;
    const price=quote?.price??t?.price??CART_PRICE;
    if (c.coins < price) throw new ActionError(`${t ? `A ${t.name.toLowerCase()}` : "A ship"} costs ${usd(price)}.`);
    c.coins -= price;
    record(c,cart,now,{equipment:price});
    const ship: Cart = { id: c.nextCartId++, town: cart.town, trip: null, capacity: t?.capacity ?? 10, cargo: emptyCargo(), ...(t ? { type: typeId } : {}) };
    if(quote) {
      ship.paid=quote.price;ship.wear=quote.wear;
      if(a.auction!==undefined) c.progress!.auction=a.auction;
      expansion.equip(c,ship);
    }
    c.carts.push(ship);
    log(c, now, `Bought ${shipName(ship)}${t ? `, a ${t.name.toLowerCase()},` : ""} in ${town.name}.`);
  } else if (a.type === "upgrade") {
    if (c.coins < UPGRADE_PRICE) throw new ActionError(`A refit costs ${usd(UPGRADE_PRICE)}.`);
    c.coins -= UPGRADE_PRICE;
    record(c,cart,now,{equipment:UPGRADE_PRICE});
    cart.capacity += E.upgradeCapacity;
    log(c, now, `${shipName(cart)} was refitted to carry ${cart.capacity} ${unitWord(cart)}.`);
  }
  observe(c, town, now, speed);
}
