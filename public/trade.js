import {usd,usdShort} from "./company.js";

export function producers(C,task){
  const to=task.port;
  const km=id=>C.roads[id+"-"+to]?.km??C.roads[to+"-"+id]?.km??Infinity;
  return Object.keys(C.towns).filter(id=>id!==to&&C.towns[id].makes.includes(task.good))
    .sort((a,b)=>km(a)-km(b));
}

export function relationship(st,C,id){
  const rules=C.pack.rules.trade, x=st.company.progress;
  const units=x.imports?.[id]??0;
  const index=rules.levels.findLastIndex(l=>l.units<=units);
  return {units,index,current:rules.levels[index],next:rules.levels[index+1]};
}

export function intelligence({st,C,id,k,act,el,button}){
  if(!st.company.progress)return "";
  const t=C.pack.rules.trade,x=st.company.progress,area=C.towns[id].area;
  const {units,index,current,next}=relationship(st,C,id);
  const local=index>=t.liveLevel,office=x.offices?.includes(area);
  const order=(type,text,cost)=>button(text+" · "+usd(cost),()=>act({type,port:id,cartId:k.id}),{disabled:st.company.coins<cost});
  return el("section",{className:"relations"},
    el("div",{className:"spread"},el("strong",{},current.name+" · "+index+"/"+(t.levels.length-1)),"+"+current.premium+"% imports"),
    next?el("progress",{value:units,max:next.units,ariaLabel:"Imports toward "+next.name}):"",
    next?(next.units-units)+" more imported units for "+next.name+" · +"+next.premium+"%"+
      (index+1===t.officeLevel?" and office access":"")+(index+1===t.liveLevel?" and live prices":""):units+" imported units",
    el("div",{className:"muted"},area+(office?" · Office online":local?" · Live local agent":"")),
    !st.here[id]?order("report","Fresh report",t.reportCost):"",
    office?"":index>=t.officeLevel?el("div",{},order("office","Open regional office",t.officeCost),
      el("div",{className:"muted"},"Permanent live prices for every port in "+area+".")):
      el("div",{className:"muted"},"Regional office available at "+t.levels[t.officeLevel].name+"."));
}

export function estimate(st,C,d){
  const {to,good,gross,minutes}=d,t=C.pack.rules.trade;
  const q=st.here[to]??st.company.known[to],u=t.uncertainty;
  const age=st.here[to]?0:Math.max(0,(st.now-q.at)*st.speed/60000);
  const rivals=st.traders.filter(r=>r.trip?.to===to&&r.trip.arriveAt<=st.now+minutes*60000/st.speed).length;
  const width=Math.min(u.maximum,u.base+(age+minutes)/u.ageMinutes+u.rival*rivals);
  const port=C.pack.ports[to],x=st.company.progress;
  const rel=relationship(st,C,to);
  const expertise=Object.entries(C.pack.campaigns).reduce((n,[id,r])=>n+
    (r.expertise===good&&r.missions.every(m=>x.missions[id]?.done.includes(m.id))?r.value:0),0);
  const bonus=rel.current.premium+(port?.input===good?port.premium:0)+(x.benefits.freight??0)+expertise;
  const margin=d.gain===null?null:d.gain+Math.round(gross*bonus/100);
  const spread=Math.ceil(gross*width/100);
  return {rel,rivals,bonus,age,width,margin,low:margin-spread,high:margin+spread,
    range:margin===null?"Cost unknown":usdShort(margin-spread)+" to "+usdShort(margin+spread)};
}

export function assistant({st,C,k,deals,mission,el,button,open,clock,switchView,canCarry}){
  const t=C.pack.rules.trade,visited=st.company.career.visits;
  const note=(...parts)=>el("div",{className:"muted"},...parts);
  const link=id=>button(C.towns[id].name,()=>open(id),{className:"link town-link"});
  const rows=[],used=new Set();
  const options=deals.filter(d=>d.held||st.company.coins>=d.cost+d.fee)
    .map(d=>({...d,...estimate(st,C,d)}));
  if(mission){
    const {port,good,remaining,reward}=mission;
    const source=good&&producers(C,mission);
    const returnGood=Object.keys(C.goods).filter(g=>canCarry(k,g)&&C.towns[port].makes.includes(g))
      .map(g=>({g,spread:(st.here[k.town]?.sell[g]??0)-(st.here[port]??st.company.known[port])?.buy[g]}))
      .filter(o=>o.spread>0).sort((a,b)=>b.spread-a.spread)[0];
    rows.push(el("article",{className:"brief mission"},el("strong",{},"◆ "+mission.name+" · "+usd(reward)),
      el("div",{},good?"Sell "+remaining+" imported "+good+" in ":"Dock in ",link(port)),
      good&&!canCarry(k,good)?note("Switch to a compatible vessel."):good&&k.cargo[good]?
      note(k.town===port&&(!k.origins?.[good]||k.origins[good]===port)?"Buy outside the destination for credit.":k.cargo[good]+" aboard · sell after arrival for credit."):
      good?el("div",{},"Producers · ",...source.slice(0,3).flatMap(id=>[link(id)," "]),button("Cargo",()=>switchView("market"))):"",
      returnGood&&port!==k.town?note("Return lead · "+returnGood.g+" shows a "+usd(returnGood.spread)+" unit spread before costs."):""));
  }
  for(const [key,label] of Object.entries(t.priorities)){
    if(used.size>=t.cards)break;
    const candidates=options.filter(d=>!used.has(d.to)&&(key==="mission"||d.held||d.margin>0)&&({
      mission:d.to===mission?.port&&(!mission.good||mission.good===d.good),
      aboard:d.held,partner:d.rel.next&&d.rel.units+d.qty-d.spoiled>=d.rel.next.units,
      discovery:!visited[d.to],demand:C.towns[d.to].needs.includes(d.good),
      safe:d.low>0&&d.margin!==null,profit:d.margin>0
    })[key]);
    const d=candidates.sort((a,b)=>key==="safe"?a.risk-b.risk||a.width-b.width:b.margin-a.margin)[0];
    if(!d)continue;
    used.add(d.to);
    const town=C.towns[d.to],next=d.rel.next;
    rows.push(el("article",{className:"brief"},
      el("div",{className:"spread"},el("strong",{},label),clock(d.minutes*60000/st.speed)+" · "+Math.round(d.risk*100)+"% risk"),
      el("h3",{},d.qty+" "+C.goods[d.good].name+" → ",link(d.to)),
      el("div",{},d.margin===null?d.range:"Est. "+d.range,d.bonus?" · +"+d.bonus+"% imports":""),
      note(d.held?"Aboard":usd(d.cost)+" to buy"," · "+usd(d.fee)+" passage"),
      note(st.here[d.to]?"Live prices":Math.floor(d.age)+" game min old",d.rivals?" · "+d.rivals+(d.rivals===1?" rival":" rivals")+" due first":"",d.spoiled?" · "+d.spoiled+" spoil":""),
      note(!visited[d.to]?"New port · "+(C.pack.rules.discovery.every-Object.keys(visited).length%C.pack.rules.discovery.every)+" discoveries to "+usd(C.pack.rules.discovery.reward):next?next.units-d.rel.units+" imports to "+next.name:d.rel.current.name,
        town.makes.length?" · Exports "+town.makes.slice(0,2).join(", "):""),
      button("Review voyage",()=>open(d.to,d.good))));
  }
  if(!used.size)rows.push(note("No available loads. Select a port to buy a report or check hold space and cash."));
  return [el("details",{},el("summary",{},"How estimates work"),
    note("Margins include import perks. Older prices, travel time and rival arrivals widen the range. Accidents and mission rewards are separate. A rival may bring different cargo.")),...rows];
}
