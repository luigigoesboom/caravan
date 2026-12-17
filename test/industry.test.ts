import test from "node:test";
import assert from "node:assert/strict";
import {content as C} from "../server/content.ts";
import {newWorld,getCompany,act,tick,migrate,type World} from "../server/world.ts";
import {audit,type IndustrialAction,blueprints} from "../server/industry.ts";
import {board} from "../server/campaign.ts";

const check=C.pack?test:test.skip;
const minute=60000,quiet=()=>.999;
function balanced(w:World){
  assert.deepEqual(audit(w).filter(r=>r.delta!==0),[]);
  for(const t of Object.values(w.towns))for(const m of Object.values(t.market))assert.ok(m.stock>=0);
}
function setup(){
  const w=newWorld(0,quiet),c=getCompany(w,"test",0),k=c.carts[0],d=w.industry!;
  w.traders=[];c.coins=25000000;
  const order=(op:string,fields:Partial<IndustrialAction>={})=>act(w,c,{type:"industry",port:"rotterdam",cartId:1,op,...fields},w.lastTick,1);
  const advance=(n:number)=>tick(w,w.lastTick+n*minute,1,quiet);
  return {w,c,k,d,order,advance};
}

check("a legacy save establishes exactly one opening inventory",()=>{
  const {w,k}=setup();
  delete w.industry;
  k.cargo.steel=4;
  const old=w.towns.rotterdam.market.steel.stock;
  migrate(w,0);const opening=audit(w);
  migrate(w,0);
  assert.deepEqual(audit(w),opening);
  assert.equal(w.towns.rotterdam.market.steel.stock,old);
  assert.equal(Object.keys(blueprints).length,Object.keys(C.goods).length);
  balanced(w);
});

check("autonomous markets, export shipments, firms and losses conserve every good",()=>{
  let seed=5;
  const rng=()=> (seed=seed*16807%2147483647)/2147483647;
  const w=newWorld(0,rng);
  getCompany(w,"test",0);
  tick(w,90*minute,1,rng);
  const rows=audit(w);
  assert.ok(rows.some(r=>r.extracted>0));
  assert.ok(rows.some(r=>r.made>0&&r.used>0));
  assert.ok(rows.some(r=>r.consumed>0));
  balanced(w);
  const copy=migrate(JSON.parse(JSON.stringify(w)),w.lastTick);
  tick(copy,120*minute,1,rng);balanced(copy);
});

check("physical charter cargo leaves its source and reappears only on arrival",()=>{
  const {w,c,k}=setup();c.guild={completed:2,sold:0};
  const j=board(w,c,k,0,1).find(r=>r.kind==="Charter")!;
  const m=w.towns[j.from].market[j.good],before=m.stock;
  act(w,c,{type:"take",cartId:k.id,id:j.id},0,1);
  assert.equal(m.stock,before-j.qty);balanced(w);
  tick(w,k.trip!.arriveAt,1,quiet);balanced(w);
});

check("private steel chain loads a real ship and unloads abroad across a restart",()=>{
  const {w,d,order,k,advance}=setup(),id="rotterdam_steel";
  order("stake",{id});assert.equal(d.sites[id].shares,25);
  assert.throws(()=>order("pause",{id}));
  order("buy",{id});order("policy",{id,mode:"truck",amount:1,keep:0,limit:8});
  order("vehicle",{mode:"truck"});
  const line={from:"site:"+id,to:"depot:rotterdam",mode:"truck",good:"steel",limit:5};
  order("line",line);
  assert.throws(()=>order("line",line));
  order("shuttle",{good:"steel",to:"gdansk",limit:1});
  advance(5);assert.equal(d.sites[id].batches,0);
  for(let i=0;i<12&&!k.trip;i++)advance(5);
  assert.ok(k.trip);
  const qty=k.cargo.steel;
  assert.ok(qty>0);balanced(w);
  const copy=migrate(structuredClone(w),w.lastTick);
  tick(copy,k.trip.arriveAt,1,quiet);
  assert.equal(copy.industry!.districts.gdansk.depot.steel,qty);
  balanced(copy);
});

check("vehicle limits, inputs, construction costs, reserves and exclusive ownership",()=>{
  const {w,c,d,order,advance}=setup(),id="rotterdam_steel";
  const before=w.towns.rotterdam.market.steel.stock;
  order("build",{good:"batteries"});
  assert.equal(w.towns.rotterdam.market.steel.stock,before-C.pack!.industry.construction.steel);
  assert.throws(()=>order("build",{good:"oil"}));
  assert.throws(()=>order("vehicle",{mode:"constructor"}));
  order("buy",{id});
  order("pause",{id});
  order("vehicle",{mode:"barge"});
  const line={from:"market:rotterdam",to:"site:"+id,mode:"barge",good:"ore",limit:10};
  assert.throws(()=>order("line",{...line,good:"coffee"}));
  assert.throws(()=>order("line",{...line,to:"depot:antwerp"}));
  assert.throws(()=>order("line",{...line,limit:-1}));
  order("line",line);
  order("floor",{amount:c.coins});
  advance(5);
  assert.equal(d.lines[0].cost,0);
  assert.equal(d.sites[id].batches,0);
  order("floor",{amount:1000});advance(5);
  assert.ok(d.lines[0].cost>0);
  assert.throws(()=>order("remove",{amount:d.lines[0].id}));
  order("toggle",{amount:d.lines[0].id});advance(30);
  assert.equal(d.sites[id].stock.ore,10);
  order("remove",{amount:d.lines[0].id});
  balanced(w);
});


check("selling a holding returns only its book fraction and keeps all on-site stock",()=>{
  const {w,c,d,order,advance}=setup(),id="rotterdam_limestone";
  order("buy",{id});order("policy",{id,mode:"truck",amount:0,limit:0,keep:10});
  advance(15);
  const old=d.sites[id].stock.limestone;
  assert.ok(old>0);
  assert.equal(d.sites[id].reserve,C.pack!.industry.mineralReserve-old);
  const before=c.coins,paid=d.sites[id].paid!;
  order("sellStake",{id});
  assert.equal(c.coins-before,Math.floor(paid*C.pack!.industry.distress.exitFraction));
  assert.equal(d.sites[id].stock.limestone,old);
  assert.equal(c.industrial!.invested,0);
  assert.throws(()=>order("sellStake",{id}));
  balanced(w);
});

check("rail services obey price caps and can cross connected districts",()=>{
  const {w,d,order,advance}=setup();
  order("vehicle",{mode:"rail"});
  const line={mode:"rail",limit:5,good:"steel",from:"market:rotterdam",to:"depot:antwerp"};
  assert.throws(()=>order("line",{...line,to:"depot:shanghai"}));
  order("line",{...line,amount:1});
  advance(5);assert.equal(d.lines[0].cost,0);
  order("remove",{amount:d.lines[0].id});
  order("line",line);advance(5);
  assert.ok(d.loads.some(l=>l.line===d.lines[0].id));
  order("toggle",{amount:d.lines[0].id});advance(45);
  assert.equal(d.districts.antwerp.depot.steel,5);
  balanced(w);
});

check("new raw materials start at zero and reach markets through transport",()=>{
  const {w,d,advance}=setup();
  const g="limestone";
  assert.equal(audit(w).find(row=>row.g===g)!.opening,0);
  advance(5);
  assert.equal(w.towns.rotterdam.market[g].stock,0);
  assert.ok(d.sites.rotterdam_limestone.stock[g]>0);
  advance(5);
  assert.ok(d.loads.some(l=>l.good===g&&l.to==="market:rotterdam"));
  advance(5);
  assert.ok(w.towns.rotterdam.market[g].stock>0);
  balanced(w);
});
