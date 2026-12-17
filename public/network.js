import {usd,usdShort} from "./company.js";

export function networkUI({el,button,act,switchView,book,townName,openTownPanel,clock,request,render,routeSummary}) {
  const title=text=>el("h2",{className:"sub"},text);
  const note=(...parts)=>el("div",{className:"muted"},...parts);
  const group=(...parts)=>el("section",{className:"voyage"},...parts);
  const spread=(...parts)=>el("div",{className:"spread"},...parts.map(part=>typeof part==="string"?el("span",{},part):part));
  const link=id=>button(townName(id),()=>openTownPanel(id),{className:"link town-link"});
  const eta=arrive=>el("span",{className:"eta",dataset:{arrive}});
  const action=(label,fn,disabled=false)=>button(label,fn,{className:"primary",disabled});
  const go=(label,view)=>button(label,()=>switchView(view));
  const progress=(value,max,label)=>el("progress",{value,max,ariaLabel:label});
  const empty=k=>!Object.values(k.cargo).some(Boolean);
  const draft=new Map();
  function field(key,label,value,type="number") {
    const input=el("input",{type,min:"0",value:draft.get(key)??value,
      oninput:e=>draft.set(key,e.target.value)});
    return {node:el("label",{},label,input),read:()=>Number(input.value)};
  }

  function active(st,k,compact=false) {
    const j=k.job;
    const charter=j.kind==="Charter";
    return group(spread(el("strong",{},j.kind+" · "+j.qty+" "+j.good),usd(j.reward)),
      link(j.from)," → ",link(j.to),
      charter ? note("Client cargo · paid automatically on arrival") :
        note(j.delivered+" delivered · "+j.loaded+" aboard · Buy at ",
          j.kind==="Procurement"?"any port":townName(j.from),", then sell at ",townName(j.to),"."),
      note(st.now>j.due?"Late · cancels in ":"Due in ",eta(st.now>j.due?j.due+j.duration:j.due)),
      charter?"":compact?go("Manage job","contracts"):el("div",{className:"row"},go("Trade","market"),
        button("Cancel · lose "+usd(j.bond)+" & 1 rep",()=>act({type:"drop",cartId:k.id}))));
  }

  function summary(st,k,panel) {
    const a=st.campaign,p=st.company.career;
    panel.replaceChildren(spread(title(a.title),p.rep+" rep"),
      k.job?active(st,k,true):spread(note((a.board[k.id]?.length??0)+" offers · "+p.laps+" laps"),
        go("Contracts","contracts"),go("Plan route","routes")));
  }

  function contracts(st,C,k) {
    const a=st.campaign,c=st.company,count=c.carts.filter(t=>t.job).length;
    book.replaceChildren(spread(title("Contract board"),count+" / "+a.slots+" active"));
    if (a.tutorial) {
      book.append(note("Finish two introductory deliveries to open the board. Existing part-filled orders can still be completed."),go("View delivery","market"));
      return;
    }
    if (k.job) book.append(active(st,k));
    for (const other of c.carts.filter(t=>t.job && t!==k))
      book.append(note(other.name+" · "+other.job.kind+" → ",link(other.job.to)));
    if (k.job) return;
    if (!k.town || k.loop || k.driver) return book.append(note("Choose a manual ship in port."));
    book.append(note("Offers rotate every 30 game minutes. Earn the fee plus market proceeds on delivery. Late jobs pay 40% and lose the bond and 1 rep. Jobs expire after twice the time limit."),
      !empty(k)?note("With cargo aboard you can take a shared charter. Other jobs require an empty hold."):"");
    for (const j of a.board[k.id]) {
      const hire=j.kind==="Charter";
      const trips=Math.ceil(j.qty/k.capacity);
      const shared=hire&&!empty(k);
      const room=k.capacity-j.qty;
      const reward=shared?j.sharedReward:j.reward;
      const net=hire?reward-j.fee:reward+j.proceeds-j.purchase-j.fee*(2*trips-1);
      const fees=j.fee;
      book.append(group(spread(el("strong",{},j.kind+" · "+j.qty+" "+j.good),
        el("strong",{className:"made"},"+"+usd(reward))),
        link(j.from)," → ",link(j.to),
        note(hire?"Client supplies cargo. Departs immediately.":j.kind==="Procurement"?"Source anywhere after accepting.":j.kind==="Supply"?"Multiple trips allowed.":"Buy here after accepting."),
        hire?note("Fleet charter rate "+j.charterRate+"% · "+(j.charterRate===100?"+1 rep":"No rep")+". Repeat charters reduce commission. Deliver another contract type on time to reset."):"",
        hire&&room>0?note("Empty hold nets "+usd(j.reward-fees)+". Bring up to "+room+" units of your own for "+usd(j.sharedReward-fees)+" plus your trading profit or loss. Sell them yourself on arrival."):"",
        hire&&room>0&&!shared?go("Choose cargo","market"):"",
        note(routeSummary(j.from,[j.road],k)),
        hire?"":note("Broker quote · load "+usdShort(j.purchase)+" · sale "+usdShort(j.proceeds)),
        spread(note(trips+" outbound · prices may move"),el("strong",{className:net>0?"made":"loss"},"Est. "+usd(net))),
        note("Deliver in "+clock(j.duration)+" · Bond "+usd(j.bond)),
        spread(action(shared?"Share hold & sail":hire?"Charter & sail":"Accept",()=>act({type:"take",cartId:k.id,id:j.id,reward,shared}),
          (!hire&&!empty(k))||count>=a.slots||c.coins<j.bond+(hire?fees:0)||(hire&&Object.values(k.cargo).reduce((a,b)=>a+b,0)>room)),
          note(j.rival?j.rival+" bidding · ":"Closes ",eta(j.expires)))));
    }
  }

  function repeatLock(st,stops) {
    const p=st.company.career;
    const rep=(stops.length===3?40:20)-p.rep, ports=8-st.campaign.surveyed;
    const missing=[];
    if (rep>0) missing.push(rep+" more reputation");
    if (ports>0) missing.push(ports+" new port"+(ports===1?"":"s"));
    if (!p.laps) missing.push("one completed trial");
    return missing.length ? note("Repeat unlocks with "+missing.join(" and ")+".") : "";
  }

  function running(st,k) {
    const d=k.loop;
    const profit=(st.company.accounts?.carts[k.id]?.profit??0)-d.baseline;
    const unlocked=d.stops.length===3?st.campaign.triangle:st.campaign.auto;
    return group(title(d.repeat?"Automatic circuit":"Single circuit"),
      el("strong",{},[...d.stops,d.stops[0]].map(townName).join(" → ")),
      note(d.legs+" legs · Current lap "+usd(profit)),
      note("Since dispatch "+usd((st.company.accounts?.carts[k.id]?.profit??0)-d.initial)),
      note("Reserve "+usd(d.reserve)+" · Target "+usd(d.target)),
      k.trip?note("Next · ",link(k.trip.to)," in ",eta(k.trip.arriveAt)):"",
      d.wait?note("Standby · "+d.wait+" · retry in ",eta(d.retry)):"",
      el("div",{className:"row"},d.wait?button("Retry",()=>act({type:"retryLoop",cartId:k.id})):"",
        button(d.repeat?"Stop after lap":"Repeat circuit",()=>act({type:"repeat",cartId:k.id,enabled:!d.repeat}),
          {disabled:!d.repeat&&!unlocked}),
        button("Take manual control",()=>act({type:"endLoop",cartId:k.id}))),
      d.repeat?"":repeatLock(st,d.stops),
      note("Taking control leaves cargo aboard and completes the current leg."));
  }

  let cache;
  async function fetchPlans(key,k,via=[]) {
    const entry=cache={key};
    const result=await request("/api/circuits?ship="+k.id+via.map(id=>"&via="+encodeURIComponent(id)).join(""));
    if (entry!==cache) return;
    entry.list=result?.[0]?result[1]:[];
    render();
  }

  function routes(st,C,k) {
    const a=st.campaign,p=st.company.career;
    book.replaceChildren(spread(title("Circuit planner"),p.laps+" laps"),
      note("Trials · 4 rep. Automatic round trips · 20 rep, one trial and eight ports. Triangles · 40 rep."),
      note(p.rep+" rep · "+a.surveyed+" ports visited"));
    const services=st.company.carts.filter(t=>t.loop);
    if (services.length) {
      const net=services.reduce((sum,t)=>sum+(st.company.accounts?.carts[t.id]?.profit??0)-t.loop.initial,0);
      book.append(group(spread(title("Active circuits"),usd(net)+" net"),
        ...services.map(t=>spread(t.name,t.loop.wait?"Standby":t.loop.legs+" legs",
          usd((st.company.accounts?.carts[t.id]?.profit??0)-t.loop.initial)))));
    }
    if (k.loop) return book.append(running(st,k));
    if (k.driver || !k.town || !empty(k) || k.job)
      return book.append(note("Choose a manual ship in port with an empty hold and no active job."),go("Manage ship","market"));
    const key=[k.id,k.town,k.capacity,k.engine,k.cover,st.company.accounts?.total.trips,st.crises?.map(e=>e.until).join()].join(":");
    if (cache?.key!==key) fetchPlans(key,k);
    if (!cache.list) return book.append(note("Comparing surveyed ports…"));
    const reserve=field("reserve","Cash reserve ($)",20000);
    const target=field("target","Min. lap profit ($)",1000);
    const ports=Object.keys(st.company.known).filter(id=>id!==k.town && st.company.known[id].stock)
      .sort((a,b)=>townName(a).localeCompare(townName(b)));
    function stop(label,optional) {
      const field=el("select",{ariaLabel:label,onchange:e=>draft.set(key+label,e.target.value)},
        ...(optional?[el("option",{value:""},"Direct return")]:[]),
        ...ports.map(id=>el("option",{value:id},townName(id))));
      field.value=draft.get(key+label)??field.value;
      return field;
    }
    const first=stop("First port",false),second=stop("Second port",true);
    book.append(group(title("From "+townName(k.town)),first,second,
      el("div",{className:"row"},button("Quote circuit",()=>fetchPlans(key,k,[first.value,second.value].filter(Boolean))),
        button("Best routes",()=>fetchPlans(key,k))),
      reserve.node,target.node,
      note("Estimates include risk, crew and running costs at reported prices. Each leg sells on arrival and selects a fresh load. Trials finish even if prices fall. Automatic routes retry every five game minutes below target. Both respect your reserve."),
      note("Reserve and target are checked at dispatch. Estimates use the full cash balance.")));
    if (!cache.list.length) book.append(note("Choose different surveyed ports or visit more markets."));
    for (const plan of cache.list) {
      const start=repeat=>act({type:"circuit",cartId:k.id,stops:plan.stops,repeat,reserve:reserve.read(),target:target.read()});
      const unlocked=plan.stops.length===2?a.auto:a.triangle;
      book.append(group(spread(el("strong",{},plan.stops.slice(1).map(townName).join(" → ")+" → "+townName(k.town)),
        el("strong",{className:plan.profit>0?"made":"loss"},usd(plan.profit))),
        note(clock(plan.minutes*60000/st.speed)),
        el("details",{},el("summary",{},"Advanced"),usd(plan.rate)+" per game minute"),
        ...plan.legs.map(l=>spread(link(l.to),l.qty?l.qty+" "+l.good:"Ballast",usd(l.profit))),
        el("div",{className:"row"},action("Run once",()=>start(false),p.rep<4||plan.profit<=0),
          button("Repeat circuit",()=>start(true),{disabled:!unlocked||plan.profit<=0})),
        repeatLock(st,plan.stops)));
    }
  }


  function world(st) {
    const a=st.campaign,p=st.company.career,f=a.forecast;
    const total=p.volume+a.rivals.reduce((sum,t)=>sum+t.volume,0);
    const share=n=>(100*n/Math.max(1,total)).toFixed(1)+"%";
    book.replaceChildren(spread(title(a.title),p.rep+" reputation"),
      note(a.next?a.next[1]+" at "+a.next[0]+" reputation":"Highest rank reached"),
      note("New port +1 · On-time job +2 · Profitable lap +1 · Milestone +2"),
      note("4 · trials. 10 · fixed lines and terminal orders. 20 · round trips, exclusives and four jobs. 40 · automatic triangles."),
      title("Market intelligence"),
      f?group(spread(link(f.town),f.phase),el("strong",{},f.good+" imports"),
        note(f.active?"Price pressure eases as stocks recover.":"Buyers expect a shortage."),
        f.phase==="Recovery"?"":note(f.active?"Ends in ":"Expected in ",eta(f.active?f.until:f.start))):"",
      ...a.events.map(e=>group(e.text,spread(link(e.town),eta(e.until)))),
      title("Market share · units sold"),
      spread("Your company",p.volume+" · "+share(p.volume)),
      ...a.rivals.slice(0,5).map(t=>spread(t.name+" · "+t.specialty+" · "+t.ships+" ships",share(t.volume))),
      note("Lead all lines with at least 500 units and 15% share for four seasons to earn Market leader."),
      title("Regional leadership"),
      note("Deliver at least 100 units and outsell every rival in a region for 20% off circuit crew wages there."),
      ...a.areas.map(r=>group(spread(r.area,r.control?"Leading":r.calls+" calls"),
        note("You "+r.mine+" · "+(r.leader||"Top rival")+" "+r.top))),
      title("Milestones"),
      ...a.milestones.map(([name,value,goal])=>group(spread(name,p.awards.includes(name)?"Achieved":Math.floor(value).toLocaleString()+" / "+goal.toLocaleString()),
        progress(p.awards.includes(name)?goal:value,goal,name))),
      note("Play continues after every milestone. Expand your network or try another trade."));
  }

  function terminal(st,C,k,wh) {
    const key="terminal:"+k.town+":",r=wh.rule;
    const goods=Object.keys(C.goods);
    const select=el("select",{ariaLabel:"Commodity",onchange:e=>draft.set(key,e.target.value)},
      ...goods.map(g=>el("option",{value:g},g)));
    select.value=draft.get(key)??r?.good??goods[0];
    const buy=field(key+"buy","Buy at or below",r?.buy??0);
    const sell=field(key+"sell","Sell at or above",r?.sell??10000);
    const limit=field(key+"limit","Stock target",r?.limit??20);
    const reserve=field(key+"reserve","Cash reserve",r?.reserve??50000);
    const renew=el("input",{type:"checkbox",checked:draft.get(key+"renew")??r?.renew??false,
      onchange:e=>draft.set(key+"renew",e.target.checked)});
    const save=rule=>act({type:"orders",cartId:k.id,rule});
    return group(title("Terminal orders · "+(r?"active":"off")),
      note("10 rep · Every three game minutes, trade up to five units. Buy at 0 to sell only. Renewal also respects your reserve."),
      select,buy.node,sell.node,limit.node,reserve.node,
      el("label",{},"Auto-renew lease",renew),
      el("div",{className:"row"},action("Save orders",()=>save({good:select.value,buy:buy.read(),sell:sell.read(),
        limit:limit.read(),reserve:reserve.read(),renew:renew.checked}),st.company.career.rep<10),
        r?button("Stop orders",()=>save(null)):""));
  }

  function yard(k) {
    const control=type=>act({type,cartId:k.id});
    return group(title("Engineering & cover"),
      note("Hull "+Math.round(100-(k.wear??0)/300)+"% · Overhaul included every 30,000 km. Wear adds up to 20% to fuel burn."),
      note("Cover pays 80% of lost cargo cost. Premium $450 + $0.10/km each leg."),
      el("div",{className:"row"},
        button(k.cover?"Remove cover":"Insure cargo",()=>control("cover")),
        button("Service · "+usd(Math.ceil((k.wear??0)*.35)),()=>control("repair"),{disabled:!k.wear}),
        k.engine?"Efficient engine fitted":button("Cut burn 20% · $35,000",()=>control("engine"))));
  }
  return {contracts,routes,world,summary,terminal,yard,running};
}

