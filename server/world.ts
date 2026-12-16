// The simulation. Plain data and pure functions: no HTTP, no database.
// Fixed content (towns, goods, roads) comes from content/world.json.

import { content, roadEnds } from "./content.ts";

export type GoodId = string;
export const GOODS: GoodId[] = Object.keys(content.goods);
const E = content.economy;

export interface Market {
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
  road: string;
  from: string;
  to: string;
  departAt: number;
  arriveAt: number;
}

export interface Cart {
  id: number;
  town: string | null;   // null while travelling
  trip: Trip | null;
  plan?: string[];       // roads still to take after this trip (multi-stop route)
  capacity: number;
  cargo: Record<GoodId, number>;
}

const MAX_PLAN = 12;

export interface Sighting {
  at: number;
  buy: Record<GoodId, number>;
  sell: Record<GoodId, number>;
}

export interface Company {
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
  id: number;
  name: string;
  town: string | null;
  trip: Trip | null;
  good: GoodId | null;
  qty: number;
  coins: number;
  known: Record<string, Sighting>;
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
}

export interface World {
  version: number;
  epoch: number;         // when the calendar started
  lastTick: number;
  towns: Record<string, Town>;
  companies: Record<string, Company>;
  traders: Trader[];
  nextTraderId: number;
  events: WorldEvent[];
  nextEventId: number;
}

export const VERSION = 3;
export const CART_PRICE = E.cartPrice;
export const UPGRADE_PRICE = E.upgradePrice;
const SPREAD = 0.1;            // buy 10% above mid price, sell 10% below
const ELASTICITY = 0.8;
const RECOVERY_PER_MIN = 0.02; // share of the gap to target closed per minute (local trade, spoilage)
const STEP_MIN = 5;            // long catch-ups are simulated in steps of this many minutes
const LOG_LIMIT = 60;
const TRADER_COUNT = 6;
const TRADER_CAPACITY = 8;
const TRADER_START_COINS = 300;
const TRADER_REST_MIN = 3;
const TRADER_BROKE = 15;
const TRADER_WAGES_PER_MIN = 2.5;   // drivers and fodder: money has to leave the world somewhere
const EVENT_CHANCE_PER_MIN = 1 / 25;
const TRADER_NAMES = ["Hadda", "Orm", "Ilse", "Bekk", "Tamsin", "Corwen", "Yara", "Piet", "Maud", "Ansel", "Brin", "Odo", "Sefa", "Wenna"];

// --- Events: what can happen, and to whom.
interface EventKind {
  kind: string;
  goods: GoodId[];
  where: "maker" | "any" | "road";
  makeMul?: number;
  needMul?: number;
  danger?: number;
  minutes: [number, number];
  text: string;
}

const EVENT_KINDS: EventKind[] = [
  { kind: "harvest_failure", goods: ["grain"], where: "maker", makeMul: 0, minutes: [40, 90], text: "The harvest failed around {town}." },
  { kind: "bumper_harvest", goods: ["grain"], where: "maker", makeMul: 3, minutes: [30, 60], text: "A bumper harvest in {town}: grain is everywhere." },
  { kind: "mine_collapse", goods: ["salt", "iron"], where: "maker", makeMul: 0, minutes: [40, 90], text: "A mine collapsed near {town}." },
  { kind: "festival", goods: ["wine", "grain", "spice"], where: "any", needMul: 3, minutes: [20, 45], text: "{town} holds a festival: wine, bread and spice run short." },
  { kind: "fashion", goods: ["cloth"], where: "any", needMul: 3, minutes: [30, 60], text: "Everyone in {town} wants new clothes." },
  { kind: "bandits", goods: [], where: "road", danger: 0.35, minutes: [30, 60], text: "Bandits are working {road} near {town}." },
];

// --- Building the world

function freshMarkets(townId: string): Record<GoodId, Market> {
  const def = content.towns[townId];
  const markets: Record<GoodId, Market> = {};
  for (const [g, good] of Object.entries(content.goods)) {
    const makes = def.makes.includes(g), needs = def.needs.includes(g);
    markets[g] = {
      eq: good.price * (makes ? E.makerPrice : needs ? E.needPrice : 1),
      stock: E.targetStock,
      target: E.targetStock,
      rate: makes ? E.makeRate : needs ? -E.needRate : 0,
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
  const known: Record<string, Sighting> = {};
  for (const id of Object.keys(w.towns)) known[id] = sight(w.towns[id], now);
  return {
    id: w.nextTraderId++, name: pick(free.length ? free : TRADER_NAMES, rng), town, trip: null,
    good: null, qty: 0, coins: TRADER_START_COINS, known, restUntil: 0,
  };
}

export function newWorld(now: number, rng: () => number = Math.random): World {
  const w: World = {
    version: VERSION, epoch: now, lastTick: now, towns: freshTowns(), companies: {},
    traders: [], nextTraderId: 1, events: [], nextEventId: 1,
  };
  const townIds = Object.keys(w.towns);
  for (let i = 0; i < TRADER_COUNT; i++) w.traders.push(newTrader(w, townIds[i % townIds.length], now, rng));
  return w;
}

// Bring a saved world up to the current version.
export function migrate(w: World, now: number): World {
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
      log(c, now, "The map grew: new towns, goods and roads.");
      fresh.companies[c.id] = c;
    }
    return fresh;
  }
  return w;
}

// --- Prices, roads, seasons

function midPrice(m: Market): number {
  return m.eq * Math.pow(m.target / Math.max(m.stock, 1), ELASTICITY);
}

export function buyPrice(m: Market): number {
  return Math.max(1, Math.round(midPrice(m) * (1 + SPREAD)));
}

export function sellPrice(m: Market): number {
  return Math.max(1, Math.round(midPrice(m) * (1 - SPREAD)));
}

export function sight(town: Town, now: number): Sighting {
  const buy = emptyCargo(), sell = emptyCargo();
  for (const g of GOODS) {
    buy[g] = buyPrice(town.market[g]);
    sell[g] = sellPrice(town.market[g]);
  }
  return { at: now, buy, sell };
}

export function season(w: World, now: number, speed: number): number {
  const gameMinutes = ((now - w.epoch) * speed) / 60000;
  return Math.floor(gameMinutes / content.seasons.minutes) % content.seasons.names.length;
}

const WINTER = content.seasons.names.indexOf("winter");

export function roadsFrom(town: string): string[] {
  return Object.keys(content.roads).filter(id => roadEnds(id).includes(town));
}

function otherEnd(road: string, town: string): string {
  const [a, b] = roadEnds(road);
  return a === town ? b : a;
}

export function roadMinutes(w: World, road: string, now: number, speed: number): number {
  const r = content.roads[road];
  const slow = r.kind === "pass" && season(w, now, speed) === WINTER ? content.seasons.passSlowdownInWinter : 1;
  return r.minutes * slow;
}

export function roadDanger(w: World, road: string): number {
  return content.roads[road].danger + w.events.filter(e => e.road === road).reduce((s, e) => s + e.danger, 0);
}

function toll(road: string): number {
  return content.roads[road].toll ?? 0;
}

function startTrip(w: World, road: string, from: string, now: number, speed: number): Trip {
  return { road, from, to: otherEnd(road, from), departAt: now, arriveAt: now + (roadMinutes(w, road, now, speed) * 60000) / speed };
}

// --- News

function log(c: Company, now: number, text: string): void {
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
    if (c.carts.some(k => k.town === e.town)) hear(c, e, now);
}

// --- Companies

export function getCompany(w: World, id: string, now: number): Company {
  let c = w.companies[id];
  if (!c) {
    const start = E.startTown;
    c = {
      id,
      coins: E.startCoins,
      carts: [{ id: 1, town: start, trip: null, capacity: 10, cargo: emptyCargo() }],
      nextCartId: 2,
      known: { [start]: sight(w.towns[start], now) },
      heard: [],
      log: [],
    };
    // The innkeeper's tip: the best place nearby to sell what this town makes.
    const made = content.towns[start].makes[0];
    const tips = roadsFrom(start).map(r => otherEnd(r, start)).filter(t => content.towns[t].needs.includes(made));
    let text = `You arrive in ${content.towns[start].name} with a cart and ${E.startCoins} coins.`;
    if (made && tips.length) {
      c.known[tips[0]] = sight(w.towns[tips[0]], now);
      text += ` The innkeeper says ${content.towns[tips[0]].name} pays well for ${made}.`;
    }
    log(c, now, text);
    w.companies[id] = c;
  }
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

function stepMarkets(w: World, minutes: number): void {
  const k = 1 - Math.pow(1 - RECOVERY_PER_MIN, minutes);
  for (const t of Object.values(w.towns))
    for (const g of GOODS) {
      const m = t.market[g];
      m.stock += effectiveRate(w, t.id, g, m.rate) * minutes;
      m.stock += (m.target - m.stock) * k;
      m.stock = Math.min(Math.max(m.stock, 2), m.target * 4);
    }
}

function maybeStartEvent(w: World, now: number, minutes: number, speed: number, rng: () => number): void {
  if (rng() >= 1 - Math.pow(1 - EVENT_CHANCE_PER_MIN, minutes)) return;
  const kind = pick(EVENT_KINDS, rng);
  let town: string, road: string | null = null;
  if (kind.where === "road") {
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
  const text = kind.text
    .replace("{town}", content.towns[town].name)
    .replace("{road}", road ? content.roads[road].name : "");
  const e: WorldEvent = {
    id: w.nextEventId++, kind: kind.kind, town, road, goods: kind.goods,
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
  cart.town = trip.to;
  cart.trip = null;
  const to = w.towns[trip.to];
  let note = "";
  if (banditsStrike(w, trip, GOODS.some(g => cart.cargo[g] > 0), rng)) {
    for (const g of GOODS) cart.cargo[g] = Math.floor(cart.cargo[g] / 2);
    note = ` Bandits took half the load on ${content.roads[trip.road].name}.`;
  }
  // Passing through still counts as visiting: you see prices and hear news.
  c.known[to.id] = sight(to, trip.arriveAt);
  for (const e of w.events) if (e.town === to.id) hear(c, e, trip.arriveAt);

  const next = cart.plan?.shift();
  if (!next) {
    delete cart.plan;
    log(c, trip.arriveAt, `Cart ${cart.id} arrived in ${to.name}.${note}`);
    return;
  }
  const fee = toll(next);
  if (c.coins < fee) {
    delete cart.plan;
    log(c, trip.arriveAt, `Cart ${cart.id} stopped in ${to.name}: can't pay the ${fee} toll on ${content.roads[next].name}.${note}`);
    return;
  }
  c.coins -= fee;
  cart.trip = startTrip(w, next, to.id, trip.arriveAt, speed);
  cart.town = null;
  if (!cart.plan!.length) delete cart.plan;
  log(c, trip.arriveAt, `Cart ${cart.id} passed through ${to.name}, on to ${w.towns[cart.trip.to].name}.${fee ? ` Toll ${fee}.` : ""}${note}`);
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
  if (t.good && t.qty > 0) t.coins += sellAll(here.market[t.good], t.qty);
  t.good = null;
  t.qty = 0;
  t.known[t.town] = sight(here, now);
  if (now < t.restUntil) return;

  let best: { road: string; good: GoodId; sell: number; score: number } | null = null;
  for (const road of roadsFrom(t.town)) {
    const to = otherEnd(road, t.town), seen = t.known[to];
    if (!seen) continue;
    const minutes = roadMinutes(w, road, now, speed), danger = roadDanger(w, road), fee = toll(road);
    for (const g of GOODS) {
      const price = buyPrice(here.market[g]), sell = seen.sell[g];
      const qty = Math.min(TRADER_CAPACITY, Math.floor((t.coins - fee) / price));
      if (sell <= price || qty < 1) continue;
      const value = (sell - price) * qty - fee - danger * qty * sell * 0.5;
      const score = (value / minutes) * (0.6 + rng() * 0.8);
      if (value > 0 && (!best || score > best.score)) best = { road, good: g, sell, score };
    }
  }

  let qty = 0;
  if (best) {
    const m = here.market[best.good], fee = toll(best.road);
    while (qty < TRADER_CAPACITY && m.stock > 2 && buyPrice(m) < best.sell && t.coins - fee >= buyPrice(m)) {
      t.coins -= buyPrice(m);
      m.stock -= 1;
      qty++;
    }
  }
  if (!best || qty === 0) {
    if (t.coins < TRADER_BROKE) {
      const fresh = newTrader(w, pick(Object.keys(w.towns), rng), now, rng);
      tell(w, t.town, now, `${t.name} went broke in ${here.name} and sold the wagon.`);
      tell(w, fresh.town!, now, `A new merchant, ${fresh.name}, sets up in ${content.towns[fresh.town!].name}.`);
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
  t.town = null;
}

function step(w: World, now: number, minutes: number, speed: number, rng: () => number): void {
  stepMarkets(w, minutes);
  w.events = w.events.filter(e => e.until > now);
  maybeStartEvent(w, now, minutes, speed, rng);

  for (const c of Object.values(w.companies))
    for (const cart of c.carts)
      if (cart.trip && cart.trip.arriveAt <= now) arriveCart(w, c, cart, speed, rng);

  w.traders.forEach((t, i) => {
    t.coins -= TRADER_WAGES_PER_MIN * minutes;
    if (t.trip && t.trip.arriveAt <= now) {
      if (banditsStrike(w, t.trip, t.qty > 0, rng)) t.qty = Math.floor(t.qty / 2);
      t.town = t.trip.to;
      t.trip = null;
    }
    if (t.town) traderTurn(w, t as Trader & { town: string }, i, now, speed, rng);
  });
}

// Advance the world to `now`. A long gap (server was off) is caught up in steps.
export function tick(w: World, now: number, speed = 1, rng: () => number = Math.random): void {
  const stepMs = (STEP_MIN * 60000) / speed;
  while (now - w.lastTick > stepMs) {
    w.lastTick += stepMs;
    step(w, w.lastTick, STEP_MIN, speed, rng);
  }
  const minutes = ((now - w.lastTick) * speed) / 60000;
  if (minutes > 0) step(w, now, minutes, speed, rng);
  w.lastTick = now;
}

// --- Player actions

export type Action =
  | { type: "buy" | "sell"; cartId: number; good: GoodId; qty: number }
  | { type: "send"; cartId: number; roads: string[] }   // one road, or a chain of them
  | { type: "stop"; cartId: number }                     // drop the rest of the route
  | { type: "buyCart"; cartId: number }
  | { type: "upgrade"; cartId: number };

export class ActionError extends Error {}

function cartIn(c: Company, id: number): Cart & { town: string } {
  const cart = c.carts.find(k => k.id === id);
  if (!cart) throw new ActionError("No such cart.");
  if (!cart.town) throw new ActionError("That cart is on the road.");
  return cart as Cart & { town: string };
}

function load(cart: Cart): number {
  return GOODS.reduce((s, g) => s + cart.cargo[g], 0);
}

// Apply a player action. Throws ActionError if it is not allowed.
export function act(w: World, c: Company, a: Action, now: number, speed: number): void {
  if (a.type === "stop") {
    const cart = c.carts.find(k => k.id === a.cartId);
    if (!cart?.trip) throw new ActionError("That cart isn't travelling.");
    if (!cart.plan) throw new ActionError("It's already stopping at the next town.");
    delete cart.plan;
    log(c, now, `Cart ${cart.id} will stop in ${w.towns[cart.trip.to].name}.`);
    return;
  }
  const cart = cartIn(c, a.cartId);
  const town = w.towns[cart.town];

  if (a.type === "buy" || a.type === "sell") {
    if (!GOODS.includes(a.good)) throw new ActionError("Unknown good.");
    if (!Number.isInteger(a.qty) || a.qty < 1 || a.qty > 1000) throw new ActionError("Bad amount.");
    const m = town.market[a.good];
    let qty = 0, total = 0;
    if (a.type === "buy") {
      while (qty < a.qty && c.coins - total >= buyPrice(m) && load(cart) + qty < cart.capacity && m.stock > 2) {
        total += buyPrice(m);
        m.stock -= 1;
        qty++;
      }
      if (qty === 0) throw new ActionError("Can't buy any: no coins or no room.");
      c.coins -= total;
      cart.cargo[a.good] += qty;
    } else {
      qty = Math.min(a.qty, cart.cargo[a.good]);
      if (qty === 0) throw new ActionError("Nothing to sell.");
      total = sellAll(m, qty);
      c.coins += total;
      cart.cargo[a.good] -= qty;
    }
    log(c, now, `${a.type === "buy" ? "Bought" : "Sold"} ${qty} ${a.good} in ${town.name} for ${total}.`);
  } else if (a.type === "send") {
    const roads = a.roads;
    if (!Array.isArray(roads) || roads.length < 1 || roads.length > MAX_PLAN) throw new ActionError("Bad route.");
    // Each road must start where the previous one ended.
    let at = cart.town;
    for (const r of roads) {
      if (typeof r !== "string" || !content.roads[r] || !roadEnds(r).includes(at)) throw new ActionError("That route doesn't connect.");
      at = otherEnd(r, at);
    }
    const [first, ...rest] = roads;
    const fee = toll(first);
    if (c.coins < fee) throw new ActionError(`The toll is ${fee}.`);
    c.coins -= fee;
    cart.trip = startTrip(w, first, cart.town, now, speed);
    if (rest.length) cart.plan = rest; else delete cart.plan;
    const goal = rest.length ? ` (route to ${w.towns[at].name})` : "";
    log(c, now, `Cart ${cart.id} left ${town.name} for ${w.towns[cart.trip.to].name} by ${content.roads[first].name}${goal}.${fee ? ` Toll ${fee}.` : ""}`);
    cart.town = null;
  } else if (a.type === "buyCart") {
    if (c.coins < CART_PRICE) throw new ActionError(`A cart costs ${CART_PRICE}.`);
    c.coins -= CART_PRICE;
    c.carts.push({ id: c.nextCartId++, town: cart.town, trip: null, capacity: 10, cargo: emptyCargo() });
    log(c, now, `Bought a new cart in ${town.name}.`);
  } else if (a.type === "upgrade") {
    if (c.coins < UPGRADE_PRICE) throw new ActionError(`An upgrade costs ${UPGRADE_PRICE}.`);
    c.coins -= UPGRADE_PRICE;
    cart.capacity += E.upgradeCapacity;
    log(c, now, `Cart ${cart.id} now carries ${cart.capacity}.`);
  }
  c.known[town.id] = sight(town, now);
}
