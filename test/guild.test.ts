import test from "node:test";
import assert from "node:assert/strict";
import { act, newWorld, getCompany, migrate, tick, sellPrice, marketOffers, type Action } from "../server/world.ts";
import { content } from "../server/content.ts";

function setup() {
  const world = newWorld(0, () => .8);
  world.traders = [];
  const company = getCompany(world, "local", 0);
  const action = (a: Action) => act(world, company, a, world.lastTick, 1);
  function travel(roads: string[]) {
    action({ type: "send", cartId: 1, roads });
    while (company.carts[0].trip)
      tick(world, company.carts[0].trip.arriveAt, 1, () => .99);
  }
  return { world, company, action, travel };
}

test("bulk quotes respect stock, coins and capacity without touching the world", () => {
  const { world, company, action } = setup();
  const market = world.towns.varn.market.salt;
  const max = () => marketOffers(world,company)[1].goods.salt[2].buy;
  const snapshot = JSON.stringify(world);
  const offer = max();
  assert.equal(offer.qty, 10);
  assert.equal(JSON.stringify(world),snapshot);
  const initial = company.coins;
  company.coins = 0;
  assert.equal(max().qty, 0);
  company.coins = initial;
  market.stock = 4;
  assert.equal(max().qty, 2);
  const limited = JSON.stringify(world);
  assert.throws(() => action({ type: "buy", cartId: 1, good: "salt", qty: 10, expectedTotal: offer.total }), /Offer changed/);
  assert.equal(JSON.stringify(world),limited);
});

test("a delivery accounts for actual batch cost, partial sales and guild bonus", () => {
  const { world, company, action, travel } = setup();
  const before = company.coins;
  const buy = marketOffers(world,company)[1].job!;
  action({ type: "buy", cartId: 1, good: "salt", qty: buy.qty, expectedTotal: buy.total });
  assert.equal(company.coins, before - buy.total);
  travel(["varn-oskel"]);
  let revenue = 0;
  for (const index of [0,2]) {
    const sale = marketOffers(world,company)[1].goods.salt[index].sell;
    action({ type: "sell", cartId: 1, good: "salt", qty: sale.qty, expectedTotal: sale.total });
    revenue += sale.total;
  }
  assert.equal(company.coins, before - buy.total + revenue + 20);
  assert.equal(company.carts[0].costs?.salt,0);
  assert.equal(company.log.filter(e => e.text.includes(" Margin ")).length,2);
});

test("a guild seal survives a save and cannot be replaced by local purchases", () => {
  const { world, company, action, travel } = setup();
  action({ type: "buy", cartId: 1, good: "salt", qty: 5 });
  action({ type: "sell", cartId: 1, good: "salt", qty: 2 });
  travel(["varn-oskel"]);
  action({ type: "buy", cartId: 1, good: "salt", qty: 2 });
  action({ type: "sell", cartId: 1, good: "salt", qty: 1 });
  assert.equal(company.guild?.sold, 1);
  const saved = migrate(JSON.parse(JSON.stringify(world)), world.lastTick);
  act(saved, saved.companies.local, { type: "sell", cartId: 1, good: "salt", qty: 4 }, saved.lastTick, 1);
  assert.deepEqual(saved.companies.local.guild, { completed: 0, sold: 3 });
});

test("the bonus is paid once, on the last required unit", () => {
  const { world, company, action, travel } = setup();
  action({ type: "buy", cartId: 1, good: "salt", qty: 6 });
  travel(["varn-oskel"]);
  for (let unit = 1; unit <= 6; unit++) {
    const before = company.coins;
    const price = sellPrice(world.towns.oskel.market.salt);
    action({ type: "sell", cartId: 1, good: "salt", qty: 1 });
    assert.equal(company.coins - before, price + (unit === 5 ? 20 : 0));
  }
});

test("all eight orders are playable in sequence with one upgraded cart", () => {
  const { company, action, travel } = setup();
  const routes = [
    ["varn-oskel"], ["oskel-hollin"], ["oskel-hollin","oskel-sallow"],
    ["sallow-merrow","merrow-brask"], ["merrow-brask"], ["merrow-brask","durn-brask"],
    ["durn-brask"], ["oskel-brask-2","varn-oskel"]
  ];
  for (const [i, order] of content.orders.entries()) {
    const { good, qty, from, to } = order;
    assert.equal(company.carts[0].town, from);
    if (qty > company.carts[0].capacity) action({ type: "upgrade", cartId: 1 });
    action({ type: "buy", cartId: 1, good, qty });
    travel(routes[i]);
    assert.equal(company.carts[0].town, to);
    action({ type: "sell", cartId: 1, good, qty });
    assert.deepEqual(company.guild, { completed: i+1, sold: 0 });
    assert.equal(company.carts[0].sealed, undefined);
  }
});

test("buying the contract's good away from its source says it won't count", () => {
  const { company, action } = setup();
  company.guild = { completed: 1, sold: 0 };       // order 2: grain from Oskel; we are in Varn
  const order = content.orders[1];
  company.coins = 10_000;
  action({ type: "buy", cartId: 1, good: order.good, qty: 1 });
  assert.match(company.log[0].text, new RegExp(`only ${order.good} bought in ${content.towns[order.from].name}`));
  assert.equal(company.carts[0].sealed ?? 0, 0);
});
