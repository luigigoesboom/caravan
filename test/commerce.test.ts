import test from "node:test";
import assert from "node:assert/strict";
import { act, buyPrice, getCompany, marketOffers, migrate, newWorld, sellPrice, sight, tick, type Action } from "../server/world.ts";
import { content } from "../server/content.ts";

const minute = 60000;
const quiet = () => .99;
function setup() {
  const w = newWorld(0,quiet);
  w.traders = [];
  const c = getCompany(w,"local",0);
  const run = (a:Action) => act(w,c,a,w.lastTick,1);
  const offers = () => marketOffers(w,c)[1];
  return { w, c, run, offers };
}

test("ledger uses observed markets only, includes slippage and updates on arrival", () => {
  const {w,c,run,offers} = setup();
  const deals = offers().deals;
  assert.ok(deals.length && deals.every(d=>d.to==="oskel"));
  const salt = deals.find(d=>d.good==="salt")!;
  assert.equal(salt.qty,10);
  const market = {...w.towns.oskel.market.salt};
  let total = 0;
  for (let i=0;i<salt.qty;i++) {
    total += sellPrice(market);
    market.stock++;
  }
  assert.equal(salt.gross,total);
  w.towns.oskel.market.salt.stock = 15;
  assert.deepEqual(offers().deals,deals);
  run({type:"buy",cartId:1,good:"salt",qty:salt.qty,expectedTotal:salt.cost!});
  assert.ok(offers().deals.find(d=>d.good==="salt")?.held);
  run({type:"send",cartId:1,roads:["varn-oskel"]});
  assert.equal(offers(),undefined);
  tick(w,3*minute,1,quiet);
  assert.ok(c.known.oskel.sell.salt > 8);
  assert.equal(c.history?.oskel.length,2);
});

test("buying and immediately reselling cannot mint coins, even near empty stock", () => {
  const {w} = setup();
  for (const town of Object.values(w.towns)) for (const m of Object.values(town.market)) {
    for (let i=21; i<=m.target*40; i++) {
      m.stock = i/10;
      const cost = buyPrice(m);
      m.stock--;
      assert.ok(sellPrice(m) <= cost);
    }
  }
});

test("old quotes gradually recover without reading hidden stock or changing history", () => {
  const {w,c,offers} = setup();
  const m = w.towns.oskel.market.salt;
  m.stock = 15;
  c.known.oskel = sight(w.towns.oskel,0);
  const seen = structuredClone(c.known.oskel);
  const salt = () => offers().deals.find(d=>d.good==="salt")!.gross;
  const high = salt();
  tick(w,40*minute,1,quiet);
  const forecast = salt();
  assert.ok(forecast<high);
  m.stock=195;
  assert.equal(salt(),forecast);
  assert.deepEqual(c.known.oskel,seen);
});

test("v3 migration updates market rules without restocking or resetting companies", () => {
  const {w,c,run} = setup();
  run({type:"rent",cartId:1});
  run({type:"buy",cartId:1,good:"salt",qty:4});
  const company = structuredClone(c);
  const market = w.towns.sallow.market.spice;
  const expected = {...market,stock:13.5};
  Object.assign(market,{stock:13.5,eq:13.2,rate:.6});
  w.version=3;
  const saved=migrate(w,minute);
  assert.equal(saved.version,5);
  assert.deepEqual(saved.towns.sallow.market.spice,expected);
  assert.deepEqual(saved.companies.local,company);
});

test("older saves without stock or cargo costs still work", () => {
  const {w,c,offers,run} = setup();
  delete c.known.oskel.stock;
  c.carts[0].cargo.salt = 3;
  migrate(w,0);
  const sale = offers().deals.find(d=>d.good==="salt")!;
  assert.equal(sale.qty,1);
  assert.equal(sale.cost,null);
  run({type:"sell",cartId:1,qty:3,good:"salt"});
  assert.ok(!c.log[0].text.includes("margin"));
});

test("rent, partial transfers, save, expiry and renewal preserve goods and cost", () => {
  const {w,c,run} = setup();
  const initial = c.coins;
  run({type:"rent",cartId:1});
  assert.equal(c.coins,initial-content.economy.warehouseRent);
  assert.throws(()=>run({type:"rent",cartId:1}),/active/);
  run({type:"buy",cartId:1,qty:8,good:"grain"});
  const cost = c.carts[0].costs!.grain;
  run({type:"store",cartId:1,good:"grain",qty:5});
  const wh = c.warehouses!.varn;
  assert.equal(wh.costs!.grain + c.carts[0].costs!.grain,cost);
  tick(w,wh.until,1,quiet);
  assert.throws(()=>run({type:"store",cartId:1,qty:1,good:"grain"}),/Renew/);
  const saved = migrate(JSON.parse(JSON.stringify(w)),wh.until);
  const company = saved.companies.local;
  act(saved,company,{type:"withdraw",cartId:1,good:"grain",qty:5},wh.until,1);
  assert.equal(company.carts[0].costs!.grain,cost);
  assert.equal(company.carts[0].cargo.grain,8);
  assert.equal(company.coins,c.coins);
  act(saved,company,{type:"rent",cartId:1},wh.until,1);
  assert.equal(company.warehouses!.varn.until,wh.until*2);
});

test("storage rejects sealed, invalid, excess and remote transfers", () => {
  const {w,c,run} = setup();
  run({type:"rent",cartId:1});
  run({type:"buy",cartId:1,qty:8,good:"salt"});
  assert.equal(c.carts[0].sealed,5);
  const store = (qty:number)=>run({type:"store",cartId:1,qty,good:"salt"});
  assert.throws(()=>store(4),/Contract cargo/);
  assert.throws(()=>store(-1),/Invalid/);
  const wh = c.warehouses!.varn;
  wh.cargo.wine = content.economy.warehouseCapacity;
  assert.throws(()=>store(1),/full/);
  assert.throws(()=>run({type:"withdraw",cartId:1,good:"wine",qty:3}),/space/);
  wh.cargo.wine = 0;
  store(3);
  run({type:"send",cartId:1,roads:["varn-oskel"]});
  assert.throws(()=>store(1));
  tick(w,3*minute,1,quiet);
  assert.throws(()=>run({type:"withdraw",cartId:1,qty:1,good:"salt"}),/No terminal space/);
  assert.equal(wh.cargo.salt,3);
});

test("history is bounded, local and seasonal grain prices recover after bulk sales", () => {
  const {w,c} = setup();
  const season = content.seasons.minutes*minute;
  tick(w,3*season-1,1,quiet);
  const fall = sight(w.towns.oskel,w.lastTick).buy.grain;
  tick(w,4*season-1,1,quiet);
  assert.ok(sight(w.towns.oskel,w.lastTick).buy.grain > fall);
  assert.equal(c.history!.varn.length,32);
  assert.equal(c.history!.oskel,undefined);
  assert.equal(c.known.oskel.at,0);
  const m = w.towns.varn.market.spice;
  m.stock += 80;
  const saturated = sellPrice(m);
  tick(w,5*season,1,quiet);
  assert.ok(sellPrice(m)>saturated);
});

test("buying rush creates a shortage and nearby competitors respond", () => {
  const {w,c} = setup();
  const trader = newWorld(0,quiet).traders[1];
  trader.restUntil=100*minute;
  w.traders.push(trader);
  tick(w,minute,1,()=>0);
  assert.equal(w.events[0].kind,"rush");
  assert.ok(w.towns.varn.market.grain.stock<25);
  assert.ok(c.log.some(e=>e.text.includes("rush")));
  assert.equal(trader.trip?.to,"varn");
  assert.equal(trader.good,"grain");
});

test("a quote that drifted slightly still trades at today's price; a real price change is refused", () => {
  const {w,c,run} = setup();
  const m = w.towns.varn.market.salt;
  m.eq = 5000;                      // dollar-sized prices, so 1% is many dollars
  c.coins = 1_000_000;
  run({type:"buy",cartId:1,good:"salt",qty:6});
  const quote = () => marketOffers(w,c)[1].goods.salt[0].sell;   // the "1" button
  // 1. The market drifts a little between the poll and the click: the sale goes ahead at today's price.
  const seen = quote();
  m.stock += 0.2;
  const today = quote();
  assert.ok(today.total < seen.total && today.total >= seen.total * 0.99, "the drift is small");
  let before = c.coins;
  run({type:"sell",cartId:1,good:"salt",qty:seen.qty,expectedTotal:seen.total});
  assert.equal(c.coins, before + today.total);
  // 2. A real move against the seller (over 1%) is refused and changes nothing.
  const quoted = quote();
  m.stock += 40;
  const saved = JSON.stringify(w);
  assert.throws(() => run({type:"sell",cartId:1,good:"salt",qty:quoted.qty,expectedTotal:quoted.total}), /Offer changed/);
  assert.equal(JSON.stringify(w), saved);
  // 3. A better price than quoted goes through, at the better price.
  const old = quote();
  m.stock -= 60;
  const better = quote();
  assert.ok(better.total > old.total);
  before = c.coins;
  run({type:"sell",cartId:1,good:"salt",qty:old.qty,expectedTotal:old.total});
  assert.equal(c.coins, before + better.total);
});

test("ships and the company can be renamed; names are cleaned and checked", () => {
  const {c,run} = setup();
  run({type:"rename",cartId:1,name:"  Sea   Witch  "} as Action);
  assert.equal(c.carts[0].name,"Sea Witch");
  run({type:"rename",name:"Northwind & Daughters"} as Action);
  assert.equal(c.name,"Northwind & Daughters");
  assert.throws(()=>run({type:"rename",cartId:1,name:"   "} as Action),/1 to 30/);
  assert.throws(()=>run({type:"rename",cartId:1,name:"x".repeat(31)} as Action),/1 to 30/);
  assert.throws(()=>run({type:"rename",cartId:9,name:"Ghost"} as Action),/No such ship/);
  // A ship at sea can still be renamed.
  run({type:"send",cartId:1,roads:["varn-oskel"]});
  run({type:"rename",cartId:1,name:"Sea Witch II"} as Action);
  assert.equal(c.carts[0].name,"Sea Witch II");
});

test("ship types limit cargo, burn fuel by distance and sail at their own speed", () => {
  const {w,c,run} = setup();
  c.coins = 5000;
  run({type:"buyCart",cartId:1,shipType:"tanker"} as Action);
  const tanker = c.carts[1];
  assert.equal(tanker.type,"tanker");
  assert.equal(tanker.capacity,20);
  assert.equal(c.coins,5000-300);
  assert.throws(()=>run({type:"buyCart",cartId:1,shipType:"yacht"} as Action),/No such ship type/);
  // A tanker only loads wine.
  assert.throws(()=>run({type:"buy",cartId:2,good:"salt",qty:1}),/can't carry salt/);
  assert.equal(marketOffers(w,c)[2].goods.salt[0].buy.qty,0);
  // Fuel: 40 km at 0.5 a km = 20, on top of any toll; the cart burns nothing.
  const before = c.coins;
  run({type:"send",cartId:2,roads:["varn-oskel"]});
  assert.equal(c.coins,before-20);
  assert.equal(c.accounts!.total.fuel,20);
  // Twice as fast as a cart on the same lane.
  const sailing = tanker.trip!.arriveAt - tanker.trip!.departAt;
  run({type:"send",cartId:1,roads:["varn-oskel"]});
  assert.equal(c.carts[0].trip!.arriveAt - c.carts[0].trip!.departAt, sailing*2);
  assert.equal(c.coins,before-20);
});

test("load and sail validates both actions before settlement", () => {
  const {w,c,run,offers} = setup();
  const deal = offers().deals.find(d=>d.good==="salt")!;
  const order:Action = {type:"loadSail",cartId:1,good:"salt",qty:deal.qty,
    expectedTotal:deal.cost!,roads:["varn-oskel"]};
  const before = JSON.stringify(w);
  assert.throws(()=>run({...order,roads:["invalid"]}));
  assert.throws(()=>run({...order,expectedTotal:1}));
  assert.equal(JSON.stringify(w),before);
  run(order);
  assert.equal(c.carts[0].cargo.salt,deal.qty);
  assert.equal(c.carts[0].trip?.to,"oskel");
  tick(w,3*minute,1,quiet);
  assert.equal(c.carts[0].distanceKm,40);
});

test("load and sail leaves the purchase untouched if fuel is unaffordable", () => {
  const {w,c,run} = setup();
  c.coins = 5000;
  run({type:"buyCart",cartId:1,shipType:"tanker"});
  const offer = marketOffers(w,c)[2].goods.wine[0].buy;
  assert.equal(offer.qty,1);
  c.coins = offer.total;
  const before = JSON.stringify(w);
  assert.throws(()=>run({type:"loadSail",cartId:2,good:"wine",qty:1,
    expectedTotal:offer.total,roads:["varn-oskel"]}),/fuel and tolls/);
  assert.equal(JSON.stringify(w),before);
});

test("livery accepts only six-digit colours", () => {
  const {c,run} = setup();
  const paint:Action = {type:"livery",cartId:1,hull:"#123456",flag:"#ABCDEF"};
  assert.throws(()=>run({...paint,flag:"red"}));
  assert.equal(c.carts[0].hull,undefined);
  run(paint);
  assert.equal(c.carts[0].hull,paint.hull);
  assert.equal(c.flag,paint.flag);
});
