// Turns content/ports.json (where the ports are, how big) and content/trade-2022.json
// (what each country exports and imports) into the ports in content/world.json:
// for every port and good a trade signal from -1 (a big importer) to +1 (a big exporter),
// plus the short "makes" and "needs" lists the game shows.
//
//   node scripts/build-ports.ts [ne_110m_admin_0_countries.geojson]
//
// The optional Natural Earth country file only supplies country names.
// Run scripts/build-map.ts afterwards: it finds the sea lanes between the ports.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const read = (f: string) => JSON.parse(readFileSync(join(ROOT, "content", f), "utf8"));
const P = read("ports.json"), trade = read("trade-2022.json"), world = read("world.json");
const GOODS = Object.keys(world.goods);

// How much of a country's trade a port handles, by tier; and how big its market is.
const TIER_WEIGHT: Record<string, number> = { hub: 8, large: 4, medium: 2, small: 1 };
export const TIER_SIZE: Record<string, number> = { hub: 3, large: 2, medium: 1.3, small: 0.8 };
const MAKES = 0.3, NEEDS = -0.3;            // signal needed to show a good as made or wanted

// Country names: Natural Earth if given, plus small places missing from its low-detail file.
const names: Record<string, string> = {
  HKG: "Hong Kong", SGP: "Singapore", MLT: "Malta", MUS: "Mauritius", BHR: "Bahrain",
  USA: "United States", GBR: "United Kingdom", KOR: "South Korea", TWN: "Taiwan", RUS: "Russia",
  ARE: "United Arab Emirates", CIV: "Côte d'Ivoire", DOM: "Dominican Republic", TTO: "Trinidad and Tobago",
};
const countryFile = process.argv[2];
if (countryFile)
  for (const f of JSON.parse(readFileSync(countryFile, "utf8")).features) {
    const p = f.properties, code = p.ISO_A3 !== "-99" ? p.ISO_A3 : p.ADM0_A3;
    names[code] ??= p.NAME;
  }

type Row = [string, string, string, number, number, string];
const ports: Row[] = P.ports;

// Exports and imports per country and good, millions of dollars.
const flows = (c: string, g: string): [number, number] => P.estimates[c]?.[g] ?? trade[g]?.[c] ?? [0, 0];

// The country's weight split over its ports in the list.
const countryWeight: Record<string, number> = {};
for (const [, , c, , , tier] of ports) countryWeight[c] = (countryWeight[c] ?? 0) + TIER_WEIGHT[tier];

// A good's yardstick: world exports / 60, i.e. what a "significant" hub would handle.
const scale: Record<string, number> = {};
for (const g of GOODS) scale[g] = Object.values(trade[g] as Record<string, [number, number]>).reduce((s, [x]) => s + x, 0) / 60;

const towns: Record<string, unknown> = {};
const noData: string[] = [];
for (const [id, name, c, lat, lon, tier] of ports) {
  // Judged per unit of port weight, so a small country with one small port can
  // still be a real exporter of its speciality.
  const share = 8 / countryWeight[c];
  const signal: Record<string, number> = {};
  for (const g of GOODS) {
    const [x, m] = flows(c, g);
    signal[g] = Math.round(Math.tanh(((x - m) * share) / scale[g]) * 100) / 100;
  }
  if (GOODS.every(g => !flows(c, g)[0] && !flows(c, g)[1])) noData.push(id);
  const by = GOODS.slice().sort((a, b) => signal[b] - signal[a]);
  let makes = by.filter(g => signal[g] >= MAKES).slice(0, 4);
  let needs = by.slice().reverse().filter(g => signal[g] <= NEEDS).slice(0, 4);
  // Every port trades something: fall back to its strongest leanings.
  if (!makes.length && signal[by[0]] > 0.05) makes = [by[0]];
  if (!needs.length && signal[by[by.length - 1]] < -0.05) needs = [by[by.length - 1]];
  towns[id] = { name, country: names[c] ?? c, iso: c, tier, lat, lon, makes, needs, trade: signal };
}

world.towns = towns;
if (!towns[world.economy.startTown]) world.economy.startTown = ports[0][0];
writeFileSync(join(ROOT, "content", "world.json"), JSON.stringify(world, null, 2) + "\n");

const tiers: Record<string, number> = {};
for (const r of ports) tiers[r[5]] = (tiers[r[5]] ?? 0) + 1;
console.log(`${ports.length} ports (${Object.entries(tiers).map(([t, n]) => `${n} ${t}`).join(", ")}) in ${Object.keys(countryWeight).length} countries`);
if (noData.length) console.log(`no trade data at all: ${noData.join(", ")}`);
for (const g of GOODS) {
  const top = Object.entries(towns as Record<string, { name: string; trade: Record<string, number> }>);
  const ex = top.filter(([, t]) => t.trade[g] >= MAKES).length, im = top.filter(([, t]) => t.trade[g] <= NEEDS).length;
  console.log(`  ${g.padEnd(11)} made in ${String(ex).padStart(3)} ports, wanted in ${String(im).padStart(3)}`);
}
