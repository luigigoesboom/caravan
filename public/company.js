const signed = n => (n>0?"+":"")+n+"c";
const day = t => new Date(t).toISOString().slice(0,10);
let returnNote = "";
let firstVisit = true;
let returning = false;
document.addEventListener("visibilitychange",()=>{ if (document.hidden) returning=true; });

// Only mark visible sessions as seen. A hidden tab still polls the server.
export function checkReturn(st) {
  if (document.hidden) return;
  const {profit=0,trips=0} = st.company.accounts?.total ?? {};
  const key = "caravan.lastSeen";
  try {
    const prev = JSON.parse(localStorage.getItem(key) || "null");
    if ((firstVisit || returning) && prev?.epoch===st.epoch && st.now-prev.at>=60000) {
      const paused = st.company.carts.filter(k=>k.driver?.paused).length;
      const count = trips-prev.trips;
      returnNote = `While away · ${count} arrival${count===1?"":"s"} · ${signed(profit-prev.profit)} profit` +
        (paused ? ` · ${paused} paused` : "");
      const note = document.getElementById("away");
      note.textContent = returnNote;
      note.hidden = document.querySelector("#desk [aria-pressed=true]")?.dataset.view==="company";
    }
    firstVisit=returning=false;
    if (!prev || prev.epoch!==st.epoch || st.now-prev.at>=5000 || prev.profit!==profit || prev.trips!==trips)
      localStorage.setItem(key,JSON.stringify({epoch:st.epoch,at:st.now,profit,trips}));
  } catch { /* Private browsing may disable storage. */ }
}

export function buildCompany({el,button,act,switchView,book,roadEnds,otherEnd,routeSummary}) {
  const title = text=>el("h2",{className:"sub"},text);
  const hint = text=>el("p",{className:"muted"},text);
  const row = (label,value)=>el("div",{className:"spread"},el("span",{},label),value);
  const amount = n=>el("strong",{className:n<0?"negative":"made"},signed(n));
  let editor = null;

  function status(st,C,cart,panel) {
    const d = cart.driver;
    const cargo = Object.entries(cart.cargo).filter(([,n])=>n).map(([g,n])=>n+" "+g).join(", ");
    const away = otherEnd(d.road,d.home);
    const rule = r=>r?`${r.qty} ${r.good} · buy ≤${r.maxBuy}c · sell ≥${r.minSell}c`:"Empty return";
    const place = cart.trip ? el("p",{},`To ${C.towns[cart.trip.to].name} in `,
      el("span",{className:"eta",dataset:{arrive:cart.trip.arriveAt}})) : C.towns[cart.town].name;
    panel.replaceChildren(el("div",{className:"driver"},
      title(`Cart ${cart.id} · ${d.paused?"Paused":"Driver on duty"}`),
      el("strong",{},C.towns[d.home].name+" ⇄ "+C.towns[away].name),
      el("p",{},rule(d.out)),el("p",{},rule(d.back)),
      place, el("p",{},`Aboard · ${cargo||"empty"}`),
      hint(`${d.legs} departures · Current wage ${st.wages[d.road]}c per leg plus tolls.`),
      d.paused ? el("p",{className:"wanted"},d.paused) : "",
      el("div",{className:"row"},
        d.paused ? button("Retry now",()=>act({type:"resume",cartId:cart.id})) : "",
        button("Release driver",()=>act({type:"release",cartId:cart.id}))),
      hint("Releasing stops further orders. A trip already underway finishes with its cargo.")));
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
    road.ariaLabel="Road";
    const details = el("p",{}), estimate = el("p",{}), rules = el("div",{});
    const hire = el("button",{type:"submit",className:"primary"},"Hire and start");
    let out, back, state = st;
    function fields(from,to,optional) {
      const options = Object.keys(C.goods).map(g=>[g,C.goods[g].name]);
      if (optional) options.unshift(["","Empty"]);
      const good = select(options);
      good.value = C.towns[from].makes[0];
      const input = max=>el("input",{type:"number",min:1,max,required:true});
      const qty=input(Math.min(1000,cart.capacity)), buy=input(9999), sell=input(9999);
      qty.value = Math.min(5,cart.capacity);
      const label = (text,node)=>el("label",{},text,node);
      rules.append(title(name(from)+" → "+name(to)),el("div",{className:"rules"},
        label("Cargo",good),label("Units",qty),label("Buy ≤",buy),label("Sell ≥",sell)));
      function defaults() {
        for (const field of [qty,buy,sell]) field.disabled=!good.value;
        if (!good.value) return;
        const known = id=>state.here[id] ?? state.company.known[id];
        const g=good.value;
        const cost=known(from)?.buy[g] ?? C.goods[g].price;
        buy.value = cost+1;
        sell.value = Math.max(cost+2,(known(to)?.sell[g] ?? cost+3)-1);
      }
      good.onchange=()=>{defaults();update(state);};
      defaults();
      return ()=>good.value ? {good:good.value,qty:+qty.value,maxBuy:+buy.value,minSell:+sell.value}:null;
    }
    function update(latest) {
      state=latest;
      const wage=state.wages[road.value], toll=C.roads[road.value].toll ?? 0;
      details.textContent=routeSummary(here,[road.value])+" · wage "+wage+"c each way";
      const edge = r=>r?(r.minSell-r.maxBuy)*r.qty:0;
      const net=edge(out())+edge(back())-2*(wage+toll);
      estimate.className=net<=0?"wanted":"made";
      estimate.textContent="At your limits · "+signed(net)+" per completed round trip";
    }
    function rebuild() {
      const there=otherEnd(road.value,here);
      rules.replaceChildren();
      out=fields(here,there,false);
      back=fields(there,here,true);
      update(state);
    }
    road.onchange=rebuild;
    const form=el("form",{className:"driver"},title("Repeat route · Cart "+cart.id),road,details,rules,estimate,
      hint("Limits apply to every unit. A failed limit, insufficient funds or lost cargo pause the driver. Empty returns still cost wages and tolls."),
      hint("Runs while away, even if your limits allow a loss. The estimate assumes no losses or wage changes and excludes bonuses."),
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
    if (cart.driver) status(st,C,cart,driver);
    else {
      const ready=cart.town && !Object.values(cart.cargo).some(Boolean);
      driver.append(button("Set up driver · Cart "+cart.id,()=>setup(st,C,cart),{className:"primary",disabled:!ready}));
      if (!ready) driver.append(hint("Start with an empty cart parked in town."));
    }
    const best = (values,format)=>Object.entries(values??{}).sort((a,b)=>b[1]-a[1]).slice(0,3)
      .map(([k,n])=>row(format(k),amount(n)));
    const goods=best(a?.goods,k=>C.goods[k].name);
    const routes=best(a?.routes,k=>k.split(" → ").map(id=>C.towns[id].name).join(" → "));
    const assets=st.assets;
    book.replaceChildren(el("h2",{},"Company"),
      returnNote?hint(returnNote):"",
      row("Company value",el("strong",{className:"money"},assets.value+"c")),
      hint(`Cash ${st.company.coins}c · Goods at cost ${assets.stock}c · Fleet ${assets.equipment}c`),
      row("Today · UTC",amount(today.profit??0)),
      row("Profit since tracking began",amount(t?.profit??0)),
      driver,
      title("Daily profit · 7 days"),chart,
      title("Today’s accounts"),
      ...[["Sales","sales"],["Cost of goods sold","cost"],["Guild bonuses","bonuses"],["Tolls","tolls"],
        ["Driver wages","wages"],["Storage rent","rent"],["Goods lost","losses"]].map(([label,key])=>row(label,(today[key]??0)+"c")),
      hint(`Invested today · Stock ${today.purchases??0}c · Fleet ${today.equipment??0}c. Purchases count as costs only when sold or lost.`),
      assets.unknown || t?.unpriced ? hint(`${assets.unknown} units with unknown cost excluded from value. Sales without costs (${t?.unpriced??0}c) excluded from profit.`) : "",
      title("Cart earnings · all time"),
      ...st.company.carts.map(k=>row("Cart "+k.id+" · "+(a?.carts[k.id]?.trips??0)+" arrivals",amount(a?.carts[k.id]?.profit??0))),
      goods.length?title("Top goods · margin"):"",...goods,
      routes.length?title("Top journeys · trade margin"):"",...routes,
      hint("Margins exclude tolls, wages, rent and bonuses. Company totals start with the first recorded activity."));
  }
  return {dashboard,status};
}
