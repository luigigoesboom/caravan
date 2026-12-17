import {content as C} from "./content.ts";
import * as W from "./world.ts";
import type {World,Company,Cart} from "./world.ts";
import {record} from "./accounts.ts";

type Table<T>=Record<string,T>;
type Stock=Table<number>;
type Plan={inputs:Stock;output:string;units:number;minutes:number;kind:string;price:number;cost:number};
interface Site {
  paid?:number;distressed?:boolean;port:string; good:string; stock:Stock; owner?:string; shares:number; level:number; reserve:number;
  batches:number; next:number; balance:number; status:string; streak:number; built?:boolean;
  mode:string; keep:number; buy:boolean; sell:boolean; paused:boolean; profitable:boolean; threshold:number;
}
interface District {
  population:number;prosperity:number;trend:string;depot:Stock;spending:number;fulfilled:number;priority?:string;
}
interface Load {
  from:string;to:string;good:string;n:number;depart:number;due:number;mode:string;
  trip?:W.Trip;owner?:string;price?:number;site?:string;line?:number;
}
interface Line {
  ceiling?:number;id:number;from:string;to:string;good:string;mode:string;owner:string;limit:number;keep:number;
  paused:boolean;status:string;total:number;cost:number;
}
export interface Industry {
  sites:Table<Site>;districts:Table<District>;loads:Load[];lines:Line[];serial:number;next:number;turn:number;
  ledger:Table<Stock>;news:{port:string;at:number;text:string}[];
}
export interface Portfolio {hubs?:Stock;invested:number;tech:string[];vehicles:Stock;floor:number}
export type IndustrialAction={type:"industry";op:string;cartId:number;port:string;id?:string;good?:string;
  mode?:string;from?:string;to?:string;amount?:number;keep?:number;limit?:number};
const config=C.pack?.industry!;
const minute=60000;
const sum=(s:Stock)=>Object.values(s).reduce((a,b)=>a+b,0);
function add(s:Stock,g:string,n:number){s[g]=(s[g]??0)+n}
const rules:Table<Plan>={};
if(config)for(const [g,def] of Object.entries(C.goods)){
  const recipe=Object.values(C.pack!.recipes).find(r=>r.output===g);
  const kind=config.farms.includes(g)?"Farm":config.mines.includes(g)?"Mine":"Factory";
  const inputs=recipe?.inputs??config.extras[g]??{};
  const units=recipe?.units??(kind==="Factory"?2:5);
  rules[g]={inputs,output:g,units,minutes:recipe?.minutes??10,kind,
    price:recipe?Math.round(recipe.price*.6):Math.round(140000+def.price*7),
    cost:Math.max(100,Math.round(def.price*units*.12))};
}
export const blueprints=rules;
function plant(port:string,good:string,now:number):Site{
  return {port,good,stock:{},shares:0,level:1,reserve:rules[good].kind==="Mine"?config.mineralReserve:0,
    batches:0,next:now,balance:0,status:"Starting",streak:0,keep:0,buy:true,sell:true,paused:false,
    profitable:false,threshold:12,mode:"truck"};
}
export function flow(w:World,category:string,g:string,n:number){
  if(w.industry&&n)add(w.industry.ledger[category]??={},g,n);
}
function tally(w:World){
  const total:Stock={};
  const stock=(s:Stock)=>{for(const [g,n] of Object.entries(s))add(total,g,n)};
  for(const t of Object.values(w.towns))for(const [g,m] of Object.entries(t.market))add(total,g,m.stock);
  for(const c of Object.values(w.companies)){
    for(const k of c.carts){
      stock(k.cargo);
      if(k.job?.kind==="Charter")add(total,k.job.good,k.job.qty);
    }
    for(const wh of Object.values(c.warehouses??{}))stock(wh.cargo);
    for(const b of Object.values(c.progress?.projects??{}))stock(b.delivered);
  }
  for(const r of w.traders)if(r.good)add(total,r.good,r.qty);
  const d=w.industry!;
  for(const f of Object.values(d.sites))stock(f.stock);
  for(const r of Object.values(d.districts))stock(r.depot);
  for(const l of d.loads)add(total,l.good,l.n);
  return total;
}
export function audit(w:World){
  const {ledger}=w.industry!,total=tally(w);
  return Object.keys(C.goods).map(g=>{
    const v=(key:string)=>ledger[key]?.[g]??0;
    const opening=v("opening"),extracted=v("source"),made=v("made"),used=v("inputs"),
      consumed=v("consumed"),lost=v("lost"),construction=v("building");
    return {g,opening,extracted,made,used,consumed,lost,construction,total:total[g],
      delta:Math.round((opening+extracted+made-used-consumed-lost-construction-total[g])*1e6)/1e6};
  });
}
export function init(w:World){
  if(!config)return;
  const d:Industry=w.industry??={sites:{},districts:{},loads:[],lines:[],serial:1,next:w.lastTick,turn:0,ledger:{},news:[]};
  for(const [id,t] of Object.entries(C.towns)){
    d.districts[id]??={population:config.population[t.tier??"medium"],prosperity:100,trend:"Stable",spending:0,fulfilled:0,depot:{}};
    const goods=new Set(t.makes);
    for(const r of Object.values(C.pack!.recipes))if(r.port===id)goods.add(r.output);
    if(!goods.size)goods.add("grain");
    for(const g of goods)d.sites[id+"_"+g]??=plant(id,g,w.lastTick);
  }
  d.ledger.opening??=tally(w);
}
function news(w:World,port:string,at:number,text:string){
  const list=w.industry!.news;
  list.unshift({port,at,text});list.length=Math.min(list.length,36);
}
function check(v:unknown,msg:string):asserts v{if(!v)throw new W.ActionError(msg)}
function tech(c:Company|undefined,id:string){
  return c?.industrial?.tech.includes(id)?config.research[id].value/100:0;
}
function capacity(c?:Company,port?:string){
  return Math.floor(config.capacity*(1+tech(c,"storage")))+(port?config.hub.space*(c?.industrial?.hubs?.[port]??0):0)
}
function expense(c:Company,now:number,n:number,capital=false){
  check(Number.isSafeInteger(n)&&n>=0&&c.coins>=n,"Insufficient cash.");
  c.coins-=n;
  if(capital)c.industrial!.invested+=n;
  record(c,null,now,capital?{investment:n}:{service:n});
}
function income(c:Company,now:number,n:number){
  c.coins+=n;record(c,null,now,{earnings:n});
}
function portOf(d:Industry,id:string){
  const [type,key]=id.split(":");
  return type==="site"?d.sites[key]?.port:key;
}
function store(d:Industry,id:string){
  const [type,key]=id.split(":");
  return type==="site"?d.sites[key].stock:d.districts[key].depot;
}
const inbound=(d:Industry,to:string,g?:string)=>d.loads.reduce((n,l)=>n+(l.to===to&&(!g||l.good===g)?l.n:0),0);
function value(w:World,id:string,g:string,n:number,buy:boolean){
  const m={...w.towns[id].market[g]};
  let cost=0;
  for(let i=0;i<n;i++){cost+=buy?W.buyPrice(m):W.sellPrice(m);m.stock+=buy?-1:1}
  return cost;
}
function arrival(w:World,l:Load,now:number){
  const d=w.industry!,port=portOf(d,l.to),c=l.owner?w.companies[l.owner]:undefined;
  const site=l.site?d.sites[l.site]:undefined;
  if(l.to.startsWith("market:")||l.to.startsWith("city:")){
    const retail=l.to.startsWith("city:");
    const amount=retail?l.price!:value(w,port,l.good,l.n,false);
    if(retail){
      flow(w,"consumed",l.good,l.n);
      d.districts[port].fulfilled+=l.n;
    }else w.towns[port].market[l.good].stock+=l.n;
    if(site){
      site.balance+=amount;
      if(c)income(c,now,Math.round(amount*site.shares/100));
    }else if(c)income(c,now,amount);
  }else add(store(d,l.to),l.good,l.n);
  if(l.line){
    const line=d.lines.find(r=>r.id===l.line);
    if(line)line.total+=l.n;
  }
}
function dispatch(w:World,now:number,speed:number,line:Line,siteId?:string){
  const d=w.industry!,{from,to,good:g,mode}=line,src=portOf(d,from),dst=portOf(d,to);
  const c=w.companies[line.owner],site=siteId?d.sites[siteId]:undefined;
  const m=config.modes[mode],buy=from.startsWith("market:"),retail=to.startsWith("city:");
  const city=d.districts[dst];
  const available=buy?Math.floor(w.towns[src].market[g].stock-2):store(d,from)[g]??0;
  let n=Math.min(line.limit,m.capacity,available-line.keep);
  if(retail)n=Math.min(n,city.spending);
  else if(!to.startsWith("market:"))n=Math.min(n,capacity(c,to.startsWith("depot:")?dst:undefined)-sum(store(d,to))-inbound(d,to));
  const cross=src!==dst?3:1;
  let cost=0,charge=0;
  while(n>0){
    cost=(buy?value(w,src,g,n,true):0)+n*m.cost*cross;
    if(line.ceiling&&cost>line.ceiling*n){n--;continue}
    charge=site?Math.round(cost*site.shares/100):cost;
    if(!c||charge<=c.coins-c.industrial!.floor)break;
    n--;
  }
  if(n<=0){line.status=available<=line.keep?"Awaiting stock":retail&&!city.spending?"Demand met":"Capacity, price or cash limit";return}
  if(buy)w.towns[src].market[g].stock-=n;
  else add(store(d,from),g,-n);
  if(c&&charge)expense(c,now,charge);
  if(site)site.balance-=cost;
  if(retail)city.spending-=n;
  const duration=m.minutes*cross*(1-tech(c,"dispatch"));
  d.loads.push({from,to,good:g,n,mode,depart:now,due:now+duration*minute/speed,owner:c?.id,site:siteId,line:line.id,
    price:retail?Math.round(n*C.goods[g].price*config.retailPremium):undefined});
  line.status="In transit";line.cost+=cost;
}
function operate(w:World,id:string,f:Site,now:number,speed:number){
  const d=w.industry!,{port,good:g}=f,r=rules[g],owner=f.owner?w.companies[f.owner]:undefined;
  const m=w.towns[port].market,stock=f.stock,here="site:"+id,market="market:"+port;
  const service=(from:string,to:string,good:string,limit:number,keep=0)=>{
    dispatch(w,now,speed,{id:0,from,to,good,mode:f.mode,owner:f.owner??"",keep,limit,total:0,cost:0,paused:false,status:""},id);
  };
  if(f.paused){f.status="Paused";return}
  const out=stock[g]??0;
  if(f.sell&&out>f.keep&&m[g].stock<m[g].target*2)service(here,market,g,out-f.keep);
  const cost=Math.round(r.cost*(1-tech(owner,"process")));
  const inputs=Object.entries(r.inputs);
  if(f.profitable&&value(w,port,g,r.units,false)<cost+inputs.reduce((s,[key,n])=>s+value(w,port,key,n,true),0)){
    f.status="Margin too low";return;
  }
  for(const [key,n] of inputs)if(f.buy){
    const need=Math.max(f.threshold,n*f.level)-(stock[key]??0)-inbound(d,here,key);
    if(need>0&&m[key].stock>=3)service(market,here,key,need);
  }
  if(f.next>now)return;
  const season=C.seasons.names[W.season(w,now,speed)];
  let pace=r.kind==="Farm"?config.agriculture[season]??1:1;
  for(const e of w.events)if(e.town===port&&e.goods.includes(g))pace*=e.makeMul;
  f.next=Math.max(f.next,now-config.period*minute/speed)+r.minutes*minute/(speed*Math.max(.1,pace));
  const prior=f.status;
  for(let i=0;i<f.level;i++){
    const missing=inputs.find(([key,n])=>(stock[key]??0)<n);
    const charge=Math.round(cost*f.shares/100);
    if(missing){f.status="Needs "+missing[0];break}
    if(r.kind==="Mine"&&f.reserve<r.units){f.status="Exhausted";break}
    if(sum(stock)+inbound(d,here)+r.units-sum(r.inputs)>capacity(owner)){f.status="Storage full";break}
    if(owner&&owner.coins-charge<owner.industrial!.floor){f.status="Cash reserve";break}
    if(owner)expense(owner,now,charge);
    f.balance-=cost;
    if(r.kind==="Mine")f.reserve-=r.units;
    for(const [key,n] of inputs){add(stock,key,-n);flow(w,"inputs",key,n)}
    add(stock,g,r.units);flow(w,inputs.length?"made":"source",g,r.units);
    f.status="Producing";f.batches++;
  }
  f.streak=f.status==="Producing"?Math.max(0,f.streak)+1:Math.min(0,f.streak)-1;
  if(f.streak===-6&&f.status.startsWith("Needs"))news(w,port,now,g+" stalled · "+f.status);
  if(prior.startsWith("Needs")&&f.status==="Producing"&&f.owner)news(w,port,now,g+" production resumed");
  if(!f.owner){
    const distressed=f.balance< -r.price*config.distress.lossMultiple;
    if(distressed&&!f.distressed)news(w,port,now,g+" plant seeks a buyer · discounted acquisition");
    f.distressed=distressed;
  }
  if(!f.owner&&f.streak>=12&&f.level<3&&f.balance>=r.price&&m[g].stock<m[g].target){
    f.balance-=r.price;f.level++;f.streak=0;news(w,port,now,g+" works expanded to level "+f.level);
  }
  if(!f.owner&&f.streak<=-12&&f.level>1){f.level--;f.streak=0;news(w,port,now,g+" production cut")}
}

const nearby:Table<[string,string][]>={};
function district(w:World,id:string,now:number,speed:number,byPort:Map<string,Site[]>){
  nearby[id]??=W.roadsFrom(id).map((road):[string,string]=>{
    const [a,b]=road.split("-");return [a===id?b:a,road];
  }).sort((a,b)=>C.roads[a[1]].minutes-C.roads[b[1]].minutes);
  const d=w.industry!,r=d.districts[id],t=C.towns[id],market=w.towns[id].market;
  const scale=Math.max(1,Math.round(Math.sqrt(r.population/200000)));
  // A finite shopping budget is shared between delivered contracts and local purchases.
  const budget=scale;
  const basket=[...new Set([...config.staples,...t.needs])];
  for(let i=0;i<r.spending;i++){
    let g=basket[(d.turn+i+id.length)%basket.length];
    if(market[g].stock<1&&config.staples.includes(g))g=config.staples.find(key=>market[key].stock>market[key].target*.35)??g;
    const m=market[g];
    if(m.stock<1)continue;
    m.stock--;r.fulfilled++;flow(w,"consumed",g,1);
  }
  if(d.turn%12===0){
    const sites=byPort.get(id)??[];
    const activity=sites.filter(f=>f.status==="Producing").length/Math.max(1,sites.length);
    const coverage=Math.min(1,r.fulfilled/(budget*12));
    const ratio=.65*coverage+.35*activity;
    const previous=r.trend;
    r.prosperity=Math.max(30,Math.min(150,Math.round(r.prosperity*.85+ratio*19)));
    r.population=Math.max(50000,Math.min(6000000,Math.round(r.population*(1+(ratio-.8)*.003))));
    r.trend=r.prosperity<86?"Recession":r.prosperity>=115?"Boom":"Stable";
    if(previous!==r.trend)news(w,id,now,r.trend+" · "+Math.round(100*coverage)+"% demand met · "+Math.round(activity*100)+"% active");
    r.fulfilled=0;
  }
  r.spending=budget;
  // Common carriers compete for surplus. Replenish actual production inputs first.
  const a=config.carrier,to="market:"+id;
  if(d.turn%a.interval!==id.length%a.interval)return;
  const inputs=(byPort.get(id)??[]).flatMap(f=>Object.keys(rules[f.good].inputs));
  const requests=[...new Set([...inputs,...basket])].filter(g=>market[g].stock<a.trigger&&!inbound(d,to,g));
  for(const g of requests.sort((u,v)=>market[u].stock-market[v].stock)){
    const lane=nearby[id].find(([p])=>{
      const stock=w.towns[p].market[g];
      return stock.stock>=Math.max(a.units+2,stock.target*a.exportRatio);
    });
    if(!lane)continue;
    const [supplier,road]=lane;
    const trip=W.startTrip(w,road,supplier,now,speed);
    w.towns[supplier].market[g].stock-=a.units;
    d.loads.push({from:"market:"+supplier,to,good:g,n:a.units,mode:"sea",trip,depart:now,due:trip.arriveAt});
    break;
  }
}
export function step(w:World,now:number,speed:number){
  const d=w.industry;if(!d)return;
  const moving:Load[]=[];
  for(const l of d.loads)if(l.due<=now)arrival(w,l,now);else moving.push(l);
  d.loads=moving;
  if(now<d.next)return;
  d.next=(d.turn?d.next:now)+config.period*minute/speed;d.turn++;
  const byPort=new Map<string,Site[]>();
  for(const f of Object.values(d.sites)){
    if(!byPort.has(f.port))byPort.set(f.port,[]);
    byPort.get(f.port)!.push(f);
  }
  for(const id of Object.keys(d.districts))district(w,id,now,speed,byPort);
  for(const l of d.lines){
    if(l.paused||d.loads.some(b=>b.line===l.id))continue;
    dispatch(w,now,speed,l);
  }
  for(const [id,f] of Object.entries(d.sites))operate(w,id,f,now,speed);
}
function available(d:Industry,c:Company,id:string){
  const [type,key]=id.split(":");
  if(type==="site")return d.sites[key]?.owner===c.id&&d.sites[key].shares===100;
  return ["depot","market","city"].includes(type)&&Object.hasOwn(d.districts,key);
}
export function command(w:World,c:Company,k:Cart,a:IndustrialAction,now:number){
  const d=w.industry,{port,op,id="",good:g="",amount=0,mode="",limit=0,keep=0,from="",to=""}=a;
  check(d&&typeof port==="string"&&Object.hasOwn(d.districts,port),"Unknown district.");
  const region=d.districts[port],m=w.towns[port].market;
  const p=c.industrial??={invested:0,tech:[],vehicles:{},floor:config.reserveCash} as Portfolio;
  const natural=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=1e9;
  const valid=(key:string,obj:object)=>typeof key==="string"&&Object.hasOwn(obj,key);
  const own=(f:Site)=>f?.owner===c.id&&f.shares===100;
  check(natural(amount)&&natural(keep)&&natural(limit),"Use whole positive quantities.");
  const pay=(price:number)=>expense(c,now,price,true);
  if(op==="release"){
    check(k.shuttle,"No shuttle assigned.");delete k.shuttle;return;
  }
  if(op==="shuttle"){
    const road=C.roads[port+"-"+to]?port+"-"+to:to+"-"+port;
    check(!k.shuttle&&!k.job&&!k.loop&&!k.driver&&!k.sealed&&!W.load(k)&&k.town===port,"Choose an empty manual ship at this port.");
    check(typeof to==="string"&&port!==to&&valid(to,C.towns)&&valid(road,C.roads)&&valid(g,rules)&&W.canCarry(k,g),"No suitable lane or hold.");
    check(!id||(valid(id,rules)&&W.canCarry(k,id)),"Choose a compatible return load.");
    check(limit>0&&limit<=k.capacity,"Invalid minimum load.");
    k.shuttle={home:port,to,road,good:g,back:id,limit,status:"Scheduled"};return;
  }
  if(op==="hub"){
    const hubs=p.hubs??={};
    check((hubs[port]??0)<config.hub.max,"Maximum depot size.");
    pay(config.hub.cost);add(hubs,port,1);return;
  }
  if(op==="floor"){p.floor=amount;return}
  if(op==="tech"){
    check(valid(id,config.research)&&!p.tech.includes(id),"Unknown or completed research.");
    pay(config.research[id].cost);p.tech.push(id);return;
  }
  if(op==="vehicle"){
    check(valid(mode,config.modes),"Unknown vehicle.");
    pay(config.modes[mode].price);add(p.vehicles,mode,1);return;
  }
  if(op==="line"){
    check([from,to].every(v=>typeof v==="string"&&/^(site|depot|market|city):[a-zA-Z0-9_]+$/.test(v)&&available(d,c,v)),"Choose accessible endpoints.");
    const src=portOf(d,from),dst=portOf(d,to);
    check(src===port&&from!==to&&!from.startsWith("city:")&&valid(g,rules)&&valid(mode,config.modes),"Invalid freight service.");
    check(src===dst||config.corridors.some(r=>r.includes(src)&&r.includes(dst)),"No land corridor.");
    check(mode!=="barge"||(src===dst&&config.rivers.includes(src)),"No navigable river.");
    if(to.startsWith("site:"))check(valid(g,rules[d.sites[to.slice(5)].good].inputs),"That plant cannot use this input.");
    if(to.startsWith("city:"))check([...config.staples,...C.towns[dst].needs].includes(g),"No retail demand.");
    check(limit>0&&limit<=config.modes[mode].capacity,"Invalid load limit.");
    check((p.vehicles[mode]??0)>d.lines.filter(l=>l.owner===c.id&&l.mode===mode).length,"Buy another vehicle first.");
    d.lines.push({ceiling:amount,id:d.serial++,owner:c.id,mode,from,to,good:g,keep,limit,total:0,cost:0,paused:false,status:"Scheduled"});
    return;
  }
  if(["toggle","remove","first"].includes(op)){
    const index=d.lines.findIndex(l=>l.id===amount&&l.owner===c.id);
    check(index>=0,"Unknown line.");
    const l=d.lines[index];
    if(op==="toggle")l.paused=!l.paused;
    else if(op==="first"){d.lines.splice(index,1);d.lines.unshift(l)}
    else{check(!d.loads.some(b=>b.line===l.id),"Wait for the current load.");d.lines.splice(index,1)}
    return;
  }

  if(op==="load"||op==="unload"){
    check(k.town===port&&!k.shuttle&&!k.loop&&!k.driver&&!k.job&&!k.sealed&&valid(g,rules)&&amount>0,"Use a free ship docked here.");
    const loading=op==="load";
    if(loading)check(W.canCarry(k,g)&&(region.depot[g]??0)>=amount&&W.load(k)+amount<=k.capacity,"Check hold and depot.");
    else check(k.cargo[g]>=amount&&sum(region.depot)+inbound(d,"depot:"+port)+amount<=capacity(c,port),"Check cargo and storage.");
    if(k.costs)delete k.costs[g];
    if(k.origins)delete k.origins[g];
    add(k.cargo,g,loading?amount:-amount);add(region.depot,g,loading?-amount:amount);
    return;
  }
  if(op==="build"){
    check(valid(g,rules)&&rules[g].kind==="Factory","Select a processing industry.");
    check(Object.values(d.sites).filter(f=>f.port===port&&f.built).length<config.plots,"No industrial plots left.");
    for(const [key,n] of Object.entries(config.construction))check(m[key].stock>=n,"Local construction supplies missing.");
    pay(rules[g].price);
    for(const [key,n] of Object.entries(config.construction)){m[key].stock-=n;flow(w,"building",key,n)}
    d.sites[port+"_new"+d.serial++]={...plant(port,g,now),paid:rules[g].price,owner:c.id,shares:100,built:true};
    news(w,port,now,g+" plant commissioned");return;
  }
  const f=d.sites[id];
  check(valid(id,d.sites)&&f.port===port,"Unknown plant.");
  const r=rules[f.good];
  if(op==="sellStake"){
    check(f.owner===c.id&&f.paid,"No stake in this site.");
    check(!d.lines.some(l=>l.from==="site:"+id||l.to==="site:"+id),"Retire the site's freight lines first.");
    const refund=Math.floor(f.paid*config.distress.exitFraction);
    p.invested-=f.paid;
    c.coins+=refund;record(c,null,now,{investment:-refund});
    f.shares=0;f.paid=0;delete f.owner;
    f.paused=false;f.buy=f.sell=true;f.keep=0;f.profitable=false;f.threshold=12;f.mode="truck";
    for(const l of d.loads)if(l.site===id)delete l.owner;
    news(w,port,now,gName(f)+" sold to a local operator");return;
  }
  if(op==="stake"||op==="buy"){
    check(!f.owner||f.owner===c.id,"Another company holds this site.");
    const shares=op==="buy"?100-f.shares:25;
    check(shares>0&&shares+f.shares<=100,"Already owned.");
    const price=Math.ceil(r.price*f.level*shares/100*(f.distressed?1-config.distress.discount:1));
    pay(price);f.paid=(f.paid??0)+price;
    f.owner=c.id;f.shares+=shares;
    news(w,port,now,gName(f)+" · "+f.shares+"% acquired");return;
  }
  check(own(f),"Full ownership required.");
  if(op==="upgrade"){
    check(f.level<4,"Maximum capacity.");const price=Math.round(r.price*f.level*.4);pay(price);f.paid=(f.paid??0)+price;f.level++;return;
  }
  if(op==="pause"){f.paused=!f.paused;return}
  if(op==="policy"){
    check(valid(mode,config.modes)&&(mode!=="barge"||config.rivers.includes(port))&&keep<=capacity(c)&&limit<=capacity(c)&&amount<=7,"Invalid policy.");
    f.mode=mode;f.threshold=limit;f.keep=keep;f.buy=!!(amount&1);f.sell=!!(amount&2);f.profitable=!!(amount&4);return;
  }
  throw new W.ActionError("Unknown industry action.");
}
function gName(f:Site){return C.goods[f.good].name+" "+rules[f.good].kind.toLowerCase()}
export function overview(w:World,c:Company){
  const d=w.industry;if(!d)return;
  const ports:Table<{count:number;owned:number;short:string[]}>={};
  for(const s of Object.values(d.sites)){
    const info=ports[s.port]??={count:0,owned:0,short:[]};
    info.count++;
    if(s.owner===c.id)info.owned++;
    if(s.status.startsWith("Needs"))info.short.push(s.status.slice(6));
  }
  return {ports,feeders:d.loads.flatMap(l=>l.trip?[l.trip]:[])};
}
export function snapshot(w:World,c:Company,port:string){
  const d=w.industry;if(!d||!Object.hasOwn(d.districts,port))return null;
  const nearby=config.corridors.filter(pair=>pair.includes(port)).flat().filter(id=>id!==port);
  const own=Object.entries(d.sites).filter(([,f])=>f.owner===c.id);
  const sites=Object.fromEntries(Object.entries(d.sites).filter(([,f])=>f.port===port||f.owner===c.id&&nearby.includes(f.port)));
  const loads=d.loads.filter(l=>l.owner===c.id||portOf(d,l.from)===port||portOf(d,l.to)===port);
  const lines=d.lines.filter(l=>l.owner===c.id);
  return {port,nearby,sites,loads,lines,region:d.districts[port],now:w.lastTick,news:d.news,capacity:capacity(c,port),
    portfolio:own.map(([id,f])=>({id,port:f.port,good:f.good,shares:f.shares,status:f.status,balance:f.balance})),
    audit:audit(w)};
}

export type Shuttle={home:string;to:string;road:string;good:string;back:string;limit:number;status:string};
export function sail(w:World,c:Company,k:Cart,now:number,speed:number){
  const s=k.shuttle!,d=w.industry!,port=k.town!,stock=d.districts[port].depot;
  const home=port===s.home,dest=home?s.to:s.home,good=home?s.good:s.back;
  if(W.load(k)){
    if(W.load(k)+sum(stock)+inbound(d,"depot:"+port)>capacity(c,port)){s.status="Unload depot full";return}
    for(const [g,n] of Object.entries(k.cargo))if(n){
      add(stock,g,n);k.cargo[g]=0;if(k.costs)delete k.costs[g];if(k.origins)delete k.origins[g];
    }
  }
  const available=capacity(c,dest)-sum(d.districts[dest].depot)-inbound(d,"depot:"+dest);
  const qty=good?Math.min(stock[good]??0,k.capacity,available):0;
  if(good&&qty<(home?s.limit:1)){s.status=available<=0?"Receiving depot full":"Waiting for "+good;return}
  const rate=W.driverWage(w,s.road,now,speed);
  if(c.coins<c.industrial!.floor+W.fuelCost(k,s.road)+(C.roads[s.road].toll??0)+rate){s.status="Cash reserve";return}
  if(qty){add(stock,good,-qty);k.cargo[good]=qty}
  W.execute(w,c,{type:"send",cartId:k.id,roads:[s.road]},now,speed);
  expense(c,now,rate);s.status="Sailing";
}
