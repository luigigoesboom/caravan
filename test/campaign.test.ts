// Run against the shipping map with no CARAVAN_CONTENT override.
import test from "node:test";
import assert from "node:assert/strict";
import {content} from "../server/content.ts";
import {assets} from "../server/accounts.ts";
import {act,getCompany,newWorld,migrate,tick,sight,marketOffers,fuelCost,type Action} from "../server/world.ts";
import {board,plans,tutorial,standing,upkeep,forecast,rivalSold} from "../server/campaign.ts";

const check=content.campaign?test:test.skip;
const minute=60000;
function setup(done=2) {
  let seed=1;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  const w=newWorld(0,rand);
  w.traders=[];
  const c=getCompany(w,"test",0),k=c.carts[0];
  c.guild={completed:done,sold:0};
  c.career!.rep=done*2;
  const run=(a:Action)=>act(w,c,a,w.lastTick,1);
  const dock=()=>tick(w,k.trip!.arriveAt,1,()=>.999);
  return {w,c,k,run,dock};
}

check("fresh freight offers at least two alternatives to the guided job",()=>{
  const {w,c,k}=setup(0);
  const profitable=marketOffers(w,c)[1].deals.filter(d=>{
    const road=["rotterdam-"+d.to,d.to+"-rotterdam"].find(r=>content.roads[r])!;
    return d.gross-(d.cost??0)-fuelCost(k,road)-(content.roads[road].toll??0)>6000;
  });
  assert.ok(new Set(profitable.map(d=>d.good)).size>=2);
});

check("intro pays a small bonus and old part-filled deliveries survive",()=>{
  const {w,c,k,run,dock}=setup(0);
  assert.ok(Object.keys(c.known).length>=10);
  assert.equal(board(w,c,k,0,1).length,0);
  const intro=tutorial(c)!;
  assert.equal(intro.bonus,6000);
  run({type:"buy",cartId:1,good:intro.good,qty:intro.qty});
  run({type:"send",cartId:1,roads:["rotterdam-gdansk"]});
  dock();
  run({type:"sell",cartId:1,good:intro.good,qty:intro.qty});
  assert.equal(c.accounts!.total.bonuses,6000);
  c.guild={completed:3,sold:2};
  delete c.career;
  getCompany(w,"test",w.lastTick);
  assert.equal(tutorial(c)?.good,"coffee");
  assert.equal(w.companies.test.career?.deliveries,3);
});

check("rotating jobs expire, cannot be replayed and charge the disclosed bond",()=>{
  const {w,c,k,run}=setup();
  const offer=board(w,c,k,0,1).find(o=>o.kind==="Express")!;
  const before=assets(c).value,cash=c.coins;
  run({type:"take",cartId:1,id:offer.id});
  assert.equal(assets(c).value,before);
  assert.equal(c.coins,cash-offer.bond);
  run({type:"drop",cartId:1});
  assert.equal(c.accounts!.total.profit,-offer.bond);
  assert.throws(()=>run({type:"take",cartId:1,id:offer.id}));
  const next=board(w,c,k,0,1)[0];
  rivalSold(w,next.to,next.good,0,1);
  assert.throws(()=>run({type:"take",cartId:1,id:next.id}));
  tick(w,31*minute,1,()=>.999);
  assert.throws(()=>run({type:"take",cartId:1,id:offer.id}));
});

check("charter requires no merchandise and pays exactly once",()=>{
  const {w,c,k,run,dock}=setup();
  const job=board(w,c,k,0,1).find(o=>o.kind==="Charter")!;
  const before=c.coins;
  run({type:"take",cartId:1,id:job.id});
  assert.equal(k.trip!.to,job.to);
  dock();
  assert.equal(k.job,undefined);
  assert.equal(c.coins,before+job.reward-job.fee);
  assert.equal(c.accounts!.total.bonuses,job.reward);
});

check("shared charters enforce capacity and keep personal cargo on arrival",()=>{
  const {w,c,k,run,dock}=setup();
  const j=board(w,c,k,0,1).find(o=>o.kind==="Charter")!;
  k.cargo.coffee=1;
  k.capacity=j.qty;
  const take={type:"take",cartId:1,id:j.id,shared:true,reward:j.sharedReward} as const;
  assert.throws(()=>run(take),/space/);
  assert.equal(c.career!.charters,undefined);
  k.capacity++;
  assert.throws(()=>run({...take,shared:false}));
  run(take);
  dock();
  assert.equal(k.cargo.coffee,1);
  assert.equal(c.accounts!.total.bonuses,j.sharedReward);
  assert.ok(j.reward>j.sharedReward!);
  assert.equal(board(w,c,k,w.lastTick,1).find(o=>o.kind==="Charter")!.charterRate,50);
});

check("exhausted charters cover passage until an on-time freight delivery",()=>{
  const {w,c,k,run,dock}=setup();
  c.coins=1e6;
  c.career!.charters=3;
  const offers=board(w,c,k,0,1);
  const hire=offers.find(o=>o.kind==="Charter")!;
  assert.equal(hire.reward,hire.fee);
  const j=offers.find(o=>o.kind==="Freight")!;
  run({type:"take",cartId:1,id:j.id});
  run({type:"buy",cartId:1,good:j.good,qty:j.qty});
  run({type:"send",cartId:1,roads:[j.road]});
  dock();
  run({type:"sell",cartId:1,good:j.good,qty:j.qty});
  assert.equal(c.career!.charters,0);
});

check("delivery credits only the correct sale and pays 40% after the deadline",()=>{
  const {w,c,k,run,dock}=setup();
  const job=board(w,c,k,0,1).find(o=>o.kind==="Freight")!;
  c.coins=1e6;
  run({type:"take",cartId:1,id:job.id});
  run({type:"buy",cartId:1,good:job.good,qty:job.qty});
  assert.equal(k.job!.loaded,job.qty);
  run({type:"send",cartId:1,roads:[job.road]});
  dock();
  tick(w,k.job!.due!+1,1,()=>.999);
  run({type:"sell",cartId:1,good:job.good,qty:job.qty});
  assert.equal(c.accounts!.total.bonuses,Math.round(job.reward*.4));
  assert.equal(c.career!.rep,4+2*c.career!.awards.length);
});

check("trials return control and automated triangles survive reload and offline arrivals",()=>{
  const {w,c,k,run,dock}=setup();
  const list=plans(w,c,k,1);
  const order={type:"circuit",cartId:1,stops:list[0].stops,repeat:true,target:1,reserve:10000} as const;
  assert.throws(()=>run(order));
  assert.throws(()=>run({...order,repeat:false,stops:["rotterdam","rotterdam"]}));
  run({...order,repeat:false});
  dock();dock();
  assert.equal(k.loop,undefined);
  assert.equal(c.career!.laps,1);
  c.career!.rep=40;
  for (const id of Object.keys(c.known)) c.career!.visits[id]=1;
  assert.equal(standing(c).triangle,true);
  run({...order,stops:list.find(d=>d.stops.length===3)!.stops});
  const saved=migrate(JSON.parse(JSON.stringify(w)),w.lastTick);
  tick(saved,w.lastTick+120*minute,1,()=>.999);
  const after=saved.companies.test;
  assert.ok(after.carts[0].loop!.legs>=3);
  assert.ok(after.coins>=10000);
  assert.equal(assets(after).value,450000+after.accounts!.total.profit);
});

check("standby charges nothing and can recover without a player click",()=>{
  const {w,c,k,run,dock}=setup();
  c.career!.rep=40;c.career!.laps=1;
  for(const id of Object.keys(c.known)) c.career!.visits[id]=1;
  run({type:"circuit",cartId:1,stops:plans(w,c,k,1)[0].stops,repeat:true,reserve:10000,target:0});
  k.loop!.target=1e9;
  dock();
  const cash=c.coins;
  tick(w,w.lastTick+6*minute,1,()=>.999);
  assert.equal(c.coins,cash);
  assert.ok(k.loop!.wait);
  k.loop!.target=0;
  tick(w,w.lastTick+6*minute,1,()=>.999);
  assert.ok(k.trip);
});


check("terminal orders obey cash limits and book actual cost at sale",()=>{
  const {w,c,k,run}=setup();
  const id=k.town!,good="steel";
  run({type:"rent",cartId:1});
  const rule={good,buy:50000,sell:60000,reserve:c.coins,limit:3,renew:false};
  const action={type:"orders",cartId:1,rule} as const;
  assert.throws(()=>run(action));
  c.career!.rep=10;
  run(action);
  const wh=c.warehouses![id];
  upkeep(w,c,1,1);
  assert.equal(wh.cargo[good],0);
  run({...action,rule:{...rule,reserve:10000}});
  upkeep(w,c,2,1);
  assert.equal(wh.cargo[good],3);
  assert.ok(wh.costs![good]>0);
  run({...action,rule:{...rule,buy:0,sell:1}});
  upkeep(w,c,3,1);
  assert.equal(wh.cargo[good],0);
  assert.equal(assets(c).value,450000+c.accounts!.total.profit);
  const cash=c.coins;
  upkeep(w,c,wh.until+1,1);
  assert.equal(cash,c.coins);
});

check("insurance reimburses only lost cost and service resets wear",()=>{
  const {w,c,k,run}=setup();
  run({type:"cover",cartId:1});
  run({type:"buy",cartId:1,good:"steel",qty:4});
  const basis=k.costs!.steel;
  run({type:"send",cartId:1,roads:["rotterdam-gdansk"]});
  w.events.push({id:9000,kind:"pirates",town:"gdansk",road:k.trip!.road,
    goods:[],makeMul:1,needMul:1,danger:1,until:100*minute,text:"test"});
  tick(w,k.trip!.arriveAt,1,()=>.999);
  const loss=Math.round(basis/2);
  assert.equal(c.accounts!.total.losses,loss-Math.floor(loss*.8));
  assert.ok(k.wear!>0);
  run({type:"repair",cartId:1});
  assert.equal(k.wear,0);
  assert.equal(assets(c).value,450000+c.accounts!.total.profit);
});

check("forecast warns before a real market shock and does not apply twice",()=>{
  const {w}=setup();
  forecast(w,0,1,()=>.3);
  const f=w.forecast!,market=w.towns[f.town].market[f.good];
  const initial=market.stock;
  forecast(w,f.start-1,1,()=>.3);
  assert.equal(market.stock,initial);
  forecast(w,f.start,1,()=>.3);
  forecast(w,f.start+1,1,()=>.3);
  assert.equal(market.stock,initial*.55);
  assert.equal(w.events.length,1);
});


function block(w:ReturnType<typeof newWorld>,until:number) {
  w.events.push({id:9001,kind:"suez_blocked",route:"the Suez route",town:"portsaid",
    road:null,goods:[],makeMul:1,needMul:1,danger:0,until,text:"Closed"});
}

check("a grounding holds a ship already sailing, then releases it without double charging time",()=>{
  const {w,k,run}=setup();
  run({type:"send",cartId:1,roads:["shanghai-rotterdam"]});
  const normal=k.trip!.arriveAt;
  tick(w,5*minute,1,()=>.999);
  block(w,60*minute);
  tick(w,40*minute,1,()=>.999);
  const hold=k.trip!.hold!;
  assert.ok(hold.at>5*minute && hold.at<40*minute);
  assert.equal(k.trip!.arriveAt,normal+hold.until-hold.at);
  const eta=k.trip!.arriveAt;
  tick(w,normal,1,()=>.999);
  assert.equal(k.trip!.arriveAt,eta);
  tick(w,eta,1,()=>.999);
  assert.equal(k.town,"shanghai");
});

check("ships past Suez or terminating at Port Said are not delayed",()=>{
  const {w,k,run}=setup();
  run({type:"send",cartId:1,roads:["shanghai-rotterdam"]});
  tick(w,45*minute,1,()=>.999);
  block(w,90*minute);
  tick(w,46*minute,1,()=>.999);
  assert.equal(k.trip!.hold,undefined);
  const second=setup();
  block(second.w,90*minute);
  second.run({type:"send",cartId:1,roads:["rotterdam-portsaid"]});
  assert.equal(second.k.trip!.hold,undefined);
});

check("the planner detours only when waiting would be slower",()=>{
  const {w,c,k,run}=setup();
  c.known.shanghai=sight(w.towns.shanghai,0);
  const leg=()=>plans(w,c,k,1,["shanghai"])[0].legs[0];
  block(w,20*minute);
  assert.equal(leg().road,"shanghai-rotterdam");
  w.events[0].until=80*minute;
  assert.equal(leg().road,"shanghai-rotterdam-2");
  w.events[0].until=40*minute;
  const quote=leg();
  run({type:"send",cartId:1,roads:[quote.road]});
  assert.ok(k.trip!.hold);
  assert.ok(Math.abs(k.trip!.arriveAt/minute-quote.minutes)<1e-6);
});

check("repeat can be enabled mid-trial when qualified and stopped at home",()=>{
  const {w,c,k,run,dock}=setup();
  const stops=plans(w,c,k,1)[0].stops;
  run({type:"circuit",cartId:1,stops,repeat:false,reserve:1000,target:0});
  const enable={type:"repeat",cartId:1,enabled:true} as const;
  assert.throws(()=>run(enable));
  c.career!.rep=20;c.career!.laps=1;
  for (const id of Object.keys(c.known)) c.career!.visits[id]=1;
  run(enable);
  assert.equal(k.loop!.repeat,true);
  dock();
  run({...enable,enabled:false});
  dock();
  assert.equal(k.loop,undefined);
  assert.equal(k.town,stops[0]);
});

