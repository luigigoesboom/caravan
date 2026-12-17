import type {Content,ShipType} from "./content.ts";

type Table<T>=Record<string,T>;
type Bundle=Table<number>;
type Perk={effect:string;value:number};
type Unlock={era:string;name:string};
export type Mission={id:string;name:string;port:string;good?:string;qty:number;reward:number};
export interface IndustryConfig {
  startEmpty:string[];carrier:{interval:number;trigger:number;units:number;exportRatio:number};agriculture:Table<number>;staples:string[];
  distress:{lossMultiple:number;discount:number;exitFraction:number};hub:{cost:number;space:number;max:number};
  period:number;capacity:number;construction:Bundle;plots:number;mineralReserve:number;reserveCash:number;shareCost:number;retailPremium:number;
  population:Table<number>;modes:Table<{name:string;capacity:number;minutes:number;cost:number;price:number}>;
  research:Table<{name:string;cost:number;value:number}>;
  farms:string[];mines:string[];extras:Table<Bundle>;additionalSources:Table<string[]>;
  cities:Table<string>;rivers:string[];corridors:string[][];
}
export interface Pack {
  industry:IndustryConfig;
  goods:Table<{name:string;price:number;source:string;market:string;group:string;life?:number;requires?:string}>;
  ships:Table<ShipType & Unlock & {groups:string[];preservation?:number}>;
  ports:Table<{name:string;output:string;input:string;premium:number}>;
  recipes:Table<{port:string;inputs:Bundle;output:string;units:number;minutes:number;era:string;price:number;dividend:number}>;
  technologies:Table<Unlock & Perk & {cost:number;minutes:number;after?:string}>;
  campaigns:Table<Unlock & {brief?:string;expertise:string;value:number;missions:Mission[]}>;
  encounters:Table<Perk & {name:string;choice:string;minutes:number;cost:number}>;
  eras:Table<{name:string;value:number;description:string}>;
  projects:Table<Unlock & Perk & {port:string;items:Bundle;cost:number}>;
  rules:{trade:{
    levels:{units:number;name:string;premium:number}[];
    reportCost:number;officeCost:number;officeLevel:number;liveLevel:number;
    symbols:Table<string>;shortage:number;surplus:number;busy:number;cards:number;priorities:Table<string>;
    uncertainty:{base:number;ageMinutes:number;rival:number;maximum:number};
  };charter:{rates:number[];sharedPercent:number};baseGroups:Table<string[]>;extend:Table<string[]>;auction:{minutes:number;discount:number[]};
    encounter:{chance:number;cooldown:number};discovery:{every:number;reward:number};projectInstallment:number};
}

export function install(c:Content,read:(file:string)=>unknown) {
  const keys=(["industry","goods","ships","ports","recipes","technologies","campaigns","encounters","eras","projects","rules"] as const);
  const p=Object.fromEntries(keys.map(k=>[k,read("expansion/"+k+".json")])) as unknown as Pack;
  const check=(ok:unknown,where:string)=>{if(!ok) throw Error("Invalid expansion entry: "+where)};
  const positive=(n:number)=>Number.isFinite(n)&&n>0;
  const whole=(n:number)=>positive(n)&&Number.isSafeInteger(n);
  for(const key of keys) {
    check(Object.keys(p[key]).length,key);
    for(const id of Object.keys(p[key])) check(/^[a-zA-Z][a-zA-Z0-9_]*$/.test(id)&&!(id in Object.prototype),key+"."+id);
  }
  const port=(id:string)=>check(Object.hasOwn(c.towns,id),"port "+id);
  const good=(id:string)=>check(Object.hasOwn(c.goods,id),"commodity "+id);
  const bundle=(items:Bundle,id:string)=>{
    check(Object.keys(items).length,id);
    for(const [g,n] of Object.entries(items)) {good(g);check(whole(n),id+"."+g);}
  };
  const groups=structuredClone(p.rules.baseGroups);
  for(const [id,g] of Object.entries(p.goods)) {
    check(!(id in c.goods)&&whole(g.price)&&g.name&&g.group&&(!g.life||positive(g.life)),id);
    if(g.requires) check(Object.hasOwn(p.technologies,g.requires),id+" certificate");
    port(g.source);port(g.market);
    c.goods[id]={name:g.name,price:g.price,color:g.life?"#7ecfee":"#e6b570",icon:""};
    (groups[g.group]??=[]).push(id);
    c.towns[g.source].makes.push(id);
    c.towns[g.market].needs.push(id);
  }
  const cargo=(names:string[])=>names.flatMap(n=>{check(Object.hasOwn(groups,n),"hold "+n);return groups[n]});
  for(const [id,names] of Object.entries(p.rules.extend)) {
    const t=c.shipTypes![id];
    check(t,"ship "+id);
    t.cargo=[...new Set([...(t.cargo??[]),...cargo(names)])];
  }
  for(const [id,t] of Object.entries(p.ships)) {
    check(!(id in c.shipTypes!)&&whole(t.price)&&whole(t.capacity)&&positive(t.speed)&&positive(t.fuelPerKm),id);
    c.shipTypes![id]={...t,cargo:[...new Set(cargo(t.groups))]};
  }
  let threshold=-1;
  for(const e of Object.values(p.eras)) {
    check(Number.isSafeInteger(e.value)&&e.value>threshold,e.name);threshold=e.value;
  }
  check(Object.values(p.eras)[0].value===0,"first era");
  for(const table of [p.technologies,p.projects,p.campaigns,p.ships,p.recipes])
    for(const [id,r] of Object.entries(table)) check(Object.hasOwn(p.eras,r.era),id+" era");
  for(const [id,r] of Object.entries(p.ports)) {
    port(id);good(r.output);good(r.input);check(positive(r.premium),id);
    const t=c.towns[id];
    if(!t.makes.includes(r.output)) t.makes.push(r.output);
    if(!t.needs.includes(r.input)) t.needs.push(r.input);
  }
  for(const [id,r] of Object.entries(p.recipes)) {
    port(r.port);good(r.output);bundle(r.inputs,id);
    check(whole(r.units)&&whole(r.price)&&whole(r.dividend)&&positive(r.minutes),id);
    const t=c.towns[r.port];
    for(const g of Object.keys(r.inputs)) if(!t.needs.includes(g)) t.needs.push(g);
  }
  for(const [id,r] of Object.entries(p.campaigns)) {
    good(r.expertise);const seen=new Set();
    check(positive(r.value)&&r.missions.length,id);
    for(const m of r.missions) {
      port(m.port);if(m.good) good(m.good);
      check(m.id&&!seen.has(m.id)&&whole(m.qty)&&whole(m.reward)&&m.name,id+"."+m.id);
      seen.add(m.id);
    }
  }
  for(const [id,r] of Object.entries(p.projects)) {port(r.port);bundle(r.items,id);}
  for(const [id,r] of Object.entries({...p.projects,...p.technologies}))
    check(["fuel","yard","preserve","freight","industry","science","hazmat"].includes(r.effect)&&positive(r.value)&&whole(r.cost),id);
  for(const [id,r] of Object.entries(p.technologies)) {
    check(positive(r.minutes),id);
    const seen=new Set([id]);
    for(let key=r.after;key;key=p.technologies[key].after) {
      check(!seen.has(key)&&Object.hasOwn(p.technologies,key),id+" prerequisite "+key);seen.add(key);
    }
  }
  for(const [id,r] of Object.entries(p.encounters))
    check(["chart","research","reputation"].includes(r.effect)&&whole(r.cost)&&positive(r.minutes)&&whole(r.value),id);
  const d=p.industry;
  for(const id of [...Object.keys(d.cities),...d.rivers,...d.corridors.flat()])port(id);
  for(const g of [...d.farms,...d.mines,...d.staples,...d.startEmpty])good(g);
  check(whole(d.carrier.interval)&&whole(d.carrier.trigger)&&whole(d.carrier.units)&&positive(d.carrier.exportRatio)
    && d.staples.length&&Object.values(d.agriculture).every(positive),"carrier and season");
  for(const [g,ids] of Object.entries(d.additionalSources)){
    good(g);
    for(const id of ids){port(id);if(!c.towns[id].makes.includes(g))c.towns[id].makes.push(g);}
  }
  bundle(d.construction,"construction");
  check(positive(d.distress.lossMultiple)&&positive(d.distress.discount)&&d.distress.discount<1
    && positive(d.distress.exitFraction)&&d.distress.exitFraction<1&&Object.values(d.hub).every(whole),"site terms");
  for(const [g,inputs] of Object.entries(d.extras)){good(g);bundle(inputs,g)}
  const reachable=new Set([...d.farms,...d.mines]);
  const chains=[...Object.entries(d.extras),...Object.values(p.recipes).map(r=>[r.output,r.inputs] as const)];
  for(let i=0;i<chains.length;i++)for(const [g,inputs] of chains)
    if(Object.keys(inputs).every(k=>reachable.has(k)))reachable.add(g);
  for(const g of Object.keys(c.goods))check(reachable.has(g),"no physical source for "+g);
  for(const r of Object.values(d.modes))check([r.minutes,r.capacity,r.cost,r.price].every(whole),"land service");
  for(const r of Object.values(d.research))check(whole(r.cost)&&positive(r.value)&&r.value<100,"industrial research");
  check([d.period,d.capacity,d.plots,d.mineralReserve,d.reserveCash,...Object.values(d.population)].every(whole)
    && positive(d.retailPremium)&&d.shareCost===.25&&d.modes.truck&&d.corridors.every(a=>a.length===2&&a[0]!==a[1]),"industry");
  const rules=p.rules;
  const t=rules.trade;
  check(Object.values(t.symbols).every(icon=>typeof icon==="string"&&icon.length>0),"industry symbols");
  check(t.levels[0]?.units===0 && t.levels.every((l,i)=>l.name && Number.isSafeInteger(l.units)
    && (!i||l.units>t.levels[i-1].units) && l.premium>=0 && l.premium<=100),"trade levels");
  check(whole(t.reportCost)&&whole(t.officeCost)&&whole(t.officeLevel)&&whole(t.liveLevel)
    && t.levels[t.officeLevel] && t.levels[t.liveLevel] && positive(t.shortage)&&t.shortage<1
    && t.surplus>1 && whole(t.busy)&&whole(t.cards)&&Object.keys(t.priorities).length
    && Object.keys(t.priorities).every(k=>["mission","aboard","partner","discovery","demand","safe","profit"].includes(k))
    && Object.values(t.uncertainty).every(positive)&&t.uncertainty.maximum<=100,"trade");
  const {rates,sharedPercent}=rules.charter;
  check(rates[0]===100 && rates.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100)
    && whole(sharedPercent)&&sharedPercent<=100,"charter rates");
  check(positive(rules.auction.minutes)&&rules.auction.discount.length&&rules.auction.discount.every(v=>v>0&&v<100)
    && whole(rules.discovery.every)&&whole(rules.discovery.reward)&&whole(rules.projectInstallment)
    && positive(rules.encounter.cooldown)&&rules.encounter.chance>=0&&rules.encounter.chance<=1,"rules");
  c.pack=p;
}
