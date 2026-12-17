import {producers} from "./trade.js";
import {usd,usdShort} from "./company.js";

// Small, deterministic waterfront vignettes. The same port always has
// the same skyline, with silos, warehouses and loading cranes by industry.
export function harbour(id,town,specialty) {
  const canvas=document.createElement("canvas");
  canvas.className="waterfront";
  canvas.width=300;canvas.height=64;
  canvas.setAttribute("aria-hidden","true");
  const ctx=canvas.getContext("2d");
  let seed=[...id].reduce((n,c)=>n*31+c.charCodeAt(0),11)>>>0;
  const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/4294967296*n)};
  const box=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)};
  const ink="#14273a",brass="#ffcd7d",warm=town.lat<25;
  box(0,0,300,49,warm?"#be7571":"#507fa0");
  box(0,28,300,20,warm?"#f1ae76":"#95b9c9");
  ctx.fillStyle="#ffdda0";ctx.beginPath();ctx.arc(30+rand(235),18,10,0,7);ctx.fill();
  for(let i=0;i<48;i++) {
    const h=7+rand(24),x=rand(300);
    box(x,46-h,5+rand(11),h,"#39536a");
    for(let j=1;j<h-3;j+=4) if(rand(3)) box(x+2,46-h+j,2,1,"#eab174");
  }
  box(0,47,300,17,"#16465e");
  for(let i=0;i<100;i++) box(rand(300),48+rand(16),2+rand(12),1,i%10?"#307393":brass);
  const x=rand(50)+6;
  for(let i=0;i<4;i++) {
    const h=12+rand(12),a=x+i*15;
    box(a,47-h,14,h,ink);box(a+1,48-h,9,h-2,"#a8b7b2");box(a-1,46-h,16,2,ink);
  }
  for(const a of [103+rand(24),232+rand(21)]) {
    box(a,10,4,36,ink);box(a-12,14,50,3,ink);box(a+32,15,1,16,ink);
    box(a+28,30,9,4,brass);
    for(let i=0;i<25;i++)box(a+i,5+Math.floor(i*.4),2,1,ink);
  }
  const hull=86+rand(27);
  box(hull,44,106,7,ink);box(hull+4,51,96,2,"#e16e47");
  box(hull+6,32,12,12,"#f8e7c4");box(hull+4,35,16,3,ink);
  for(let i=0;i<6;i++)for(let j=0;j<1+rand(3);j++)
    box(hull+22+i*12,39-j*5,11,4,[brass,"#db6849","#60bdc0"][rand(3)]);
  if(specialty) box(hull+9,23,1,10,ink),box(hull+10,23,8,4,brass);
  return canvas;
}

export function buildAtlas({openDistrict,el,button,act,openTownPanel,openGoodPanel,centre,onFocus}) {
  const get=id=>document.getElementById("atlas"+(id?"-"+id:""));
  const modal=get(""),body=get("list"),search=get("search");
  const sections=["Overview","Campaigns","Research","Shipyard","Goods","Ports","Industry","Projects"];
  let tab=sections[0],st,C,p,x,k,c,signature="";
  const title=text=>el("h3",{},text);
  const note=(...parts)=>el("div",{className:"muted"},...parts);
  const label=text=>el("strong",{className:"atlas-value"},text);
  const line=(...parts)=>el("div",{className:"atlas-line"},...parts);
  const action=(text,fn,disabled=false)=>button(text,fn,{disabled,className:"primary"});
  const link=(text,fn)=>button(text,fn,{className:"link town-link"});
  const port=id=>link(C.towns[id].name,()=>{modal.close();centre(id);openTownPanel(id)});
  const good=id=>link(C.goods[id].name,()=>{modal.close();openGoodPanel(id)});
  const timer=arrive=>el("span",{className:"eta",dataset:{arrive}});
  const meter=(value,max,name)=>el("progress",{value,max,ariaLabel:name});
  const unlocked=r=>x.peak>=p.eras[r.era].value;
  const effects={fuel:"less fuel burn",yard:"off ship prices",freight:"extra on imported sales",preserve:"longer cold storage",industry:"higher dividends",science:"faster research"};
  const perk=r=>r.effect==="hazmat"?"Gas and chemical certification":r.value+"% "+effects[r.effect];
  const bundle=items=>Object.entries(items).map(([g,n])=>n+" "+g).join(" + ");
  const row=(...parts)=>el("article",{},...parts);
  const send=async data=>{
    get("result").textContent="Working…";
    await act({cartId:k.id,...data});
    get("result").textContent=document.getElementById("error").textContent||document.getElementById("receipt").textContent;
  };
  const order=(op,id)=>send({type:"expand",op,id});
  const expand=(op,id,text,disabled=false)=>action(text,()=>order(op,id),disabled);
  const era=r=>unlocked(r)?"":note("Unlock · "+p.eras[r.era].name+" at "+usdShort(p.eras[r.era].value));
  function section(name) {
    tab=name;search.value="";get("result").textContent="";
    render();body.scrollTop=0;
  }
  function overview() {
    const cards=[];
    const event=x.event;
    if(event) {
      const r=p.encounters[event.id];
      const benefit={reputation:"+"+r.value+" reputation",chart:"New market report",research:r.value+" game minutes off research"};
      cards.push(row(line(label("Port call"),timer(event.until)),title(r.name),port(event.port),
        note(benefit[r.effect]+" · No penalty for passing."),
        line(expand("event",event.id,r.choice+" · "+usd(r.cost),c.coins<r.cost||(r.effect==="research"&&!x.lab)),
          button("Pass",()=>order("pass",event.id)))));
    }
    const entries=Object.entries(p.eras);
    const current=entries.filter(([,r])=>x.peak>=r.value).at(-1)[0];
    const next=entries.find(([,r])=>x.peak<r.value);
    const count=Object.keys(c.career.visits).length;
    cards.push(row(label("Company value · "+usd(st.assets.value)),title(p.eras[current].name),
      note("Record "+usd(x.peak)+" · "+count+" / "+Object.keys(C.towns).length+" ports"),
      next?meter(x.peak,next[1].value,"Next era"):"",
      next?note("Next · "+next[1].name+" at "+usdShort(next[1].value)):"All eras unlocked",
      line(button("Choose a campaign",()=>section("Campaigns")),button("Explore",()=>section("Ports")))));
    for (const [id,r] of entries) {
      const vessels=Object.values(p.ships).filter(t=>t.era===id).length;
      const science=Object.values(p.technologies).filter(t=>t.era===id).length;
      cards.push(row(line(title(r.name),label(x.peak>=r.value?"Unlocked":usdShort(r.value))),note(r.description),
        vessels+" new ships · "+science+" research options"));
    }
    return cards;
  }
  const tracker=document.getElementById("campaign-focus");
  const key="caravan.mainCampaign";
  let focus=localStorage.getItem(key),destination,shown,mission;
  const goal=m=>m.good?"Sell "+m.qty+" imported "+C.goods[m.good].name+" in ":"Dock in ";
  function track(){
    const r=p?.campaigns?.[focus];
    const run=x?.missions[focus]??{done:[],units:0};
    const m=x&&r&&unlocked(r)&&r.missions.find(t=>!run.done.includes(t.id));
    destination=m?.port;
    mission=m?{...m,remaining:m.qty-run.units}:null;
    tracker.hidden=!m;
    const status=m&&JSON.stringify([focus,m.id,run.units]);
    if(status===shown)return;
    shown=status;
    tracker.replaceChildren();
    if(!m)return;
    const change=button(r.name+" · "+(run.done.length+1)+"/"+r.missions.length,()=>open("Campaigns"),
      {className:"link",title:"Change main campaign"});
    const target=button("◆ "+C.towns[m.port].name,()=>{centre(m.port);openTownPanel(m.port)},
      {className:"link",title:"Show destination on map"});
    tracker.replaceChildren(line(change,label(usd(m.reward))),el("strong",{},m.name),
      el("div",{},goal(m),target,m.good?" · "+run.units+"/"+m.qty:""),
      m.good?el("div",{},"Source · ",...producers(C,m).slice(0,2).map(id=>button(C.towns[id].name,()=>{centre(id);openTownPanel(id)},{className:"link"}))):"");
  }
  function select(id){
    focus=focus===id?null:id;
    if(focus)localStorage.setItem(key,focus);else localStorage.removeItem(key);
    track();render();onFocus();
    if(destination){modal.close();centre(destination)}
  }
  function campaigns() {
    return Object.entries(p.campaigns).map(([id,r])=>{
      const run=x.missions[id]??{done:[],units:0};
      const next=r.missions.find(m=>!run.done.includes(m.id));

      return row(line(title(r.name),label(run.done.length+" / "+r.missions.length)),era(r),r.brief?note(r.brief):"",
        meter(run.done.length,r.missions.length,r.name),
        next?el("div",{},el("strong",{},next.name),el("div",{},goal(next),port(next.port)),
          note(run.units+" / "+next.qty+" · "+usd(next.reward)+" and +1 reputation")):label("Completed"),
        next&&unlocked(r)?action(focus===id?"Clear main focus":"Set as main focus",()=>select(id)):"",
        note("Finish for +"+r.value+"% on imported "+r.expertise+". Eligible arrivals and sales count automatically."),
        el("details",{},el("summary",{},"All missions"),...r.missions.map(m=>el("p",{},
          (run.done.includes(m.id)?"✓ ":"")+m.name+" · "+goal(m),port(m.port)))));
    });
  }
  function research() {
    const rows=[];
    if(x.lab) rows.push(row(label("Research underway"),title(p.technologies[x.lab.id].name),timer(x.lab.until)));
    const sorted=Object.entries(p.technologies).sort((a,b)=>p.eras[a[1].era].value-p.eras[b[1].era].value);
    for(const [id,r] of sorted) {
      const done=x.studied.includes(id),locked=r.after&&!x.studied.includes(r.after);
      rows.push(row(line(note(r.branch),label(done?"Studied":usd(r.cost))),title(r.name),perk(r),era(r),
        mission&&(["fuel","freight"].includes(r.effect)||mission.good&&((r.effect==="preserve"&&p.goods[mission.good]?.life)||p.goods[mission.good]?.requires===id))?label("◆ "+mission.name):"",
        locked?note("Requires "+p.technologies[r.after].name):"",
        done?"":expand("research",id,"Study · "+Math.ceil(r.minutes*(1-(x.benefits.science??0)/100))+" game min",
          !!x.lab||!unlocked(r)||locked||c.coins<r.cost)));
    }
    return rows;
  }


  function ships() {
    const rows=[];
    const canBuy=k.town&&!k.loop&&!k.driver;
    for(const [id,t] of Object.entries(C.shipTypes).sort((a,b)=>a[1].price-b[1].price)) {
      const offer=st.auction?.type===id?st.auction:null;
      const price=t.price*(1-Math.min(60,x.benefits.yard??0)/100);
      const locked=t.era&&!unlocked(t);
      const buy=(price,used)=>action((used?"Buy used · ":"Order · ")+usd(price),
        ()=>send({type:"buyCart",shipType:id,auction:used?offer.id:undefined}),!canBuy||locked||c.coins<price);
      if(offer) rows.unshift(row(line(label("Used · "+offer.discount+"% off"),timer(offer.until)),
        title(t.name),note(offer.wear.toLocaleString()+" km since service · one vessel available"),
        buy(Math.round(price*(1-offer.discount/100)),true)));
      rows.push(row(line(title(t.name),label(t.capacity+" "+t.unit)),
        note("Speed ×"+t.speed+" · $"+t.fuelPerKm+"/km"+(t.preservation?" · cold life ×"+t.preservation:"")),
        note(t.cargo.join(", ")),t.era?era(t):"",
        !canBuy?note("Select a manual ship in port to order."):"",buy(Math.round(price),false)));
    }
    return rows;
  }
  function goods() {
    return Object.entries(C.goods).map(([id,t])=>{
      const r=p.goods[id],types=Object.values(C.shipTypes).filter(v=>v.cargo.includes(id));
      return row(line(good(id),label(usd(t.price)+" base")),
        r?el("div",{},port(r.source)," → ",port(r.market)):"Established trade",
        note((r?.group??"General")+" · "+types.length+" eligible ship classes"),
        r?.life?note("Fresh for "+r.life+" game min × ship preservation per leg. Longer trips lose cargo."):"",
        r?.requires?note("Requires "+p.technologies[r.requires].name):"",
        el("details",{},el("summary",{},"Vessels"),types.map(t=>t.name).join(", ")));
    });
  }
  function ports() {
    const ids=Object.keys(C.towns).sort((a,b)=>Number(!!c.career.visits[b])-Number(!!c.career.visits[a])||
      Number(!!p.ports[b])-Number(!!p.ports[a])||C.towns[a].name.localeCompare(C.towns[b].name));
    return ids.map(id=>{
      const t=C.towns[id],r=p.ports[id];
      return row(line(port(id),label(c.career.visits[id]?"Visited":"Undiscovered")),
        button("District map",()=>{modal.close();openDistrict(id)}),r?harbour(id,t,r):"",note(t.country+" · "+t.area),r?title(r.name):"",
        x.imports?.[id]?label(p.rules.trade.levels.findLast(l=>l.units<=x.imports[id]).name+" · "+x.imports[id]+" imported"):"",
        r?el("div",{},"Exports ",good(r.output)," · +"+r.premium+"% for imported ",good(r.input)):
          note("Makes "+t.makes.join(", ")));
    });
  }
  function industry() {
    return Object.entries(p.recipes).map(([id,r])=>{
      const own=x.licences.includes(id),seen=c.career.visits[r.port];
      const stock=(st.here[r.port]??c.known[r.port])?.stock;
      return row(button("District map",()=>{modal.close();openDistrict(r.port)}),line(port(r.port),label(own?"Owned":usdShort(r.price))),
        title(r.units+" "+r.output+" every "+r.minutes+" game min"),bundle(r.inputs),
        note(stock?"Last reported inputs · "+Object.keys(r.inputs).map(g=>g+" "+Math.floor(stock[g]??0)).join(" · "):"No input reports yet"),
        note("Consumes local stocks. Pays "+usd(Math.round(r.dividend*(1+(x.benefits.industry??0)/100)))+" per successful batch to the concession holder."),era(r),
        own?"":expand("licence",id,seen?"Buy concession":"Visit this port first",!seen||!unlocked(r)||c.coins<r.price));
    });
  }
  function projects() {
    return Object.entries(p.projects).map(([id,r])=>{
      const b=x.projects[id],paid=b?.funds??0,amount=Math.min(p.rules.projectInstallment,r.cost-paid);
      const auto=k.loop?.stops.includes(r.port);
      return row(line(title(r.name),port(r.port)),label(perk(r)),era(r),
        "Funding · "+usdShort(paid)+" / "+usdShort(r.cost),meter(paid,r.cost,"Funding"),
        ...Object.entries(r.items).map(([g,n])=>line(good(g),(b?.delivered[g]??0)+" / "+n)),
        b?.complete?label("Commissioned"):el("div",{},
          amount?expand("fund",id,"Invest "+usd(amount),!unlocked(r)||c.coins<amount):"",
          r.cost-paid>amount?expand("fundAll",id,"Fund remaining "+usd(r.cost-paid),!unlocked(r)||c.coins<r.cost-paid):"",
          b?note("Bring supplies from another port. Assigned circuits spend above the reserve to buy materials instead of trading. This overrides the profit target."):"",
          b&&k.town===r.port&&!k.loop?expand("deliver",id,"Donate matching cargo",!!k.driver||!!k.job):"",
          b&&auto?expand("supply",id,k.project===id?"Stop supplies":"Assign "+k.name):""));
    });
  }
  const views={Overview:overview,Campaigns:campaigns,Research:research,Shipyard:ships,Goods:goods,Ports:ports,Industry:industry,Projects:projects};
  function filter() {
    const term=search.value.toLowerCase().trim();
    let count=0;
    for(const card of body.children) {
      card.hidden=!card.textContent.toLowerCase().includes(term);
      if(!card.hidden) count++;
    }
    get("count").textContent=count+" / "+body.children.length;
  }
  function render() {
    for(const b of get("tabs").children) b.setAttribute("aria-pressed",b.textContent===tab);
    const top=body.scrollTop;
    const opened=[...body.querySelectorAll("details[open]")].map(d=>d.parentNode.querySelector("h3,button")?.textContent);
    body.replaceChildren(...views[tab]());
    for(const d of body.querySelectorAll("details")) d.open=opened.includes(d.parentNode.querySelector("h3,button")?.textContent);
    filter();body.scrollTop=top;
    for(const e of body.querySelectorAll(".eta")) e.textContent=Math.max(0,Math.ceil((e.dataset.arrive-st.now)/1000))+"s";
  }
  function open(name) {
    if(!x)return;
    modal.showModal();section(name);
  }
  get("tabs").replaceChildren(...sections.map(name=>button(name,()=>section(name))));
  search.oninput=filter;
  get("close").onclick=()=>modal.close();
  get("open").onclick=()=>open("Overview");
  function sync(state,content,ship,force) {
    st=state;C=content;k=ship;c=st.company;p=C.pack;x=c.progress;
    get("open").hidden=!x||!p;
    track();
    if(!x||!p)return;
    const current=Object.values(p.eras).filter(e=>e.value<=x.peak).at(-1);
    get("open").textContent="Atlas  ·  "+current.name+(x.event?"  ·  Port call available":x.lab?"  ·  Research underway":"  →");
    get("balance").textContent=k.name+" · "+usd(c.coins)+" available";
    const next=JSON.stringify([x,st.auction,c.coins,k.id,k.town,k.loop?.legs,k.project,c.career.visits]);
    if(modal.open && (force||signature!==next)) render();
    signature=next;
  }
  return {sync,open,get mission(){return mission},get destination(){return destination}};
}

