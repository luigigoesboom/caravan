// The world's fixed content (towns, goods, roads, numbers), read from
// content/world.json. Edit that file to add towns, goods or roads.

import { readFileSync } from "node:fs";
import { join } from "node:path";

export type Point = [number, number];

export interface GoodDef { name: string; price: number; icon: string; color: string }
export interface TownDef { name: string; pos: Point; look: string[]; makes: string[]; needs: string[] }
export type RoadKind = "road" | "pass" | "ferry";
export interface RoadDef {
  name: string;
  kind: RoadKind;
  minutes: number;
  danger: number;
  toll?: number;
  path: Point[];
}

export interface Content {
  orders: { title: string; from: string; to: string; good: string; qty: number; bonus: number }[];
  map: { width: number; height: number; river: { x: number; wiggle: number } };
  goods: Record<string, GoodDef>;
  towns: Record<string, TownDef>;
  roads: Record<string, RoadDef>;
  seasons: { names: string[]; minutes: number; passSlowdownInWinter: number };
  economy: {
    warehouseRent: number; warehouseCapacity: number;
    tradeGoodsMakerPrice: number; tradeGoodsNeedPrice: number;
    turnover: Record<string, number>;
    startCoins: number; startTown: string; cartPrice: number; upgradePrice: number; upgradeCapacity: number;
    makerPrice: number; needPrice: number; makeRate: number; needRate: number; targetStock: number;
  };
}

// Road ids look like "a-b" or "a-b-2"; the two ends are the first two parts.
export function roadEnds(id: string): [string, string] {
  const [a, b] = id.split("-");
  return [a, b];
}

function check(c: Content): Content {
  const fail = (msg: string) => { throw new Error(`content/world.json: ${msg}`); };
  for (const n of [c.economy.tradeGoodsMakerPrice, c.economy.tradeGoodsNeedPrice])
    if (!Number.isFinite(n) || n <= 0) fail("invalid trade good price multiplier");
  for (const [good, rate] of Object.entries(c.economy.turnover))
    if (!c.goods[good] || !Number.isFinite(rate) || rate <= 0) fail(`invalid turnover for ${good}`);
  for (const n of [c.economy.warehouseRent, c.economy.warehouseCapacity])
    if (!Number.isSafeInteger(n) || n < 1) fail("invalid warehouse terms");
  for (const o of c.orders) {
    if (!c.towns[o.from]?.makes.includes(o.good) || !c.towns[o.to]?.needs.includes(o.good)
      || !Number.isSafeInteger(o.qty) || o.qty < 1 || !Number.isSafeInteger(o.bonus) || o.bonus < 1)
      fail(`invalid guild order: ${o.title}`);
  }
  for (const [id, t] of Object.entries(c.towns))
    for (const g of [...t.makes, ...t.needs]) if (!c.goods[g]) fail(`town ${id} uses unknown good ${g}`);
  for (const id of Object.keys(c.roads)) {
    const [a, b] = roadEnds(id);
    if (!c.towns[a] || !c.towns[b]) fail(`road ${id} must be named after two towns`);
    const path = c.roads[id].path;
    const first = path[0], last = path[path.length - 1];
    const at = (p: Point, town: string) => p[0] === c.towns[town].pos[0] && p[1] === c.towns[town].pos[1];
    if (!at(first, a) || !at(last, b)) fail(`road ${id} path must start at ${a} and end at ${b}`);
  }
  if (!c.towns[c.economy.startTown]) fail(`unknown startTown ${c.economy.startTown}`);
  return c;
}

export const content: Content = check(
  JSON.parse(readFileSync(join(import.meta.dirname, "..", "content", "world.json"), "utf8")),
);
