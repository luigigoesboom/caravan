import type { Cart, Company } from "./world.ts";
import { content } from "./content.ts";

function totals() {
  return { earnings:0, investment:0, sales: 0, purchases: 0, cost: 0, unpriced: 0, losses: 0, bonuses: 0,
    service: 0, tolls: 0, fuel: 0, wages: 0, rent: 0, equipment: 0, trips: 0, profit: 0 };
}
type Totals = ReturnType<typeof totals>;
export interface Accounts {
  since: number;
  total: Totals;
  days: Record<string, Totals>;
  carts: Record<number, Totals>;
  goods: Record<string, number>;
  routes: Record<string, number>;
}

// Cash paid for cargo becomes an expense only when sold or lost. Equipment
// remains an asset. Old saves can contain cargo with no recorded cost.
export function record(c: Company, cart: Cart | null, at: number, entry: Partial<Omit<Totals,"profit">>, good?: string) {
  const a: Accounts = c.accounts ??= { since: at, total: totals(), days: {}, carts: {}, goods: {}, routes: {} };
  const day = new Date(at).toISOString().slice(0,10);
  const d = { ...totals(), ...entry };
  const margin = d.sales - d.unpriced - d.cost - d.losses;
  d.profit = margin + d.earnings - d.investment + d.bonuses - d.tolls - d.fuel - d.wages - d.rent - d.service;
  for (const bucket of [a.total, a.days[day] ??= totals(), ...(cart ? [a.carts[cart.id] ??= totals()] : [])]) {
    for (const k of Object.keys(d) as (keyof Totals)[]) bucket[k] = (bucket[k] ?? 0) + d[k];
  }
  if (Object.keys(a.days).length > 30) delete a.days[Object.keys(a.days).sort()[0]];
  if (good && (d.cost || d.losses || d.sales > d.unpriced)) {
    a.goods[good] = (a.goods[good] ?? 0) + margin;
    const origin = cart?.origins?.[good];
    if (origin && origin !== cart?.town && d.sales > d.unpriced) {
      const route = origin + " → " + cart?.town;
      a.routes[route] = (a.routes[route] ?? 0) + margin;
    }
  }
}

export function assets(c: Company) {
  const e = content.economy;
  let stock = 0, unknown = 0, equipment = c.industrial?.invested??0;
  for (const k of [...c.carts, ...Object.values(c.warehouses ?? {})]) {
    for (const [g,n] of Object.entries(k.cargo)) {
      if (k.costs?.[g] === undefined) unknown += n;
      else stock += k.costs[g];
    }
  }
  // Ships at their type's price, plus refits beyond the type's own capacity.
  for (const k of c.carts) {
    const t = content.shipTypes?.[k.type ?? e.startShip ?? ""];
    equipment += (k.paid ?? t?.price ?? e.cartPrice) + Math.max(0,(k.capacity-(t?.capacity ?? 10))/e.upgradeCapacity)*e.upgradePrice;
  }
  const bonds=c.carts.reduce((sum,k)=>sum+(k.job?.bond??0),0);
  return { stock, unknown, equipment, bonds, value: c.coins + stock + equipment + bonds };
}
