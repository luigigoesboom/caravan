import test from "node:test";
import assert from "node:assert/strict";
import {content as C} from "../server/content.ts";
import {act,getCompany,migrate,newWorld,tick,canCarry,load,sight,marketOffers,type Action} from "../server/world.ts";
import {auction,production,update,usable} from "../server/expansion.ts";
import {assets} from "../server/accounts.ts";
import {plans} from "../server/campaign.ts";

const check=C.pack?test:test.skip;
const minute=60000;
const pack=C.pack!;
const quiet=()=>.999;
function game() {
  const w=newWorld(0,quiet);
  w.traders=[];
  const c=getCompany(w,"test",0),k=c.carts[0];
  const run=(a:Action)=>act(w,c,a,w.lastTick,1);
  const dock=()=>tick(w,k.trip!.arriveAt,1,quiet);
  const expand=(op:Extract<Action,{type:"expand"}>["op"],id:string)=>run({type:"expand",cartId:1,op,id});
  return {w,c,k,run,dock,expand,x:c.progress!};
}

check("catalogue coverage and transport availability",()=>{
  assert.ok(Object.keys(C.goods).length>=50);
  assert.ok(Object.keys(C.shipTypes!).length>=25);
  assert.ok(Object.keys(pack.ports).length>=30);
  assert.ok(Object.keys(pack.recipes).length>=15);
  assert.ok(Object.keys(pack.technologies).length>=40);
  assert.ok(Object.keys(pack.encounters).length>=50);
  assert.ok(Object.values(pack.campaigns).flatMap(r=>r.missions).length>=100);
  assert.ok(Object.keys(pack.projects).length>=8);
  assert.equal(Object.keys(C.towns).length,160);
  for(const g of Object.keys(C.goods))
    assert.ok(Object.values(C.shipTypes!).some(t=>t.cargo?.includes(g)),g);
});

check("legacy holds and markets gain missing goods, never reset existing values",()=>{
  const {w,c,k}=game();
  delete c.progress;
  delete k.cargo.rice;
  delete w.towns.rotterdam.market.rice;
  k.cargo.steel=4;
  w.towns.rotterdam.market.steel.stock=123;
  const copy=migrate(structuredClone(w),1);
  const after=getCompany(copy,"test",1);
  assert.equal(after.coins,c.coins);
  assert.equal(load(after.carts[0]),4);
  assert.equal(after.carts[0].cargo.rice,0);
  assert.equal(copy.towns.rotterdam.market.steel.stock,123);
  assert.ok(copy.towns.rotterdam.market.rice.stock>0);
  assert.ok(after.progress);
});

check("research gates, persistence, certificates and price accounting",()=>{
  const {c,w,k,run,expand,x}=game();
  assert.throws(()=>expand("research","hazmat"));
  assert.throws(()=>expand("research","fuel2"));
  assert.throws(()=>run({type:"buyCart",cartId:1,shipType:"chemical"}));
  c.coins=6000000;update(c,0);
  const before=assets(c).value;
  run({type:"buyCart",cartId:1,shipType:"chemical"});
  assert.ok(!canCarry(c.carts[1],"chemicals"));
  expand("research","hazmat");
  assert.throws(()=>expand("research","yard1"));
  const save=migrate(structuredClone(w),1);
  tick(save,x.lab!.until,1,quiet);
  const after=save.companies.test;
  assert.ok(canCarry(after.carts[1],"chemicals"));
  assert.equal(assets(after).value-before,after.accounts!.total.profit);
  assert.equal(k.cargo.chemicals,0);
});

check("used ship is bought only once, starts worn and cannot inflate company value",()=>{
  const {w,c,run}=game();
  c.coins=1e6;
  const offer=auction(w,c,0,1)!;
  const purchase={type:"buyCart",cartId:1,shipType:offer.type,auction:offer.id} as const;
  const before=assets(c).value;
  run(purchase);
  assert.equal(assets(c).value,before);
  assert.equal(c.carts[1].wear,offer.wear);
  assert.throws(()=>run(purchase));
});

check("industrial output consumes inputs and pays only for actual production",()=>{
  const {c,w,expand}=game();
  const r=pack.recipes.chemicals,m=w.towns.rotterdam.market;
  c.coins=30e6;update(c,0);
  expand("licence","chemicals");
  assert.throws(()=>expand("licence","chemicals"));
  production(w,0,1);
  const cash=c.coins;
  m.oil.stock=2;
  production(w,r.minutes*minute,1);
  assert.equal(c.coins,cash);
  m.oil.stock=50;
  const stock=m.chemicals.stock;
  production(w,2*r.minutes*minute,1);
  assert.equal(m.chemicals.stock,stock+r.units);
  assert.equal(m.oil.stock,50-r.inputs.oil);
  assert.equal(c.coins,cash+r.dividend);
});

check("freshness depends on ship, duration and research",()=>{
  const {k}=game();
  k.type="reefer";
  assert.equal(usable(k,"fish",30,10),10);
  assert.ok(usable(k,"fish",100,10)<10);
  assert.equal(usable(k,"fish",100,10,80),10);
  assert.equal(usable(k,"steel",1000,10),10);
});

check("campaign rewards only imported cargo and cannot replay a completed stage",()=>{
  const {c,w,k,run,dock,x}=game();
  c.coins=1e6;
  k.town="buenosaires";
  c.known.buenosaires=sight(w.towns.buenosaires,0);
  const sail=()=>run({type:"send",cartId:1,roads:[C.roads["santos-buenosaires"]?"santos-buenosaires":"buenosaires-santos"]});
  sail();dock();
  assert.equal(x.missions.coffee.done.length,1);
  run({type:"buy",cartId:1,qty:4,good:"coffee"});
  sail();dock();
  run({type:"sell",cartId:1,qty:4,good:"coffee"});
  assert.equal(x.missions.coffee.done.length,2);
  run({type:"buy",cartId:1,qty:4,good:"coffee"});
  run({type:"sell",cartId:1,qty:4,good:"coffee"});
  assert.equal(x.missions.coffee.done.length,2);
});


check("port call decisions expire safely and cannot be replayed",()=>{
  const {c,x,expand}=game();
  const cash=c.coins;
  x.event={id:"call1",until:minute,port:"rotterdam"};
  update(c,minute);
  assert.throws(()=>expand("event","call1"));
  assert.equal(c.coins,cash);
  x.event={id:"call1",until:minute,port:"rotterdam"};
  expand("event","call1");
  assert.equal(c.coins,cash-pack.encounters.call1.cost);
  assert.equal(c.career!.rep,1);
  assert.throws(()=>expand("event","call1"));
});

check("funding and delivered inputs are both required, benefits apply once",()=>{
  const {c,x,k,expand}=game();
  assert.throws(()=>expand("fund","delta"));
  c.coins=40e6;update(c,0);
  expand("fundAll","delta");
  assert.ok(!x.projects.delta.complete);
  assert.throws(()=>expand("deliver","delta"));
  for (const [g,n] of Object.entries(pack.projects.delta.items)) {
    k.cargo[g]=n;
    (k.origins??={})[g]="hamburg";
  }
  expand("deliver","delta");
  assert.equal(load(k),0);
  assert.ok(x.projects.delta.complete);
  assert.equal(x.benefits.yard,4);
  assert.throws(()=>expand("deliver","delta"));
  assert.equal(x.peak,40250000);
});

check("assigned circuits deliver materials before selling and respect a cash floor",()=>{
  const {c,x,w,k,run,expand,dock}=game();
  c.coins=40e6;update(c,0);c.career!.rep=40;
  expand("fund","delta");
  const plan=plans(w,c,k,1).find(p=>p.stops.length===2 && p.profit>0)!;
  run({type:"circuit",cartId:1,stops:plan.stops,repeat:false,reserve:100000,target:0});
  expand("supply","delta");
  dock();
  assert.ok(k.cargo.steel>0);
  dock();
  assert.ok(x.projects.delta.delivered.steel>0);
  assert.ok(c.coins>=100000);
  assert.equal(k.project,undefined);
  assert.equal(load(k),0);
});

check("reports cost cash, stay snapshots and never count as visits",()=>{
  const {c,w,x,run}=game(),before=c.coins;
  const report={type:"report",cartId:1,port:"montevideo"} as const;
  assert.throws(()=>run({...report,port:"__proto__"}));
  assert.throws(()=>run({...report,port:"rotterdam"}));
  run(report);
  assert.equal(c.coins,before-pack.rules.trade.reportCost);
  assert.equal(c.career!.visits.montevideo,undefined);
  assert.equal(x.imports?.montevideo,undefined);
  const old=c.known.montevideo.stock!.coffee;
  w.towns.montevideo.market.coffee.stock+=10;
  assert.equal(c.known.montevideo.stock!.coffee,old);
});

check("only imported sales build standing and the next sale earns the premium",()=>{
  const {k,c,x,run,w}=game();
  const sell={type:"sell",cartId:1,good:"coffee",qty:1} as const;
  k.cargo.coffee=12;
  k.origins={coffee:k.town!};
  run(sell);
  assert.equal(x.imports?.rotterdam,undefined);
  k.origins.coffee="santos";
  run({...sell,qty:10});
  assert.equal(x.imports?.rotterdam,10);
  const before=c.coins;
  const value=sight(w.towns.rotterdam,0).sell.coffee;
  run(sell);
  assert.equal(c.coins-before,value+Math.round(value/100));
});

check("regional offices require local deliveries and charge once",()=>{
  const {c,x,run}=game(),t=pack.rules.trade;
  c.coins=t.officeCost*2;
  const office={type:"office",cartId:1,port:"rotterdam"} as const;
  assert.throws(()=>run(office));
  x.imports={rotterdam:t.levels[t.officeLevel].units};
  run(office);
  assert.equal(x.offices?.length,1);
  assert.ok(c.known.hamburg);
  assert.throws(()=>run(office));
  assert.throws(()=>run({type:"report",cartId:1,port:"hamburg"}));
  assert.equal(c.coins,t.officeCost);
});


check("a campaign can quote the remaining quantity even on an unfavourable market",()=>{
  const {w,x,c}=game();
  const task=pack.campaigns.coffee.missions[1];
  x.missions.coffee={done:[pack.campaigns.coffee.missions[0].id],units:1};
  const source=w.towns.rotterdam.market.coffee;
  source.stock=10;
  c.coins=1000000;
  w.towns[task.port].market.coffee.stock=500;
  c.known[task.port]=sight(w.towns[task.port],0);
  const deal=marketOffers(w,c)[1].deals.find(d=>d.to===task.port&&d.good==="coffee");
  assert.equal(deal?.qty,task.qty-1);
  assert.ok(deal!.gross<deal!.cost!);
});
