import test from "node:test";
import assert from "node:assert/strict";
import { act, ActionError, newWorld, getCompany, migrate, tick, type Action } from "../server/world.ts";
import { assets } from "../server/accounts.ts";
import { content } from "../server/content.ts";

const minute = 60000;
const quiet = () => .99;
const out = {good:"salt",qty:5,maxBuy:5,minSell:6};
const back = {good:"grain",qty:5,maxBuy:4,minSell:5};
const hire = {type:"hire",cartId:1,road:"varn-oskel",out,back} as const;

function setup() {
  const w = newWorld(0,quiet);
  w.traders = [];
  const c = getCompany(w,"test",0);
  const run = (a:Action)=>act(w,c,a,w.lastTick,1);
  return {w,c,k:c.carts[0],run};
}

test("driver buys both directions, pays once per leg, and continues through offline catch-up",()=>{
  const {w,c,k,run}=setup();
  const initial=assets(c).value;
  run(hire);
  assert.equal(k.cargo.salt,5);
  assert.equal(k.trip?.to,"oskel");
  assert.equal(c.accounts!.total.wages,3);
  assert.equal(assets(c).value,initial-3);
  const saved=migrate(JSON.parse(JSON.stringify(w)),6*minute);
  tick(saved,6*minute,1,quiet);
  const company=saved.companies.test;
  const a=company.accounts!;
  assert.equal(a.total.trips,2);
  assert.equal(a.total.bonuses,20);
  assert.ok(a.goods.salt>0 && a.goods.grain>0);
  assert.equal(a.routes["varn → oskel"],a.goods.salt);
  assert.equal(a.total.profit,a.carts[1].profit);
  assert.equal(a.total.profit,assets(company).value-initial);
  assert.equal(a.total.wages,company.carts[0].driver!.legs*3);
});

test("limit applies to the entire batch, pausing does not charge and releasing retains cargo",()=>{
  const {w,c,k,run}=setup();
  w.towns.varn.market.salt.stock=40; // first unit costs 4, tenth costs 5
  run({...hire,out:{...out,qty:10,maxBuy:4}});
  assert.ok(k.driver?.paused);
  assert.equal(c.coins,200);
  assert.equal(k.cargo.salt,0);
  w.towns.varn.market.salt.stock=90;
  run({type:"resume",cartId:1});
  assert.equal(k.cargo.salt,10);
  w.towns.oskel.market.salt.stock=100;
  const cash=c.coins;
  tick(w,30*minute,1,quiet);
  assert.ok(k.driver?.paused);
  assert.equal(k.cargo.salt,10);
  assert.equal(c.coins,cash);
  assert.throws(()=>run({type:"sell",cartId:1,good:"salt",qty:1}),ActionError);
  run({type:"release",cartId:1});
  assert.equal(k.cargo.salt,10);
  run({type:"sell",cartId:1,good:"salt",qty:10});
  assert.equal(k.cargo.salt,0);
});

test("invalid orders, insufficient funds, release during a trip and an empty return",()=>{
  const {w,c,k,run}=setup();
  assert.throws(()=>run({...hire,road:"merrow-brask"}),ActionError);
  for (const bad of [{qty:0},{qty:11},{qty:1.5},{good:"invalid"},{minSell:-1},{maxBuy:Infinity}])
    assert.throws(()=>run({...hire,back:{...back,...bad}}),ActionError);
  assert.equal(k.driver,undefined);
  c.coins=21;
  run({...hire,back:null});
  assert.equal(c.coins,21);
  assert.equal(k.cargo.salt,0);
  c.coins=200;
  run({type:"resume",cartId:1});
  tick(w,3*minute,1,quiet);
  assert.equal(k.trip?.to,"varn");
  assert.equal(k.cargo.grain,0);
  assert.equal(c.accounts!.total.wages,6);
  run({type:"release",cartId:1});
  tick(w,30*minute,1,quiet);
  assert.equal(k.town,"varn");
  assert.equal(k.driver,undefined);
  assert.equal(c.accounts!.total.wages,6);
});

test("book value reconciles with profit through equipment, transfers, tolls and theft",()=>{
  const {w,c,k,run}=setup();
  c.coins=1000;
  const start=assets(c).value;
  run({type:"upgrade",cartId:1});
  run({type:"buyCart",cartId:1});
  run({type:"rent",cartId:1});
  run({type:"buy",cartId:1,good:"wine",qty:5});
  run({type:"store",cartId:1,good:"wine",qty:2});
  assert.equal(assets(c).value,start-content.economy.warehouseRent);
  run({type:"send",cartId:1,roads:["varn-oskel","oskel-sallow"]});
  tick(w,9*minute,1,quiet);
  assert.equal(c.accounts!.total.tolls,4);
  run({type:"send",cartId:1,roads:["sallow-merrow","merrow-brask"]});
  tick(w,14*minute,1,quiet);
  tick(w,22*minute,1,()=>0);
  assert.equal(k.cargo.wine,1);
  assert.ok(c.accounts!.total.losses>0);
  run({type:"sell",cartId:1,good:"wine",qty:1});
  assert.equal(assets(c).value,start+c.accounts!.total.profit);
});

test("twenty drivers share one purse and one market without duplicate loads",()=>{
  const {w,c,run}=setup();
  c.coins=6000;
  for(let i=1;i<20;i++) run({type:"buyCart",cartId:1});
  const initial=assets(c).value;
  for(const k of c.carts) run({...hire,cartId:k.id});
  assert.ok(c.carts.some(k=>k.driver?.paused));
  assert.equal(w.towns.varn.market.salt.stock+c.carts.reduce((n,k)=>n+k.cargo.salt,0),50);
  tick(w,480*minute,1,quiet);
  assert.ok(c.coins>=0);
  assert.equal(assets(c).value,initial+c.accounts!.total.profit);
});
