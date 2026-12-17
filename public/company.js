// Dollars: full amounts ("$71,570") and a short form for tight buttons ("$71.6k").
export const usd = n => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
export const usdShort = n => {
  const a = Math.abs(n), sign = n < 0 ? "-" : "";
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${sign}$${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k`;
  return usd(n);
};
const signed = n => (n > 0 ? "+" : "") + usd(n);
const day = t => new Date(t).toISOString().slice(0,10);
let returnNote = "";
let firstVisit = true;
let returning = false;
document.addEventListener("visibilitychange",()=>{ if (document.hidden) returning=true; });

// Only mark visible sessions as seen. A hidden tab still polls the server.
export function checkReturn(st) {
  if (document.hidden) return;
  const {profit=0,trips=0} = st.company.accounts?.total ?? {};
  const laps=st.company.career?.laps??0;
  const key = "caravan.lastSeen";
  try {
    const prev = JSON.parse(localStorage.getItem(key) || "null");
    if ((firstVisit || returning) && prev?.epoch===st.epoch && st.now-prev.at>=60000) {
      const paused = st.company.carts.filter(k=>k.driver?.paused || k.loop?.wait).length;
      const count = trips-prev.trips;
      returnNote = `While you were away · ${count} arrival${count===1?"":"s"} · ${signed(profit-prev.profit)} profit` +
        (laps>(prev.laps??laps) ? " · "+(laps-prev.laps)+" circuits" : "") +
        (paused ? ` · ${paused} paused` : "");
      const note = document.getElementById("away");
      note.textContent = returnNote;
      note.hidden = document.querySelector("#desk [aria-pressed=true]")?.dataset.view==="company";
    }
    firstVisit=returning=false;
    if (!prev || prev.epoch!==st.epoch || st.now-prev.at>=5000 || prev.profit!==profit || prev.trips!==trips)
      localStorage.setItem(key,JSON.stringify({epoch:st.epoch,at:st.now,profit,trips,laps}));
  } catch { /* Private browsing may disable storage. */ }
}

export function buildCompany({el,button,act,switchView,book,roadEnds,otherEnd,routeSummary,renameButton,fuelFor}) {
  const title = text=>el("h2",{className:"sub"},text);
  const hint = text=>el("p",{className:"muted"},text);
  const row = (label,value)=>el("div",{className:"spread"},el("span",{},label),value);
  const amount = n=>el("strong",{className:n<0?"negative":"made"},signed(n));
  let editor = null;

  function status(st,C,cart,panel) {
    const d = cart.driver;
    const cargo = Object.entries(cart.cargo).filter(([,n])=>n).map(([g,n])=>n+" "+g).join(", ");
    const away = otherEnd(d.road,d.home);
    const rule = r=>r?`${r.qty} ${r.good} · buy ≤${usd(r.maxBuy)} · sell ≥${usd(r.minSell)}`:"Return empty";
    const place = cart.trip ? el("p",{},`To ${C.towns[cart.trip.to].name} in `,
      el("span",{className:"eta",dataset:{arrive:cart.trip.arriveAt}})) : C.towns[cart.town].name;
    panel.replaceChildren(el("div",{className:"driver"},
      title(`${cart.name} · ${d.paused?"Service paused":"Liner service running"}`),
      el("strong",{},C.towns[d.home].name+" ⇄ "+C.towns[away].name),
      el("p",{},rule(d.out)),el("p",{},rule(d.back)),
      place, el("p",{},`Aboard · ${cargo||"empty"}`),
      hint(`${d.legs} sailings · Crew ${usd(st.wages[d.road] ?? 0)} per sailing, plus fuel and tolls.`),
      d.paused ? el("p",{className:"wanted"},d.paused) : "",
      el("div",{className:"row"},
        d.paused ? button("Retry now",()=>act({type:"resume",cartId:cart.id})) : "",
        button("End service",()=>act({type:"release",cartId:cart.id}))),
      hint("Ending the service stops new sailings. A voyage already under way finishes with its cargo.")));
  }

  function setup(st,C,cart) {
    // Keep the live form intact across price polls, including focused inputs.
    if (editor?.cart===cart.id && editor.town===cart.town && editor.form.isConnected) {
      editor.update(st);
      return;
    }
    const here = cart.town;
    const name = id=>C.towns[id].name;
    const select = options=>el("select",{},...options.map(([value,text])=>el("option",{value},text)));
    const road = select(Object.keys(C.roads).filter(id=>roadEnds(id).includes(here))
      .map(id=>[id,name(otherEnd(id,here))+" · "+C.roads[id].name]));
    road.ariaLabel="Route";
    const details = el("p",{}), estimate = el("p",{}), rules = el("div",{});
    const hire = el("button",{type:"submit",className:"primary"},"Start liner service");
    let out, back, state = st;
    function fields(from,to,optional) {
      const carries = C.shipTypes?.[cart.type ?? C.startShip]?.cargo;
      const options = Object.keys(C.goods).filter(g=>(!carries || carries.includes(g)) && (!C.pack?.goods[g]?.requires || cart.certificates?.includes(C.pack.goods[g].requires))).map(g=>[g,C.goods[g].name]);
      if (optional) options.unshift(["","Empty"]);
      const good = select(options);
      good.value = C.towns[from].makes.find(g=>options.some(([id])=>id===g)) ?? options[0]?.[0] ?? "";
      const input = max=>el("input",{type:"number",min:1,max,required:true});
      const qty=input(Math.min(1000,cart.capacity)), buy=input(9999999), sell=input(9999999);
      qty.value = Math.min(5,cart.capacity);
      const label = (text,node)=>el("label",{},text,node);
      rules.append(title(name(from)+" → "+name(to)),el("div",{className:"rules"},
        label("Cargo",good),label("Containers",qty),label("Buy ≤ $",buy),label("Sell ≥ $",sell)));
      function defaults() {
        for (const field of [qty,buy,sell]) field.disabled=!good.value;
        if (!good.value) return;
        const known = id=>state.here[id] ?? state.company.known[id];
        const g=good.value;
        const cost=known(from)?.buy[g] ?? C.goods[g].price;
        // Start with a little room either side of the last known prices.
        buy.value = Math.round(cost*1.05);
        sell.value = Math.max(Math.round(cost*1.1),Math.round((known(to)?.sell[g] ?? cost*1.2)*0.97));
      }
      good.onchange=()=>{defaults();update(state);};
      defaults();
      return ()=>good.value ? {good:good.value,qty:+qty.value,maxBuy:+buy.value,minSell:+sell.value}:null;
    }
    function update(latest) {
      state=latest;
      const wage=state.wages[road.value], toll=C.roads[road.value].toll ?? 0;
      details.textContent=routeSummary(here,[road.value],cart)+" · crew "+usd(wage ?? 0)+" each way";
      const edge = r=>r?(r.minSell-r.maxBuy)*r.qty:0;
      const fuel=fuelFor(cart,road.value);
      const net=edge(out())+edge(back())-2*(wage+toll+fuel);
      estimate.className=net<=0?"wanted":"made";
      estimate.textContent="At your limits · "+signed(net)+" per round voyage";
    }
    function rebuild() {
      const there=otherEnd(road.value,here);
      rules.replaceChildren();
      out=fields(here,there,false);
      back=fields(there,here,true);
      update(state);
    }
    road.onchange=rebuild;
    const form=el("form",{className:"driver"},title("Liner service · "+cart.name),road,details,rules,estimate,
      hint("The ship sails this route back and forth on its own. Limits apply to every container; a failed limit, too little cash or lost cargo pauses the service. Empty legs still cost crew, fuel and tolls."),
      hint("Keeps running while you are away, even if your limits allow a loss. The estimate assumes no losses or cost changes and excludes contract bonuses."),
      hire,el("div",{className:"row"},button("Cancel",()=>{editor=null;switchView("company");},{type:"button"})));
    form.oninput=()=>update(state);
    form.onsubmit=e=>{
      e.preventDefault();
      act({type:"hire",cartId:cart.id,road:road.value,out:out(),back:back()});
    };
    rebuild();
    editor={form,cart:cart.id,town:here,update};
    book.replaceChildren(form);
  }

  function dashboard(st,C,cart) {
    if (editor && !cart.driver && editor.cart===cart.id && editor.town===cart.town && editor.form.isConnected)
      return setup(st,C,cart);
    editor=null;
    const a=st.company.accounts, t=a?.total;
    const today=a?.days[day(st.now)] ?? {};
    const days=Array.from({length:7},(_,i)=>day(st.now-(6-i)*86400000));
    const max=Math.max(1,...days.map(d=>Math.abs(a?.days[d]?.profit ?? 0)));
    const chart=el("div",{className:"earnings"},...days.map(d=>{
      const n=a?.days[d]?.profit ?? 0;
      const bar=el("i",{});
      const height=Math.max(1,Math.round(24*Math.abs(n)/max));
      bar.style.cssText=`height:${height}px;top:${n>=0?43-height:43}px;background:${n<0?"var(--bad)":n?"var(--good)":"var(--line)"}`;
      return el("div",{title:d+" · "+signed(n)},d.slice(5),bar);
    }));
    const driver=el("div",{className:"deal"});
    if (cart.loop) driver.append(button("Manage circuit",()=>switchView("routes")));
    else if (cart.driver) status(st,C,cart,driver);
    else if (cart.job) driver.append(button("Manage contract",()=>switchView("contracts")));
    else if (st.company.career && st.company.career.rep<10) driver.append(hint("Fixed liner services unlock at 10 reputation."));
    else {
      const ready=cart.town && !Object.values(cart.cargo).some(Boolean);
      driver.append(button("Start a liner service · "+cart.name,()=>setup(st,C,cart),{className:"primary",disabled:!ready}));
      if (!ready) driver.append(hint("Start with an empty ship in port."));
    }
    const best = (values,format)=>Object.entries(values??{}).sort((a,b)=>b[1]-a[1]).slice(0,3)
      .map(([k,n])=>row(format(k),amount(n)));
    const goods=best(a?.goods,k=>C.goods[k].name);
    const routes=best(a?.routes,k=>k.split(" → ").map(id=>C.towns[id].name).join(" → "));
    const assets=st.assets;
    book.replaceChildren(el("h2",{},st.company.name ?? "Caravan Shipping"," ",renameButton(null)),
      returnNote?hint(returnNote):"",
      row("Company value",el("strong",{className:"money"},usd(assets.value))),
      hint(`Cash ${usd(st.company.coins)} · Cargo at cost ${usd(assets.stock)} · Fleet ${usd(assets.equipment)} · Bonds ${usd(assets.bonds??0)}`),
      row("Today · UTC",amount(today.profit??0)),
      row("Profit since tracking began",amount(t?.profit??0)),
      driver,
      title("Daily profit · 7 days"),chart,
      title("Today’s accounts"),
      ...[["Sales","sales"],["Cost of cargo sold","cost"],["Contract bonuses","bonuses"],["Canal tolls","tolls"],["Running costs","fuel"],["Engineering","service"],["Expansion income","earnings"],["Development & donations","investment"],
        ["Crew","wages"],["Terminal leases","rent"],["Uninsured losses & bonds","losses"]].map(([label,key])=>row(label,usd(today[key]??0))),
      hint(`Invested today · Cargo ${usd(today.purchases??0)} · Fleet ${usd(today.equipment??0)}. Cargo counts as a cost only when sold or lost.`),
      assets.unknown || t?.unpriced ? hint(`${assets.unknown} containers with unknown cost excluded from value. Sales without costs (${usd(t?.unpriced??0)}) excluded from profit.`) : "",
      title("Ship earnings · all time"),
      ...st.company.carts.map(k=>row(k.name+" · "+(a?.carts[k.id]?.trips??0)+" voyages",amount(a?.carts[k.id]?.profit??0))),
      goods.length?title("Top goods · margin"):"",...goods,
      routes.length?title("Top routes · margin"):"",...routes,
      hint("Margins exclude fuel, tolls, crew, leases and bonuses. Company totals start with the first recorded activity."));
  }
  return {dashboard,status};
}
