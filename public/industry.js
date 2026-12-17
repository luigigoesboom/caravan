import {usd,usdShort} from "./company.js";

// Regional schematic. Stable terrain, street blocks and facility pads for each district.
const ns="http://www.w3.org/2000/svg";
function svg(name,attrs={},...children){
  const node=document.createElementNS(ns,name);
  for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
  node.append(...children);return node;
}
const rect=(x,y,width,height,fill,rx=0)=>svg("rect",{x,y,width,height,fill,rx});
const path=(d,stroke,width,fill="none",dash="")=>svg("path",{d,stroke,"stroke-width":width,fill,"stroke-dasharray":dash});
const text=(x,y,label,size=13,color="#fff")=>svg("text",{x,y,"font-size":size,fill:color,"font-weight":650,"text-anchor":"middle"},label);
function districtMap(data,C,choose,selected,speed){
  const {port,sites,loads}=data,rules=C.pack.industry;
  let seed=Array.from(port).reduce((a,c)=>a*31+c.charCodeAt(0)>>>0,1);
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const svgMap=svg("svg",{viewBox:"0 0 760 526",role:"group","aria-label":C.towns[port].name+" industrial district"});
  const water="#155569",green=["#667f56","#809359","#779460","#90a268","#7d905b","#688759"];
  svgMap.append(rect(0,0,760,526,"#71895c"));
  for(let i=0;i<14;i++)for(let j=0;j<10;j++){
    const x=i*58,y=j*55;
    svgMap.append(rect(x,y,56,53,green[Math.floor(rand()*green.length)],4));
    if(rand()<.4)for(let k=1;k<7;k++)svgMap.append(rect(x+4,y+k*7,48,2,"#f0d48344"));
  }
  for(let i=0;i<190;i++){
    const x=rand()*760,y=rand()*526;
    svgMap.append(svg("circle",{cx:x,cy:y,r:3+rand()*5,fill:"#345e46"}),
      svg("circle",{cx:x-1,cy:y-2,r:3+rand()*3,fill:"#487855"}));
  }
  const coast="M-5 -5H86L98 58 81 96 110 175 110 260 135 305 114 346 160 420 150 456 205 526H-5Z";
  svgMap.append(path(coast,"#ccb884",18,water),path(coast,"#61aaa2",8,water));
  for(let i=0;i<64;i++)svgMap.append(rect(rand()*75,rand()*526,6+rand()*14,1,"#a4e7e460"));
  if(rules.rivers.includes(port)){
    const river="M91 376Q190 425 310 371T530 370 Q621 408 770 360";
    svgMap.append(path(river,"#cab77d",29),path(river,"#287290",22),path(river,"#95c9c4",1,"none","14 20"));
  }
  const points=new Map([["market:"+port,[116,210]],["depot:"+port,[216,312]],["city:"+port,[606,460]]]);
  const facilities=Object.entries(sites).filter(([,f])=>f.port===port);
  const cols=Math.max(3,Math.ceil(facilities.length/4));
  facilities.forEach(([id],i)=>points.set("site:"+id,[245+i%cols*(450/(cols-1)),55+Math.floor(i/cols)*85]));
  const road=d=>svgMap.append(path(d,"#36464a",12),path(d,"#a29a86",8),path(d,"#efe1ac",1,"none","6 5"));
  road("M108 210H177V355H640V463H770");
  for(let i=0;i<Math.ceil(facilities.length/cols);i++)road("M177 210V"+(85+i*85)+"H758");
  for(let i=0;i<cols;i++)road("M"+(245+i*450/(cols-1))+" 32V355");
  const rail="M88 241L154 275 196 338H682L765 270";
  svgMap.append(path(rail,"#162a31",8),path(rail,"#b59d7f",6,"none","2 5"),path(rail,"#202a30",2));
  function block(parent,x,y,w,h,top,side){
    parent.append(rect(x+4,y+4,w,h+6,"#10293155"),rect(x,y,w,h+6,side),rect(x,y,w,h,top));
  }
  for(let i=0;i<24;i++)block(svgMap,485+(i%8)*32,416+Math.floor(i/8)*32,14+rand()*12,12+rand()*10,i%3?"#d2cab6":"#ba684b","#796351");
  for(let i=0;i<3;i++){
    svgMap.append(rect(58,158+42*i,78,13,"#af9f85"),rect(63,143+42*i,42,12,"#dbe1cf",5));
    for(let j=0;j<4;j++)svgMap.append(rect(68+j*8,146+42*i,7,6,["#3f779e","#ae422e","#e8b349","#297761"][j]));
  }
  const markers=[];
  for(const [id,[x,y]] of points){
    const key=id.split(":")[1],f=id.startsWith("site:")?sites[key]:null;
    const label=f?C.goods[f.good].name:id.startsWith("city")?(rules.cities[port]??"City centre"):id.startsWith("market")?"Port market":"Freight depot";
    const group=svg("g",{transform:"translate("+x+" "+y+")",tabindex:0,role:"button","aria-label":label});
    const kind=f?C.blueprints[f.good].kind:"Depot";
    group.append(rect(-30,-24,60,46,"#253d36ab",7),rect(-28,-26,56,44,f?.owner?"#e1ba6d":"#ada890",6));
    if(kind==="Farm"){
      for(let j=0;j<6;j++)group.append(rect(-24+j*8,-22,6,33,j%2?"#c9b64a":"#629040"));
      block(group,-19,-13,22,12,"#c14d38","#883822");
    }else if(kind==="Mine"){
      for(let j=0;j<4;j++)group.append(svg("ellipse",{cx:0,cy:-4,rx:25-5*j,ry:19-4*j,fill:["#756457","#a48965","#665746","#3b4145"][j]}));
    }else{
      for(let j=0;j<3;j++)block(group,-23+j*16,-12,13,16,kind==="Factory"?"#d9d4c7":"#68b3c5","#556875");
      if(kind==="Factory")for(const a of [-20,-11])group.append(rect(a,-32,6,24,"#a34632"),rect(a,-27,6,4,"#fff4d6"));
    }
    const width=Math.max(58,label.length*7+18);
    group.append(rect(-width/2,14,width,21,selected===key?"#bc842d":"#092534",4),text(0,29,label,13));
    if(f)group.append(svg("circle",{cx:24,cy:-22,r:6,fill:f.status==="Producing"?"#88f2b1":"#ffba6f",stroke:"#122d35","stroke-width":2}));
    group.onclick=()=>choose(id);group.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();choose(id)}};
    markers.push(group);
  }
  for(const l of loads){
    const from=points.get(l.from),to=points.get(l.to);
    if(!from&&!to)continue;
    const [x,y]=from??(l.mode==="sea"?[0,194]:[765,323]),[a,b]=to??(l.mode==="sea"?[0,194]:[765,323]);
    const via=l.mode==="barge"?380:l.mode==="rail"?338:355;
    const enter=(x,y)=>x===116?"H177V"+via:y===460?"H640V"+via:"V"+via;
    const exit=(x,y)=>x===116?"H177V210H116":y===460?"H640V460H606":"H"+x+"V"+y;
    const route="M"+x+" "+y+(l.mode==="sea"?"L"+a+" "+b:enter(x,y)+exit(a,b));
    const tint=l.owner?"#ffd378":"#c3edf1";
    svgMap.append(path(route,tint,l.owner?3:1.6,"none","5 5"));
    const truck=svg("g",{"pointer-events":"none"},svg("title",{},l.n+" "+l.good+" · "+l.mode),rect(-9,-5,18,10,"#102633",2),
      rect(-8,-4,10,8,tint),rect(4,-4,4,8,"#eee"));
    if(!matchMedia("(prefers-reduced-motion: reduce)").matches){
      truck.append(svg("animateMotion",{path:route,rotate:"auto",dur:(l.due-l.depart)/1000+"s",begin:-(data.now-l.depart)/1000+"s",fill:"freeze"}));
    }else truck.setAttribute("transform","translate("+((x+a)/2)+" "+via+")");
    svgMap.append(truck);
  }
  svgMap.append(...markers);
  return svgMap;
}

export function industrialUI({el,button,act,request,state,content,ship}){
  const modal=document.getElementById("district"),pick=document.getElementById("district-port");
  const box=document.getElementById("district-details"),map=document.getElementById("district-map"),
    notice=document.getElementById("district-note"),tabs=document.getElementById("district-tabs");
  let page="Sites",port,selected="",data,C,t,token=0,sending=false,dirty=false;
  const pages=["Sites","Freight","Depot","Develop","Company","News","Audit"];
  const note=(...v)=>el("div",{className:"muted"},...v);
  const title=name=>el("h3",{},name);
  const row=(...v)=>el("div",{className:"row"},...v);
  const card=(...v)=>el("article",{},...v);
  const btn=(name,fn,disabled=false)=>button(name,fn,{disabled});
  const field=(name,input)=>el("label",{},name,input);
  const number=(value,min=0)=>el("input",{type:"number",min,value});
  const select=(options,value)=>{
    const node=el("select",{},...options.map(([id,text])=>el("option",{value:id},text)));
    if(value!==undefined)node.value=value;
    return node;
  };
  const names=g=>C.goods[g].name;
  const stock=s=>Object.entries(s).filter(([,n])=>n).map(([g,n])=>n+" "+names(g)).join(" · ")||"Empty";
  const city=id=>t.cities[id]??C.towns[id].name+" district";
  const goods=list=>list.map(g=>[g,names(g)]);
  const modes=()=>Object.entries(t.modes).filter(([id])=>id!=="barge"||t.rivers.includes(port)).map(([id,m])=>[id,m.name]);
  const local=()=>Object.entries(data.sites).filter(([,f])=>f.port===port);
  const siteName=f=>names(f.good)+" "+C.blueprints[f.good].kind.toLowerCase();
  const endpoint=id=>{
    const [type,key]=id.split(":");
    if(type==="site")return data.sites[key]?siteName(data.sites[key])+" · "+C.towns[data.sites[key].port].name:"Industrial site";
    return (type==="city"?city(key)+" retail":C.towns[key].name+" "+type);
  };
  function choose(id){
    if(id.startsWith("site:")){selected=id.slice(5);view("Sites")}
    else view(id.startsWith("depot:")?"Depot":"Freight");
  }
  async function send(op,args={}){
    if(sending)return;
    sending=true;notice.textContent="Processing…";
    try{
      await act({type:"industry",cartId:ship().id,op,port,...args});
      const error=document.getElementById("error").textContent;
      notice.textContent=error||"Updated · "+usd(state().company.coins)+" available";
      if(!error){dirty=false;await reload(true)}
    }finally{sending=false}
  }
  function view(name){
    page=name;dirty=false;notice.textContent="";draw(true);box.scrollTop=0;
  }
  function sites(){
    const list=local();
    const [id,f]=list.find(([key])=>key===selected)??list[0];
    selected=id;
    const r=C.blueprints[f.good],full=f.shares===100,price=r.price*f.level*(f.distressed?1-t.distress.discount:1);
    const controls=[];
    if(!full)controls.push(note("Shares split operating expenses and receipts. Full ownership unlocks dispatch policies."),
      row(btn("Buy 25% · "+usdShort(Math.ceil(price/4)),()=>send("stake",{id})),
      btn("Acquire · "+usdShort(Math.ceil(price*(100-f.shares)/100)),()=>send("buy",{id}))));
    else{
      const mode=select(modes(),f.mode),keep=number(f.keep),limit=number(f.threshold);
      const flags=[["Auto-buy inputs",f.buy],["Sell excess to port",f.sell],["Pause on weak margins",f.profitable]].map(([label,v])=>{
        const node=el("input",{type:"checkbox",checked:v});return {node,label};
      });
      controls.push(row(btn(f.paused?"Resume":"Pause",()=>send("pause",{id})),
        btn("Upgrade · "+usdShort(r.price*f.level*.4),()=>send("upgrade",{id}),f.level>=4)),
        title("Operating policy"),...flags.map(({node,label})=>el("label",{className:"check"},node,label)),
        field("Buy up to per input",limit),field("Keep output for private lines",keep),field("Contract carrier",mode),
        btn("Apply policy",()=>send("policy",{id,mode:mode.value,keep:+keep.value,limit:+limit.value,
          amount:flags.reduce((n,f,i)=>n+(f.node.checked?1<<i:0),0)})),
        note("Private lines dispatch first. Uncheck automatic sales to retain all output."));
    }
    if(f.shares)controls.push(el("details",{},el("summary",{},"Sell holding"),
      note("Transfer your entire stake and on-site stock to a local operator. Retire attached lines first."),
      btn("Sell · "+usd(Math.floor(f.paid*t.distress.exitFraction)),()=>send("sellStake",{id}))));
    return [card(title(siteName(f)),f.distressed&&!full?note("Distressed sale · "+Math.round(t.distress.discount*100)+"% off"):"",note(f.status+" · Level "+f.level+" · "+(f.shares?f.shares+"% owned":"Independent")),
      el("p",{},(Object.keys(r.inputs).length?stock(r.inputs):r.kind==="Mine"?f.reserve.toLocaleString()+" remaining":"Harvest")+" → "+r.units+" "+names(f.good)),
      note("Every "+r.minutes+" game min · "+usd(r.cost)+" base cost per batch · "+f.batches+" batches"),
      title("On site"),stock(f.stock),note("Site cash flow since tracking began · "+usd(f.balance)),...controls),
      title("Local producers"),...list.map(([key,s])=>btn(siteName(s)+" · "+s.status,()=>choose("site:"+key),key===id))];
  }
  function freight(c,p){
    const nodes=id=>["market:"+id,"depot:"+id,...Object.entries(data.sites).filter(([,f])=>f.shares===100&&f.port===id).map(([key])=>"site:"+key)];
    const list=nodes(port);
    const from=select(list.map(id=>[id,endpoint(id)]));
    const to=select([port,...data.nearby].flatMap(id=>[...nodes(id),"city:"+id]).map(id=>[id,endpoint(id)]),"depot:"+port);
    const ceiling=number(0),good=select([]),mode=select(modes()),limit=number(5,1),keep=number(0),quote=note("");
    const update=()=>{
      const dest=to.value.split(":")[1];
      const origin=data.sites[from.value.slice(5)];
      let ids=Object.keys(C.goods);
      if(to.value.startsWith("city:"))ids=[...new Set([...t.staples,...C.towns[dest].needs])];
      if(to.value.startsWith("site:"))ids=Object.keys(C.blueprints[data.sites[dest].good].inputs);
      const old=good.value;
      good.replaceChildren(...goods(ids).map(([id,name])=>el("option",{value:id},name)));
      if(origin&&ids.includes(origin.good))good.value=origin.good;
      else if(ids.includes(old))good.value=old;
      const m=t.modes[mode.value],cross=to.value.startsWith("site:")?data.sites[dest].port!==port:dest!==port;
      quote.textContent=m.capacity+" max · "+usd(m.cost*(cross?3:1))+"/unit · "+m.minutes*(cross?3:1)+" base min"+
        (to.value.startsWith("city:")?" · Retail pays "+Math.round(t.retailPremium*100)+"% of base price while demand lasts":"");
    };
    from.onchange=to.onchange=update;mode.onchange=()=>{limit.value=t.modes[mode.value].capacity;update()};update();
    return [card(title("Recurring freight"),note("Each line reserves one vehicle. Chain lines through a depot for multiple stops. Port markets charge or pay the local price."),
      field("Collect from",from),field("Deliver to",to),field("Cargo",good),field("Vehicle",mode),field("Maximum load",limit),field("Leave at origin",keep),
      field("Max cost per unit",ceiling),note("Includes freight. Zero accepts any price."),quote,
      btn("Schedule service",()=>send("line",{amount:+ceiling.value,from:from.value,to:to.value,good:good.value,mode:mode.value,limit:+limit.value,keep:+keep.value}))),
      title("Vehicle pool"),...modes().map(([id,name])=>card(name+" · "+((p.vehicles[id]??0)-data.lines.filter(l=>l.mode===id).length)+" free",
        note(t.modes[id].capacity+" units per load"),btn("Buy · "+usd(t.modes[id].price),()=>send("vehicle",{mode:id})))),
      title("Dispatch priority"),...data.lines.map(l=>card(names(l.good)+" · "+l.mode,note(endpoint(l.from)+" → "+endpoint(l.to)),
        l.ceiling?note("Cost ceiling "+usd(l.ceiling)+"/unit"):"",note((l.paused?"Paused":l.status)+" · "+l.total+" delivered · "+usd(l.cost)+" spent"),
        row(...[["first","Prioritise"],["toggle",l.paused?"Resume":"Pause"],["remove","Retire"]].map(([op,label])=>btn(label,()=>send(op,{amount:l.id})))))),
      title("In transit"),...data.loads.slice(0,20).map(l=>note(l.n+" "+names(l.good)+" · "+l.mode+" → "+endpoint(l.to)))];
  }
  function depot(c){
    const k=ship(),s=data.region.depot;
    const compatible=C.shipTypes[k.type].cargo.filter(g=>!C.pack.goods[g]?.requires||k.certificates?.includes(C.pack.goods[g].requires));
    const good=select(goods([...new Set([...Object.keys(s).filter(g=>s[g]),...Object.keys(k.cargo).filter(g=>k.cargo[g]),...compatible])]));
    const amount=number(1,1);
    const dest=select(Object.keys(C.towns).filter(id=>id!==port&&(C.roads[port+"-"+id]||C.roads[id+"-"+port])).map(id=>[id,C.towns[id].name]).sort((a,b)=>a[1].localeCompare(b[1])));
    const outgoing=select(goods(compatible)),back=select([["","Return empty"],...goods(compatible)]),min=number(1,1);
    return [card(title("Private depot · "+data.capacity+" spaces"),stock(s),
      note("Use Freight to bring in products or sell them. Ship transfers preserve quantities and clear the trading cost basis."),
      btn("Expand +"+t.hub.space+" spaces · "+usd(t.hub.cost),()=>send("hub"),(c.industrial?.hubs?.[port]??0)>=t.hub.max),
      title(k.name),note(k.town===port?"On board · "+stock(k.cargo):"Dock here to transfer goods."),
      field("Cargo",good),field("Units",amount),
      row(...["load","unload"].map(op=>btn(op==="load"?"Load ship":"Land cargo",()=>send(op,{good:good.value,amount:+amount.value}),k.town!==port)))),
      card(title("Ocean shuttle"),note("Uses the selected vessel, its hold, crew, fuel and sailing time. Waits for the chosen loads and depot space."),
        field("Destination",dest),field("Outbound",outgoing),field("Minimum outbound",min),field("Backhaul",back),
        btn("Assign "+k.name,()=>send("shuttle",{good:outgoing.value,id:back.value,to:dest.value,limit:+min.value}),!!k.shuttle||k.town!==port)),
      ...c.carts.filter(v=>v.shuttle).map(v=>card(v.name+" · "+v.shuttle.status,
        note(C.towns[v.shuttle.home].name+" ⇄ "+C.towns[v.shuttle.to].name+" · "+v.shuttle.good),
        btn("Release to manual",()=>send("release",{cartId:v.id}))))];
  }
  function develop(c,p){
    const g=select(goods(Object.keys(C.blueprints).filter(g=>C.blueprints[g].kind==="Factory")));
    const info=note(""),build=btn("Build",()=>send("build",{good:g.value}));
    g.onchange=()=>{
      const r=C.blueprints[g.value];
      info.textContent=stock(r.inputs)+" → "+r.units+" "+names(g.value)+" every "+r.minutes+" min";
      build.textContent="Build · "+usd(r.price);
    };g.onchange();
    return [card(title("Industrial plots"),note(local().filter(([,s])=>s.built).length+" / "+t.plots+" built · uses "+stock(t.construction)+" from port stock"),
      field("Plant",g),info,build),title("Research"),
      ...Object.entries(t.research).map(([id,r])=>card(r.name,note(r.value+"% "+({storage:"more storage",process:"lower batch costs",dispatch:"less travel time"})[id]),
        p.tech.includes(id)?"Completed":btn("Research · "+usd(r.cost),()=>send("tech",{id}))))];
  }
  function overview(c,p){
    const floor=number(p.floor);
    return [card(title("Industrial portfolio"),usd(p.invested)+" invested",note("The cash floor applies to automatic plant and freight spending. Manual purchases can spend below it."),
      field("Cash floor",floor),btn("Save reserve",()=>send("floor",{amount:+floor.value}))),
      ...data.portfolio.map(s=>btn(C.towns[s.port].name+" · "+s.good+" "+s.shares+"% · "+s.status,()=>open(s.port,s.id))),
      !data.portfolio.length?note("Buy a stake in Sites or build a factory in Develop."):""];
  }
  function audit(){
    const errors=data.audit.filter(r=>r.delta);
    return [title(errors.length?errors.length+" discrepancies":"All cargo accounted for"),note("Worldwide totals include markets, ships, stores, construction projects and freight in transit. Select a commodity to trace the balance."),
      ...data.audit.map(r=>el("details",{},el("summary",{},names(r.g)+" · "+Math.round(r.total).toLocaleString()+" units"),
        note("Opening "+r.opening.toFixed(2)+" + harvested or mined "+r.extracted+" + made "+r.made),
        note("Less inputs "+r.used+", consumption "+r.consumed.toFixed(2)+", construction "+r.construction+" and losses "+r.lost),
        "Difference "+r.delta))];
  }
  const views={Sites:sites,Freight:freight,Depot:depot,Develop:develop,Company:overview,
    News:()=>[title("Industrial dispatches"),...data.news.map(n=>btn(C.towns[n.port].name+" · "+n.text,()=>open(n.port))),
      !data.news.length?note("Reports appear when conditions change."):""],Audit:audit};
  function draw(force){
    if(!data||data.port!==port)return;
    const c=state().company,p=c.industrial??{vehicles:{},floor:t.reserveCash,tech:[],invested:0},r=data.region;
    document.getElementById("district-cash").textContent=usd(c.coins);
    document.getElementById("district-stat").textContent=city(port)+" · "+r.population.toLocaleString()+" residents · "+r.trend+" · Prosperity "+r.prosperity;
    if(force||(!dirty&&!box.contains(document.activeElement))){
      const top=box.scrollTop;
      const expanded=[...box.querySelectorAll("details")].map(e=>e.open);
      box.replaceChildren(...views[page](c,p));
      if(!force)box.querySelectorAll("details").forEach((e,i)=>e.open=!!expanded[i]);
      box.scrollTop=top;
    }
    for(const b of tabs.children)b.setAttribute("aria-pressed",b.textContent===page);
    if(force||!map.contains(document.activeElement)){
      const {scrollTop,scrollLeft}=map;
      map.replaceChildren(districtMap(data,C,choose,selected,state().speed));
      map.scrollTo(scrollLeft,scrollTop);
    }
  }
  async function reload(force=false){
    const seq=++token;
    const response=await request("/api/industry?port="+encodeURIComponent(port));
    if(seq!==token||!modal.open)return;
    if(!response?.[1]?.region){notice.textContent="District unavailable. Check the server.";return}
    data=response[1];draw(force);
  }
  function open(id,site="",tab="Sites"){
    C=content();t=C.pack.industry;port=id;selected=site;
    if(!modal.open)modal.showModal();
    page=tab;dirty=false;notice.textContent="";
    if(!pick.children.length)pick.replaceChildren(...Object.entries(C.towns).sort((a,b)=>a[1].name.localeCompare(b[1].name))
      .map(([id,town])=>el("option",{value:id},town.name)));
    pick.value=id;box.scrollTop=0;map.replaceChildren();box.replaceChildren("Loading district…");reload(true);
  }
  tabs.replaceChildren(...pages.map(name=>button(name,()=>view(name))));
  const zoom=document.getElementById("district-zoom");
  zoom.onclick=()=>{
    const large=map.classList.toggle("enlarged");
    zoom.textContent=large?"Fit":"Enlarge";
    zoom.setAttribute("aria-pressed",String(large));
  };
  pick.onchange=()=>open(pick.value);
  box.oninput=()=>{dirty=true};
  document.getElementById("district-close").onclick=()=>modal.close();
  document.getElementById("industry-open").onclick=()=>open(ship().town??ship().trip.to);
  setInterval(()=>{if(modal.open&&!sending&&!document.hidden)reload()},4000);
  return open;
}
