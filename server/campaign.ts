import {flow} from "./industry.ts";
import {supply,usable} from "./expansion.ts";
import {content as C, roadEnds} from "./content.ts";
import {assets,record} from "./accounts.ts";
import * as W from "./world.ts";
import type {World,Company,Cart} from "./world.ts";

export interface Job {
  sharedReward?:number; charterRate?:number;
  id:string; kind:string; from:string; to:string; good:string; qty:number;
  road:string; fee:number; purchase:number; proceeds:number; reward:number; bond:number; duration:number; expires:number;
  due?:number; loaded:number; delivered:number; rival?:string;
}
export interface Circuit {
  stops:string[]; index:number; repeat:boolean; reserve:number; target:number;
  legs:number; started:number; baseline:number; initial:number; wait?:string; retry?:number;
}
export interface Rule {
  good:string; buy:number; sell:number; limit:number; reserve:number; renew:boolean;
}
export interface Career {
  charters?:number;
  regionalSales?:Record<string,number>;
  rep:number; visits:Record<string,number>; regions:Record<string,number>;
  deliveries:number; laps:number; volume:number; claimed:string[];
  awards:string[]; leadSince?:number; legacy?:boolean;
}
export type Command =
  | {type:"report"|"office";cartId:number;port:string}
  | {type:"repeat";cartId:number;enabled:boolean}
  | {type:"take"; cartId:number; id:string; reward?:number; shared?:boolean}
  | {type:"drop"|"cover"|"repair"|"engine"|"endLoop"|"retryLoop"; cartId:number}
  | {type:"circuit"; cartId:number; stops:string[]; repeat:boolean; reserve:number; target:number}
  | {type:"orders"; cartId:number; rule:Rule|null};

const minute=60000;
const tiers=[[0,"Harbour operator"],[4,"Regional line"],[10,"Route planner"],
  [20,"International carrier"],[40,"Fleet director"],[80,"Maritime group"]] as const;
export function region(id:string) {
  const {lon,lat}=C.towns[id];
  if (lon < -32) return lat>=15?"North Atlantic west":"South America";
  if (lon < 40) return lat>=36?"European waters":"African coast";
  if (lon < 100) return "Indian Ocean";
  return lat < -10?"Oceania":"West Pacific";
}
export function hasFeed(c:Company,id:string){
  const t=C.pack?.rules.trade,x=c.progress;
  return !!(t && x && ((x.imports?.[id]??0)>=t.levels[t.liveLevel].units || x.offices?.includes(region(id))));
}
function neighbours(id:string) {
  return [...new Set(W.roadsFrom(id).slice().sort((a,b)=>C.roads[a].minutes-C.roads[b].minutes)
    .map(r=>roadEnds(r).find(t=>t!==id)!))];
}
function lane(w:World,k:Cart,from:string,to:string,speed:number) {
  const time=(id:string)=>W.roadMinutes(w,id,w.lastTick,speed,from,W.shipType(k)?.speed??1);
  return [from+"-"+to,to+"-"+from,from+"-"+to+"-2",to+"-"+from+"-2"]
    .filter(id=>C.roads[id]).sort((a,b)=>time(a)-time(b))[0];
}
export function init(w:World,c:Company,now:number) {
  if (!C.campaign || c.career) return;
  const done=c.guild?.completed??0, start=c.carts[0].town??c.carts[0].trip!.from;
  c.career={rep:done*2,visits:{[start]:1},regions:{[region(start)]:1},
    deliveries:done,laps:0,volume:0,claimed:[],awards:[],
    legacy:done>=2 && !!(c.guild?.sold || c.carts.some(k=>k.sealed))};
  for (const id of neighbours(start).slice(0,10)) c.known[id]??=W.sight(w.towns[id],now);
}
export function tutorial(c:Company) {
  const n=c.guild?.completed??0;
  return !C.campaign || n<2 || c.career?.legacy ? C.orders[n] : undefined;
}
function visit(c:Company,k:Cart) {
  if (!c.career) return;
  const p=c.career,id=k.town!,area=region(id);
  if (!p.visits[id]) p.rep++;
  p.visits[id]=(p.visits[id]??0)+1;
  p.regions[area]=(p.regions[area]??0)+1;
}
export function standing(c:Company) {
  const tier=tiers.filter(([min])=>min<=c.career!.rep).length-1;
  const p=c.career!;
  const surveyed=Object.keys(p.visits).length;
  return {tier,title:tiers[tier][1],next:tiers[tier+1],slots:tier>=3?4:2,
    surveyed,auto:p.rep>=20 && p.laps>=1 && surveyed>=8,triangle:p.rep>=40 && p.laps>=1 && surveyed>=8};
}

export function board(w:World,c:Company,k:Cart,now:number,speed:number):Job[] {
  if (!c.career || !k.town || tutorial(c) || k.job || k.loop || k.driver) return [];
  const from=k.town,period=30*minute/speed,turn=Math.floor((now-w.epoch)/period);
  const ports=neighbours(from).slice(0,18);
  const kinds=["Freight","Express","Charter","Procurement","Supply",c.career.rep>=20?"Exclusive":"Freight"];
  const shock=w.events.find(e=>e.kind==="rush" && e.town!==from && W.canCarry(k,e.goods[0]));
  const goods=W.GOODS.filter(g=>W.canCarry(k,g));
  if (!goods.length) return [];
  const jobs:Job[]=[];
  for (let i=0;i<kinds.length;i++) {
    const urgent=i===5 && shock;
    const to=urgent?urgent.town:ports[(turn*5+i*7)%ports.length];
    const road=lane(w,k,from,to,speed);
    if (!road) continue;
    const kind=urgent?"Relief":kinds[i];
    const candidates=goods.filter(g=>C.towns[to].needs.includes(g));
    const pool=candidates.length?candidates:goods;
    const good=urgent?urgent.goods[0]:pool[(turn+i)%pool.length];
    const id=[turn,from,i,to,good,kind].join(":");
    if (c.career.claimed.includes(turn+":bid:"+to+":"+good) || c.career.claimed.includes(id) || c.carts.some(ship=>ship.job?.id===id)) continue;
    const mins=C.roads[road].minutes;
    const qty=kind==="Supply"?14:kind==="Exclusive"?18:4+(turn+i)%5;
    if(w.industry&&kind==="Charter"&&w.towns[from].market[good].stock<qty+2)continue;
    const fast=kind==="Express" || kind==="Relief";
    const market=w.towns[to].market[good];
    const shortage=Math.max(.7,Math.min(1.5,market.target/market.stock));
    const reward=Math.round((250+mins*35)*qty*(fast?1.7:kind==="Exclusive"?1.5:1)*shortage);
    const rival=w.traders.find(t=>t.trip?.to===to && t.good===good);
    const expires=Math.min(w.epoch+(turn+1)*period,rival?.trip?.arriveAt??Infinity);
    if (expires<=now) continue;
    // The issuing broker supplies a full-load quote, including price impact.
    const buy={...w.towns[from].market[good]},sell={...w.towns[to].market[good]};
    let purchase=0,proceeds=0;
    for (let n=0;n<qty;n++) {
      purchase+=W.buyPrice(buy);buy.stock--;
      proceeds+=W.sellPrice(sell);sell.stock++;
    }
    const fee=W.fuelCost(k,road)+(C.roads[road].toll??0);
    const config=C.pack?.rules.charter;
    const rates=config?.rates??[100];
    const rate=rates[Math.min(c.career.charters??0,rates.length-1)];
    const commission=Math.round(reward*rate/100);
    jobs.push({id,from,to,road,good,kind,qty,loaded:0,delivered:0,purchase,proceeds,fee,
      ...(kind==="Charter"?{charterRate:rate,sharedReward:fee+Math.round(commission*(config?.sharedPercent??65)/100)}:{}),
      reward:kind==="Charter"?fee+commission:reward,
      bond:fast || kind==="Exclusive"?Math.round(reward*.4):0,
      duration:(mins*(fast?1.3:kind==="Supply"?6:3)+4)*minute/speed,
      expires,rival:rival?.name});
  }
  return jobs;
}
function finish(c:Company,k:Cart,now:number,success:boolean) {
  const j=k.job!,p=c.career!,late=now>j.due!;
  const payout=success?Math.round(j.reward*(late ? .4 : 1)):0;
  const lost=late || !success?j.bond:0;
  c.coins+=payout+j.bond-lost;
  record(c,k,now,{bonuses:payout,losses:lost});
  if(success&&!late&&j.kind!=="Charter") p.charters=0;
  const rep=j.kind==="Charter"?(j.charterRate===100?1:0):2;
  p.rep=Math.max(0,p.rep+(success&&!late?rep:-1));
  if (success) p.deliveries++;
  delete k.job;
  W.log(c,now,j.kind+(success?late?" late":" delivered":" cancelled")+" · "+W.usd(payout)+" paid, "+W.usd(lost)+" bond lost.");
}
function shipment(c:Company,id:string,qty:number) {
  const p=c.career!,area=region(id);
  p.volume+=qty;
  const sales=p.regionalSales??={};
  sales[area]=(sales[area]??0)+qty;
}

function standings(w:World,c:Company) {
  const p=c.career!;
  return Object.entries(p.regions).map(([area,calls])=>{
    const mine=p.regionalSales?.[area]??0;
    let top=0,leader="";
    for (const t of w.traders) {
      const n=t.regions?.[area]??0;
      if (n>top) { top=n; leader=t.name; }
    }
    return {area,calls,mine,top,leader,control:mine>=100 && mine>top};
  });
}

export function trade(c:Company,k:Cart,g:string,buy:boolean,qty:number,now:number) {
  if (!c.career) return;
  if (!buy) shipment(c,k.town!,qty);
  const j=k.job;
  if (!j || j.good!==g) return;
  if (buy) {
    if (k.town===j.from || j.kind==="Procurement") j.loaded+=Math.min(qty,j.qty-j.loaded-j.delivered);
  } else {
    if (k.town===j.to) {
      const n=Math.min(qty,j.loaded);
      j.delivered+=n;j.loaded-=n;
    } else j.loaded=Math.min(j.loaded,k.cargo[g]);
    if (j.delivered===j.qty) finish(c,k,now,true);
  }
}
export function arrival(c:Company,k:Cart,now:number) {
  visit(c,k);
  if (k.job?.kind==="Charter") {
    shipment(c,k.town!,k.job.qty);
    finish(c,k,now,true);
  } else if (k.job) k.job.loaded=Math.min(k.job.loaded,k.cargo[k.job.good]);
}

// Reconstruct a remote market from the player's last report. A planner must
// never reach through the fog of war to read an unvisited port's live stock.
function report(w:World,c:Company,id:string) {
  if (hasFeed(c,id)||c.carts.some(k=>k.town===id) || (c.warehouses?.[id]?.until??0)>w.lastTick)
    return w.towns[id].market;
  const stock=c.known[id]?.stock;
  if (!stock) return null;
  const m=W.freshMarkets(id);
  for (const g of W.GOODS) m[g].stock=stock[g]??m[g].target;
  return m;
}

function estimator(w:World,c:Company,k:Cart,speed:number,reserve:number) {
  const areas=new Set(standings(w,c).filter(a=>a.control).map(a=>a.area));
  const markets=new Map<string,ReturnType<typeof report>>();
  function market(id:string) {
    if (!markets.has(id)) markets.set(id,report(w,c,id));
    return markets.get(id);
  }
  function estimate(from:string,to:string) {
    const road=lane(w,k,from,to,speed), a=market(from), b=market(to);
    if (!road || !a || !b) return null;
    const wage=Math.round(W.driverWage(w,road,w.lastTick,speed)*(areas.has(region(from)) ? .8 : 1));
    const minutes=W.roadMinutes(w,road,w.lastTick,speed,from,W.shipType(k)?.speed??1);
    const fees=wage+W.fuelCost(k,road)+(C.roads[road].toll??0);
    const risk=W.roadDanger(w,road);
    let best={from,to,road,fees,wage,minutes,risk,good:"",qty:0,cost:0,gross:0,profit:-fees};
    for (const g of W.GOODS) {
      if (!W.canCarry(k,g)) continue;
      const source={...a[g]},target={...b[g]};
      const sales=[0];
      let cost=0,gross=0;
      for(let qty=1;qty<=Math.min(1000,k.capacity) && source.stock>2;qty++) {
        const buy=W.buyPrice(source),sale=W.sellPrice(target);
        if (buy>=sale || cost+buy+fees+reserve>c.coins) break;
        cost+=buy; gross+=sale; source.stock--; target.stock++;
        sales.push(gross);
        const proceeds=sales[usable(k,g,minutes,qty,c.progress?.benefits.preserve)];
        const profit=Math.round(proceeds-cost-fees-risk*.5*(k.cover?proceeds-cost*.8:proceeds));
        if (profit>best.profit) best={from,to,road,fees,wage,minutes,risk,good:g,qty,cost,gross:proceeds,profit};
      }
    }
    return best;
  }
  const cache=new Map<string,ReturnType<typeof estimate>>();
  return (stops:string[])=>{
    const legs=[];
    for (let i=0;i<stops.length;i++) {
      const from=stops[i],to=stops[(i+1)%stops.length],key=from+":"+to;
      if (!cache.has(key)) cache.set(key,estimate(from,to));
      const leg=cache.get(key);
      if (!leg) return null;
      legs.push(leg);
    }
    const profit=legs.reduce((s,l)=>s+l.profit,0),minutes=legs.reduce((s,l)=>s+l.minutes,0);
    return {stops,legs,profit,minutes,rate:profit/minutes};
  };
}

export function plans(w:World,c:Company,k:Cart,speed:number,via:string[]=[]) {
  if (!k.town || k.loop || k.job || k.driver || W.load(k)) return [];
  const home=k.town, options=neighbours(home).filter(t=>c.known[t]?.stock);
  const score=estimator(w,c,k,speed,0);
  if (via.length) {
    if (via.length>2 || new Set(via).size!==via.length || via.some(id=>!options.includes(id))) return [];
    const result=score([home,...via]);
    return result?[result]:[];
  }
  const sorted=(routes:string[][])=>routes.map(score).filter(r=>!!r).sort((a,b)=>b.rate-a.rate);
  const pairs=sorted(options.map(t=>[home,t]));
  // Keep the triangle shortlist small. Custom searches can use any known port.
  const stops=[...new Set([...pairs.slice(0,10).map(p=>p.stops[1]),...options.slice(-3)])];
  const triangles=sorted(stops.flatMap(a=>stops.filter(b=>b!==a).map(b=>[home,a,b])));
  return [...pairs.slice(0,4),...triangles.slice(0,4)];
}

export function runLoop(w:World,c:Company,k:Cart,now:number,speed:number,arrived=false) {
  const d=k.loop!,p=c.career!,cartId=k.id;
  const trade=(a:W.Action)=>W.execute(w,c,a,now,speed);
  if (arrived) {
    for (const good of W.GOODS) if (k.cargo[good])
      trade({type:"sell",cartId,good,qty:k.cargo[good]});
    d.legs++;
    d.index=(d.index+1)%d.stops.length;
    if (!d.index) {
      p.laps++;
      if ((c.accounts?.carts[k.id]?.profit??0)>d.baseline) p.rep++;
      d.baseline=c.accounts?.carts[k.id]?.profit??0;
      if (!d.repeat) {
        { delete k.loop; delete k.project; }
        W.log(c,now,W.shipName(k)+" completed a trial circuit.");
        return;
      }
    }
  }
  function wait(reason:string) {
    if (reason!==d.wait) W.log(c,now,W.shipName(k)+" on standby · "+reason);
    d.wait=reason;
    d.retry=now+5*minute/speed;
  }
  // Contracted agents report prices at the ports on a permanent service.
  if (d.repeat) for (const id of d.stops) c.known[id]=W.sight(w.towns[id],now);
  const plan=estimator(w,c,k,speed,d.reserve)(d.stops);
  if (!plan) return wait("Missing price reports");
  const leg=plan.legs[d.index];
  if (k.town!==leg.from) return wait("Route changed");
  const materials=supply(w,c,k,leg.to,c.coins-leg.fees-d.reserve);
  if (materials) Object.assign(leg,materials);
  if (!k.project && (d.repeat || !d.legs) && (plan.profit<d.target || plan.profit<=0)) return wait("Below circuit profit target");
  if (c.coins<leg.fees+leg.cost+d.reserve) return wait("Cash reserve");
  delete d.wait; delete d.retry;
  if (leg.qty) trade({type:"buy",cartId,good:leg.good,qty:leg.qty,expectedTotal:leg.cost});
  c.coins-=leg.wage;
  record(c,k,now,{wages:leg.wage});
  trade({type:"send",cartId,roads:[leg.road]});
}

const valid=(n:number)=>Number.isSafeInteger(n) && n>=0 && n<=1e12;
export function command(w:World,c:Company,k:Cart,a:Command,now:number,speed:number) {
  const p=c.career!;
  const fail=(msg:string):never=>{throw new W.ActionError(msg)};
  if (!p) return fail("This world does not support networks.");
  if(a.type==="report"||a.type==="office"){
    const id=a.port,t=C.pack?.rules.trade,x=c.progress;
    if(!t||!x||typeof id!=="string"||!Object.hasOwn(C.towns,id)) return fail("Unknown market.");
    const office=a.type==="office",area=region(id);
    if(office && ((x.imports?.[id]??0)<t.levels[t.officeLevel].units || x.offices?.includes(area)))
      return fail("Check local standing and existing offices.");
    if(!office && (hasFeed(c,id)||c.carts.some(s=>s.town===id))) return fail("Live prices already available.");
    const cost=office?t.officeCost:t.reportCost;
    if(c.coins<cost) return fail("Insufficient funds.");
    c.coins-=cost;
    record(c,null,now,{investment:cost});
    if(office){
      (x.offices??=[]).push(area);
      for(const town of Object.keys(C.towns)) if(region(town)===area) c.known[town]=W.sight(w.towns[town],now);
    }else c.known[id]=W.sight(w.towns[id],now);
    W.log(c,now,(office?"Opened office · "+area:"Market report · "+C.towns[id].name)+" · "+W.usd(cost));
    return;
  }
  if (a.type==="repeat") {
    if (!k.loop || typeof a.enabled!=="boolean") return fail("Select an active circuit.");
    const rank=standing(c);
    if (a.enabled && !(k.loop.stops.length===3?rank.triangle:rank.auto))
      return fail("Complete a trial, visit eight ports and earn the required reputation.");
    k.loop.repeat=a.enabled;
    W.log(c,now,W.shipName(k)+(a.enabled?" will repeat this circuit.":" will finish this lap and stop."));
    if (!a.enabled && !k.loop.index && k.town) { delete k.loop; delete k.project; }
    return;
  }
  if (a.type==="endLoop" && k.loop) {
    { delete k.loop; delete k.project; } W.log(c,now,W.shipName(k)+" returned to manual control."); return;
  }
  if (a.type==="retryLoop" && k.loop?.wait && k.town) return runLoop(w,c,k,now,speed);
  if (!k.town || k.driver || k.loop) return fail("Choose a manually operated ship in port.");
  const cartId=k.id;
  if (a.type==="orders") {
    const wh=c.warehouses?.[k.town];
    if (!wh) return fail("Lease this terminal first.");
    const r=a.rule;
    if (r && p.rep<10) return fail("Terminal automation needs 10 reputation.");
    if (r===null) delete wh.rule;
    else {
      if (!r || !W.GOODS.includes(r.good) || !valid(r.buy) || !valid(r.sell) || r.sell<=r.buy ||
          !valid(r.reserve) || !valid(r.limit) || !r.limit || r.limit>C.economy.warehouseCapacity ||
          typeof r.renew!=="boolean") return fail("Check thresholds, capacity and reserve.");
      const required=C.pack?.goods[r.good]?.requires;
      if(required && !c.progress?.studied.includes(required)) return fail("Research the required certificate first.");
      wh.rule={...r}; wh.next=now;
    }
    W.log(c,now,r?"Terminal orders enabled.":"Terminal orders stopped."); return;
  }
  if (a.type==="drop" && k.job) return finish(c,k,now,false);
  if (k.job) return fail("Finish the current job first.");
  if (a.type==="take") {
    if (c.carts.filter(t=>t.job).length>=standing(c).slots) return fail("No free contract slots.");
    const j=board(w,c,k,now,speed).find(o=>o.id===a.id);
    if (!j) return fail("Offer expired.");
    if (a.shared===true && j.kind==="Charter" && W.load(k)>0) {
      if(W.load(k)+j.qty>k.capacity) return fail("Leave enough space for the client cargo.");
      j.reward=j.sharedReward!;
    } else if(W.load(k)||a.shared) return fail("Check the cargo and charter terms.");
    if (a.reward!==undefined && (!valid(a.reward) || Math.abs(j.reward-a.reward)>Math.max(1,a.reward*.01)))
      return fail("Broker quote changed. Check the refreshed fee.");
    if (c.coins<j.bond) return fail("Not enough cash for the bond.");
    if (j.kind==="Charter") {
      if (k.capacity<j.qty) return fail("Insufficient space.");
      W.execute(w,c,{type:"send",cartId,roads:[j.road]},now,speed);
      if(w.industry)w.towns[j.from].market[j.good].stock-=j.qty;
      p.charters=(p.charters??0)+1;
    }
    c.coins-=j.bond;
    k.job={...j,due:now+j.duration};
    p.claimed.push(j.id);
    c.known[j.to]=W.sight(w.towns[j.to],now);
    W.log(c,now,"Accepted "+j.kind+" to "+C.towns[j.to].name+"."); return;
  }
  if (a.type==="circuit") {
    const stops=a.stops;
    if (!Array.isArray(stops) || ![2,3].includes(stops.length) || stops[0]!==k.town ||
      new Set(stops).size!==stops.length || stops.some(id=>typeof id!=="string" || !Object.hasOwn(C.towns,id) || !c.known[id]?.stock) ||
      !valid(a.reserve) || !valid(a.target) || typeof a.repeat!=="boolean" || W.load(k))
      return fail("Choose two or three surveyed ports and an empty ship.");
    if (p.rep<4) return fail("Earn 4 reputation to run trials.");
    const rank=standing(c);
    if (a.repeat && !(stops.length===3?rank.triangle:rank.auto))
      return fail("Complete a trial, visit eight ports and earn the required reputation.");
    const plan=estimator(w,c,k,speed,a.reserve)(stops);
    if (!plan || plan.profit<=0 || plan.profit<a.target || c.coins<a.reserve+plan.legs[0].fees)
      return fail("No viable circuit at this reserve and profit target.");
    k.loop={stops,index:0,repeat:a.repeat,reserve:a.reserve,target:a.target,legs:0,started:now,
      initial:c.accounts?.carts[k.id]?.profit??0,baseline:c.accounts?.carts[k.id]?.profit??0};
    return runLoop(w,c,k,now,speed);
  }
  if (a.type==="cover") {
    k.cover=!k.cover;
    W.log(c,now,k.cover?"Cargo cover enabled.":"Cargo cover removed.");return;
  }
  if (a.type==="engine" || a.type==="repair") {
    const engine=a.type==="engine";
    const price=engine?35000:Math.ceil((k.wear??0)*.35);
    if (!price || c.coins<price || (engine && k.engine)) return fail("Check cash and equipment.");
    c.coins-=price;
    record(c,k,now,{service:price});
    if (engine) k.engine=true; else k.wear=0;
    W.log(c,now,(engine?"Engine upgraded":"Hull serviced")+" · "+W.usd(price));return;
  }
  fail("Action unavailable.");
}

function terminals(w:World,c:Company,now:number,speed:number) {
  for (const [id,wh] of Object.entries(c.warehouses??{})) {
    const rule=wh.rule;
    if (!rule || (wh.next??0)>now) continue;
    wh.next=now+3*minute/speed;
    const {good,buy,sell,limit,reserve,renew}=rule;
    const required=C.pack?.goods[good]?.requires;
    if (required && !c.progress?.studied.includes(required)) continue;
    const e=C.economy;
    if (wh.until<=now) {
      if (!renew || c.coins<reserve+e.warehouseRent) continue;
      wh.until=now+C.seasons.minutes*minute/speed;
      c.coins-=e.warehouseRent;
      record(c,null,now,{rent:e.warehouseRent});
      W.log(c,now,"Renewed "+C.towns[id].name+" terminal.");
    }
    const market=w.towns[id].market[good];
    let bought=0,sold=0,cost=0,revenue=0;
    while (sold<5 && wh.cargo[good] && W.sellPrice(market)>=sell) {
      const basis=wh.costs?.[good];
      if (basis===undefined) break;
      const unit=Math.round(basis/wh.cargo[good]);
      wh.costs![good]-=unit; wh.cargo[good]--; cost+=unit;
      revenue+=W.sellPrice(market);market.stock++;sold++;
    }
    if (sold) {
      c.coins+=revenue; shipment(c,id,sold);
      record(c,null,now,{sales:revenue,cost},good);
    } else {
      while (bought<5 && market.stock>2 && wh.cargo[good]<limit && W.load(wh)<e.warehouseCapacity) {
        const price=W.buyPrice(market);
        if (price>buy || c.coins<price+reserve || (wh.cargo[good] && wh.costs?.[good]===undefined)) break;
        (wh.costs??={})[good]=(wh.costs[good]??0)+price;
        wh.cargo[good]++;market.stock--;c.coins-=price;cost+=price;bought++;
      }
      if (bought) record(c,null,now,{purchases:cost});
    }
    if (sold || bought) W.log(c,now,C.towns[id].name+" terminal "+(sold?"sold "+sold:"bought "+bought)+" "+good+".");
    W.observe(c,w.towns[id],now,speed);
  }
}

// A forecast is visible before a demand shock. Actual changes use the same
// market and event pipeline as ordinary trading and normalise over time.
export function forecast(w:World,now:number,speed:number,rng:()=>number) {
  if (!C.campaign) return;
  const f=w.forecast;
  if (!f || now>=f.until+12*minute/speed) {
    const ids=Object.keys(w.towns);
    const town=ids[Math.floor(rng()*ids.length)],needs=C.towns[town].needs;
    const good=needs[Math.floor(rng()*needs.length)]??W.GOODS[0];
    w.forecast={town,good,start:now+18*minute/speed,until:now+46*minute/speed,active:false};
  } else if (now>=f.start && !f.active) {
    f.active=true;
    const market=w.towns[f.town].market[f.good];
    const after=Math.min(market.stock,Math.max(2,market.stock*.55));
    flow(w,"consumed",f.good,market.stock-after);
    market.stock=after;
    w.events.push({id:w.nextEventId++,kind:"rush",town:f.town,road:null,goods:[f.good],
      needMul:3,makeMul:.5,danger:0,until:f.until,text:"Import surge in "+C.towns[f.town].name+" · "+f.good});
    for (const t of w.traders) if (t.id%3===0) t.known[f.town]=W.rivalPrices(w.towns[f.town]);
  }
}

export function rivals(w:World) {
  return w.traders.map(t=>({name:t.name,volume:t.volume??0,specialty:W.GOODS[t.id%W.GOODS.length],
    ships:t.ships??1})).sort((a,b)=>b.volume-a.volume);
}

export function rivalSold(w:World,to:string,good:string,now:number,speed:number) {
  const turn=Math.floor((now-w.epoch)*speed/(30*minute));
  const id=turn+":bid:"+to+":"+good;
  for (const c of Object.values(w.companies)) {
    if (c.career && !c.career.claimed.includes(id)) c.career.claimed.push(id);
  }
}

export function upkeep(w:World,c:Company,now:number,speed:number) {
  const p=c.career;
  if (!p) return;
  const turn=Math.floor((now-w.epoch)*speed/(30*minute));
  p.claimed=p.claimed.filter(id=>Number(id.split(":")[0])===turn);
  terminals(w,c,now,speed);
  for (const k of c.carts) {
    if (k.loop?.retry && k.loop.retry<=now && k.town) runLoop(w,c,k,now,speed);
    if (k.job && k.job.kind!=="Charter" && now>k.job.due!+k.job.duration) finish(c,k,now,false);
  }
  const total=w.traders.reduce((s,t)=>s+(t.volume??0),0)+p.volume;
  const lead=p.volume>=500 && p.volume>=total*.15 && w.traders.every(t=>(t.volume??0)<p.volume);
  if (!lead) delete p.leadSince; else p.leadSince??=now;
  for (const [title,value,goal] of milestones(c,now,speed)) {
    if (value<goal || p.awards.includes(title)) continue;
    p.awards.push(title);p.rep+=2;
    W.log(c,now,"Milestone · "+title+" · +2 reputation");
  }
}

// Append new milestones here. Saves keep titles, never array positions.
export function milestones(c:Company,now:number,speed:number):[string,number,number][] {
  const p=c.career!;
  return [
    ["First circuit",p.laps,1],
    ["Trusted supplier",p.deliveries,5],
    ["Port explorer",Object.keys(p.visits).length,25],
    ["Regional operator",Object.values(p.regions).filter(v=>v>=10).length,3],
    ["Unattended fleet",c.carts.filter(k=>k.loop?.repeat).length,3],
    ["Network veteran",p.laps,100],
    ["Millionaire",assets(c).value,1000000],
    ["Global line",assets(c).value,10000000],
    ["Market leader",Math.floor((now-(p.leadSince??now))*speed/minute),4*C.seasons.minutes]
  ];
}

export function dashboard(w:World,c:Company,now:number,speed:number) {
  if (!c.career) return null;
  const f=w.forecast;
  return {...standing(c),areas:standings(w,c),tutorial:tutorial(c)??null,
    board:Object.fromEntries(c.carts.map(k=>[k.id,board(w,c,k,now,speed)])),
    rivals:rivals(w), milestones:milestones(c,now,speed),
    events:w.events.filter(e=>!e.route).map(e=>({town:e.town,text:e.text,until:e.until})),
    forecast:f && {...f,phase:now>=f.until?"Recovery":f.active?"Demand surge":now>=f.start-8*minute/speed?"Confirmed":"Rumour"}};
}
