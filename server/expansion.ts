import {flow} from "./industry.ts";
import {content as C} from "./content.ts";
import {assets,record} from "./accounts.ts";
import * as W from "./world.ts";
import type {Cart,Company,World,Trip} from "./world.ts";

type Counts=Record<string,number>;
type Build={funds:number;delivered:Counts;complete?:boolean};
export interface Progress {
  imports?:Counts;
  offices?:string[];
  peak:number;
  studied:string[];
  lab?:{id:string;until:number};
  missions:Record<string,{done:string[];units:number}>;
  licences:string[];
  projects:Record<string,Build>;
  event?:{id:string;port:string;until:number};
  nextEvent:number;
  auction?:string;
  discovery:number;
  benefits:Counts;
}
export type ExpansionAction={type:"expand";cartId:number;op:"research"|"event"|"pass"|"licence"|"fund"|"fundAll"|"deliver"|"supply";id:string};
const minute=60000;
const pack=C.pack!;
const valid=(table:object,id:string)=>typeof id==="string" && Object.hasOwn(table,id);
function requireRule(value:unknown,message:string):asserts value {
  if (!value) throw new W.ActionError(message);
}
function credit(c:Company,k:Cart|null,now:number,amount:number) {
  c.coins+=amount;
  record(c,k,now,{earnings:amount});
}
function spend(c:Company,now:number,amount:number) {
  requireRule(c.coins>=amount,"Not enough cash for this investment.");
  c.coins-=amount;
  record(c,null,now,{investment:amount});
}
export function unlocked(c:Company,era:string) {
  return (c.progress?.peak??0)>=pack.eras[era].value;
}

function apply(c:Company) {
  const x=c.progress!,benefits:Counts={};
  const add=({effect,value}:{effect:string;value:number})=>benefits[effect]=(benefits[effect]??0)+value;
  for (const id of x.studied) if (pack.technologies[id]) add(pack.technologies[id]);
  for (const [id,b] of Object.entries(x.projects)) if(b.complete && pack.projects[id]) add(pack.projects[id]);
  x.benefits=benefits;
  for (const k of c.carts) equip(c,k);
}
export function equip(c:Company,k:Cart) {
  const x=c.progress;
  if (!x) return;
  k.fuelSaving=Math.min(75,x.benefits.fuel??0);
  k.certificates=x.studied.filter(id=>Object.values(pack.goods).some(g=>g.requires===id));
}
export function init(c:Company) {
  if (!pack || c.progress) return;
  c.progress={peak:assets(c).value,studied:[],missions:{},licences:[],projects:{},
    nextEvent:0,discovery:Object.keys(c.career?.visits??{}).length,benefits:{}};
  apply(c);
}

// Old sightings keep their original timestamps. Missing goods remain unknown
// until a new report comes in. Never rewrite a saved cargo basis or balance.
export function migrate(w:World) {
  if (!pack) return;
  for (const [id,town] of Object.entries(w.towns)) {
    const fresh=W.freshMarkets(id);
    for(const g of W.GOODS)if(!town.market[g]){
      town.market[g]=fresh[g];
      if(pack.industry.startEmpty.includes(g))town.market[g].stock=0;
    }
  }
  for(const t of w.traders) for(const [id,seen] of Object.entries(t.known)) {
    if(!w.towns[id]) continue;
    for(const g of W.GOODS) seen.sell[g]??=W.sellPrice(w.towns[id].market[g]);
    t.known[id]={sell:seen.sell};
  }
  for(const c of Object.values(w.companies)) {
    for(const store of [...c.carts,...Object.values(c.warehouses??{})])
      for(const g of W.GOODS) store.cargo[g]??=0;
    if (c.progress) apply(c);
  }
}

function advance(c:Company,k:Cart,now:number,good?:string,units=1) {
  const x=c.progress!;
  for (const [id,campaign] of Object.entries(pack.campaigns)) {
    if (!unlocked(c,campaign.era)) continue;
    const run=x.missions[id]??={done:[],units:0};
    const task=campaign.missions.find(m=>!run.done.includes(m.id));
    if (!task || task.port!==k.town || task.good!==good) continue;
    run.units+=units;
    if (run.units<task.qty) continue;
    run.done.push(task.id);
    run.units=0;
    credit(c,k,now,task.reward);
    if(c.career) c.career.rep++;
    W.log(c,now,campaign.name+" · "+task.name+" complete. "+W.usd(task.reward)+" and +1 reputation.");
  }
}

export function sold(c:Company,k:Cart,g:string,n:number,total:number,now:number) {
  if (!c.progress || !k.origins?.[g] || k.origins[g]===k.town) return;
  const x=c.progress,port=pack.ports[k.town!];
  const id=k.town!,imports=x.imports??={},levels=pack.rules.trade.levels;
  const before=levels.findLastIndex(l=>l.units<=(imports[id]??0));
  imports[id]=(imports[id]??0)+n;
  const after=levels.findLastIndex(l=>l.units<=imports[id]);
  if(after>before) W.log(c,now,C.towns[id].name+" · "+levels[after].name+" · +"+levels[after].premium+"% on future imports.");
  let percent=levels[before].premium+(x.benefits.freight??0)+(port?.input===g?port.premium:0);
  for (const [id,line] of Object.entries(pack.campaigns)) {
    if (line.expertise===g && line.missions.every(m=>x.missions[id]?.done.includes(m.id))) percent+=line.value;
  }
  if (percent) credit(c,k,now,Math.round(total*percent/100));
  advance(c,k,now,g,n);
}

export function usable(k:Cart,g:string,minutes:number,qty:number,preserve=0) {
  const life=pack?.goods[g]?.life;
  if (!life) return qty;
  const limit=life*(pack.ships[k.type!]?.preservation??1)*(1+preserve/100);
  return Math.max(0,qty-Math.ceil(qty*Math.max(0,minutes/limit-1)*.5));
}

export function dock(w:World,c:Company,k:Cart,trip:Trip,speed:number,rng:()=>number) {
  const x=c.progress;
  if (!x) return;
  const now=trip.arriveAt;
  for (const [g,n] of Object.entries(k.cargo)) {
    if (!n) continue;
    const lost=n-usable(k,g,(now-trip.departAt)*speed/minute,n,x.benefits.preserve);
    if (!lost) continue;
    const cost=Math.round((k.costs?.[g]??0)*lost/n);
    k.cargo[g]-=lost;
    flow(w,"lost",g,lost);
    if (k.costs?.[g]!==undefined) k.costs[g]-=cost;
    record(c,k,now,{losses:cost},g);
    W.log(c,now,W.shipName(k)+" · "+lost+" "+g+" spoiled at sea.");
  }
  advance(c,k,now);
  const count=Object.keys(c.career!.visits).length;
  const {every,reward}=pack.rules.discovery;
  if (count>x.discovery && (count%every===0 || count===Object.keys(C.towns).length)) {
    credit(c,k,now,reward);
    W.log(c,now,count+" ports charted · "+W.usd(reward)+" exploration grant.");
  }
  x.discovery=count;
  if (!x.event && now>=x.nextEvent && rng()<pack.rules.encounter.chance) {
    const choices=Object.keys(pack.encounters).filter(id=>pack.encounters[id].effect!=="research"||x.lab);
    const id=choices[Math.floor(rng()*choices.length)];
    if (!id) return;
    x.event={id,port:k.town!,until:now+pack.encounters[id].minutes*minute/speed};
    x.nextEvent=now+pack.rules.encounter.cooldown*minute/speed;
    W.log(c,now,C.towns[k.town!].name+" · "+pack.encounters[id].name+".");
  }
  if (k.project && k.loop) contribute(c,k,k.project,now,false);
}

export function production(w:World,now:number,speed:number) {
  if (!pack) return;
  const schedule=w.production??={};
  for (const [id,r] of Object.entries(pack.recipes)) {
    const interval=r.minutes*minute/speed;
    const due=schedule[id]??=now+interval;
    if (due>now) continue;
    const batches=1+Math.floor((now-due)/interval);
    schedule[id]+=interval*batches;
    const m=w.towns[r.port].market,out=m[r.output];
    const count=Math.max(0,Math.min(batches,Math.floor((out.target*3-out.stock)/r.units),
      ...Object.entries(r.inputs).map(([g,n])=>Math.floor((m[g].stock-2)/n))));
    if (!count) continue;
    for (const [g,n] of Object.entries(r.inputs)){
      m[g].stock-=n*count;flow(w,"inputs",g,n*count);
    }
    flow(w,"made",r.output,r.units*count);
    out.stock+=r.units*count;
    for(const c of Object.values(w.companies)) if (c.progress?.licences.includes(id)) {
      credit(c,null,now,Math.round(count*r.dividend*(1+(c.progress.benefits.industry??0)/100)));
    }
  }
}

export function update(c:Company,now:number) {
  const x=c.progress;
  if (!x) return;
  x.peak=Math.max(x.peak,assets(c).value);
  if (x.event && now>=x.event.until) delete x.event;
  if (x.lab && now>=x.lab.until) {
    x.studied.push(x.lab.id);
    W.log(c,now,"Research complete · "+pack.technologies[x.lab.id].name);
    delete x.lab;
    apply(c);
  }
}

function complete(c:Company,id:string,now:number) {
  const x=c.progress!, b=x.projects[id],r=pack.projects[id];
  const remaining=Object.entries(r.items).filter(([g,n])=>(b.delivered[g]??0)<n);
  for(const k of c.carts) if(k.project===id && !remaining.some(([g])=>W.canCarry(k,g))) delete k.project;
  if (remaining.length) return;
  if (!b.complete && b.funds===r.cost) {
    b.complete=true;
    apply(c);
    W.log(c,now,"Commissioned "+r.name+".");
  }
}

function contribute(c:Company,k:Cart,id:string,now:number,manual:boolean) {
  const b=c.progress!.projects[id],r=pack.projects[id];
  if (!b || b.complete || k.town!==r.port || k.sealed || k.job) {
    requireRule(!manual,"Check the site and active cargo commitments.");return;
  }
  let units=0,expense=0;
  for(const [g,n] of Object.entries(r.items)) {
    if (!k.origins?.[g] || k.origins[g]===r.port) continue;
    const qty=Math.min(k.cargo[g],n-(b.delivered[g]??0));
    if(!qty) continue;
    const cost=Math.round((k.costs?.[g]??0)*qty/k.cargo[g]);
    if(k.costs?.[g]!==undefined) k.costs[g]-=cost;
    k.cargo[g]-=qty;units+=qty;expense+=cost;
    b.delivered[g]=(b.delivered[g]??0)+qty;
  }
  if (!units) {requireRule(!manual,"Bring outstanding supplies from another port.");return;}
  record(c,k,now,{investment:expense});
  W.log(c,now,r.name+" · received "+units+" units from "+W.shipName(k)+".");
  complete(c,id,now);
}

// Opted-in circuits source materials only on the leg into the project site.
// Other legs retain the normal trading strategy and the cash floor is binding.
export function supply(w:World,c:Company,k:Cart,to:string,budget:number) {
  if (!k.project || !k.town || !k.loop || !c.progress) return;
  const r=pack.projects[k.project],b=c.progress.projects[k.project];
  if (r.port!==to || !b || b.complete) return;
  for (const [g,n] of Object.entries(r.items)) {
    const m={...w.towns[k.town].market[g]};
    if (!W.canCarry(k,g)) continue;
    let qty=0,cost=0;
    while(qty<Math.min(n-(b.delivered[g]??0),k.capacity,1000)&&m.stock>2&&cost+W.buyPrice(m)<=budget) {
      cost+=W.buyPrice(m);qty++;m.stock--;
    }
    if(qty) return {good:g,qty,cost};
  }
}

export function auction(w:World,c:Company,now:number,speed:number) {
  if (!pack || !c.progress) return;
  const rules=pack.rules.auction,period=rules.minutes*minute/speed;
  const slot=Math.floor((now-w.epoch)/period);
  const types=Object.keys(C.shipTypes!).filter(id=>!pack.ships[id]||unlocked(c,pack.ships[id].era));
  const type=types[slot%types.length],id=String(slot);
  const discount=rules.discount[slot%rules.discount.length];
  if(c.progress.auction===id) return;
  return {id,type,discount,wear:discount*700,until:w.epoch+(slot+1)*period};
}
export function shipQuote(w:World,c:Company,type:string,now:number,speed:number,auctionId?:string) {
  const vessel=C.shipTypes![type];
  const def=pack.ships[type];
  requireRule(!def||unlocked(c,def.era),"This class unlocks in a later era.");
  const offer=auction(w,c,now,speed);
  if(auctionId!==undefined) requireRule(offer && offer.id===auctionId && offer.type===type,"This used vessel is no longer available.");
  const discount=auctionId!==undefined?offer!.discount:0;
  const yard=Math.min(60,c.progress!.benefits.yard??0);
  return {price:Math.round(vessel.price*(1-yard/100)*(1-discount/100)),wear:discount*700};
}

export function command(w:World,c:Company,k:Cart,a:ExpansionAction,now:number,speed:number) {
  const x=c.progress;
  requireRule(pack && x,"Expansion unavailable.");
  const id=a.id;
  if (a.op==="research") {
    requireRule(valid(pack.technologies,id),"Unknown research.");
    const r=pack.technologies[id];
    requireRule(!x.lab && !x.studied.includes(id) && unlocked(c,r.era) && (!r.after || x.studied.includes(r.after)),"Check the lab, era and prerequisite.");
    spend(c,now,r.cost);
    x.lab={id,until:now+r.minutes*minute/speed*(1-Math.min(80,x.benefits.science??0)/100)};
    W.log(c,now,"Research started · "+r.name);return;
  }
  if (a.op==="event"||a.op==="pass") {
    requireRule(x.event && x.event.id===id && x.event.until>now,"This opportunity has ended.");
    const e=pack.encounters[id];
    if (a.op==="event") {
      requireRule(e.effect!=="research"||x.lab,"Start research first.");
      spend(c,now,e.cost);
      if(e.effect==="research") x.lab!.until-=e.value*minute/speed;
      if(e.effect==="reputation") c.career!.rep+=e.value;
      if(e.effect==="chart") {
        const ids=Object.keys(C.towns).sort((a,b)=>(c.known[a]?.at??-1)-(c.known[b]?.at??-1));
        for(const port of ids.slice(0,e.value)) W.observe(c,w.towns[port],now,speed);
      }
    }
    W.log(c,now,a.op==="event"?e.choice:"Declined · "+e.name);
    delete x.event;return;
  }
  if (a.op==="licence") {
    requireRule(valid(pack.recipes,id),"Unknown industry.");
    const r=pack.recipes[id];
    requireRule(!x.licences.includes(id)&&unlocked(c,r.era)&&c.career!.visits[r.port],"Visit this facility and unlock its era first.");
    spend(c,now,r.price);
    x.licences.push(id);
    W.log(c,now,"Acquired "+r.output+" concession in "+C.towns[r.port].name);return;
  }
  requireRule(valid(pack.projects,id),"Unknown construction site.");
  const r=pack.projects[id],b=x.projects[id];
  requireRule(unlocked(c,r.era)&&!b?.complete,"Check the construction era or completion status.");
  if(a.op==="fund" || a.op==="fundAll") {
    const amount=Math.min(r.cost-(b?.funds??0),a.op==="fundAll"?r.cost:pack.rules.projectInstallment);
    requireRule(amount>0,"Already funded.");
    spend(c,now,amount);
    (x.projects[id]??={funds:0,delivered:{}}).funds+=amount;
    W.log(c,now,"Invested "+W.usd(amount)+" in "+r.name);
    complete(c,id,now);return;
  }
  requireRule(b,"Fund construction first.");
  if (a.op==="supply") {
    requireRule(k.loop?.stops.includes(r.port),"Assign a circuit calling at this site.");
    requireRule(k.project===id || Object.keys(r.items).some(g=>W.canCarry(k,g)&&(b.delivered[g]??0)<r.items[g]),"This ship cannot carry any outstanding materials.");
    if(k.project===id) delete k.project; else k.project=id;
    W.log(c,now,W.shipName(k)+(k.project?" supplying "+r.name:" back on commercial duties."));return;
  }
  requireRule(a.op==="deliver" && !k.loop && !k.driver,"Choose a manual delivery.");
  contribute(c,k,id,now,true);
}
