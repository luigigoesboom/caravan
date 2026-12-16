// Reproducible, disposable playthroughs. Run with node scripts/balance.ts [seeds].
import { newWorld, getCompany, tick, act, marketOffers, roadMinutes, roadsFrom, buyPrice, GOODS, type Action } from "../server/world.ts";
import { content, roadEnds } from "../server/content.ts";

const seeds = Number(process.argv[2] ?? 12);
const minute = 60000;
const year = content.seasons.names.length * content.seasons.minutes;
const startSeed = Number(process.env.SEED ?? 271);
const pause = Number(process.env.PAUSE ?? 1);
const batches = (process.env.BATCHES ?? "3,10,20").split(",").map(Number);
if (![seeds,startSeed,pause,...batches].every(n => Number.isSafeInteger(n) && n > 0))
  throw new Error("Use positive integers for seeds, pause and batch sizes.");
const loops: Record<string,string[]> = {
  farm: ["varn","oskel"], mill: ["oskel","hollin"], pass: ["varn","durn"],
  ferry: ["oskel","sallow"], vines: ["sallow","merrow"], south: ["merrow","brask"],
  ore: ["durn","brask"], spice: ["sallow","brask"], triangle: ["sallow","brask","merrow"],
  longhaul: ["hollin","sallow","brask","merrow","durn"],
  luxury: ["sallow","brask","merrow","durn","brask","oskel"],
  western: ["oskel","hollin","sallow","merrow","varn"],
  tools: ["brask","varn","oskel","hollin"],
  circuit: ["varn","oskel","hollin","sallow","brask","merrow","durn","brask"],
};

function play(seed:number, strategy:string, batch:number) {
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const w = newWorld(0,rand);
  const c = getCompany(w,"test",0), cart = c.carts[0];
  const initial = c.coins;

  let trips=0, losses=0, previous=initial, peak=0, first=0, spring=0;
  let index=0, wait=0;
  const loop = loops[strategy] ?? loops.circuit;
  // Use the ordinary server actions and pay for upgrades, tolls and cargo.
  const run = (action:Action) => act(w,c,action,w.lastTick,1);
  function routes(start:string) {
    const paths = new Map([[start,{roads:[] as string[],time:0,fee:0}]]);
    for (let i=0;i<Object.keys(w.towns).length;i++) {
      let changed=false;
      for (const [town,p] of paths) for (const r of roadsFrom(town)) {
        const to = roadEnds(r).find(id=>id!==town)!;
        const time = p.time + roadMinutes(w,r,w.lastTick,1);
        if ((paths.get(to)?.time ?? Infinity)>time) {
          changed=true;
          paths.set(to,{roads:[...p.roads,r],time,fee:p.fee+(content.roads[r].toll??0)});
        }
      }
      if(!changed) break;
    }
    return paths;
  }
  for (let t=0;t<=year;t++) {
    tick(w,t*minute,1,rand);
    if (!cart.town || (t<wait && t!==year)) continue;
    const here=cart.town;
    for (const g of GOODS) if(cart.cargo[g]) run({type:"sell",cartId:1,good:g,qty:1000});
    if (trips) {
      const net=c.coins-previous;
      if(net<0) losses++;
      peak=Math.max(peak,net);
      if(trips===1) first=net;
    }
    previous=c.coins;
    if(t<=content.seasons.minutes) spring=c.coins-initial;
    if(t===year) break;
    if(cart.capacity<batch && c.coins>=initial+content.economy.upgradePrice) {
      run({type:"upgrade",cartId:1});
      previous=c.coins;
    }
    const paths=routes(here);
    if(here===loop[index]) index=(index+1)%loop.length;
    let to=loop[index], good=content.towns[here].makes[0], qty=Math.min(batch,cart.capacity);
    if(strategy==="ledger" || strategy==="explore" || strategy==="patient" || strategy==="scout") {
      let best=0;
      for(const d of marketOffers(w,c)[1].deals) {
        const p=paths.get(d.to)!;
        if(d.cost===null || d.cost+p.fee>c.coins) continue;
        const profit=d.gross-d.cost-p.fee;
        const score=strategy==="patient"?profit:profit/p.time;
        if(score>best) { best=score; to=d.to; good=d.good; qty=d.qty; }
      }
      if(strategy==="scout" && Object.keys(c.known).length<Object.keys(w.towns).length) {
        to=loop[index]; good=content.towns[here].makes[0]; qty=batch;
      } else if(strategy==="explore" && Object.keys(c.known).length<Object.keys(w.towns).length && c.coins>10) {
        to=[...paths.keys()].filter(k=>!c.known[k]).sort((a,b)=>paths.get(a)!.time-paths.get(b)!.time)[0];
        good=content.towns[here].makes[0]; qty=10;
      } else if(!best) {
        to=[...paths.keys()].filter(k=>k!==here && paths.get(k)!.fee<=c.coins)
          .sort((a,b)=>(c.known[a]?.at??-1)-(c.known[b]?.at??-1))[0];
        qty=0;
      }
    }
    const p=paths.get(to)!;
    if(t+p.time>year || c.coins<p.fee) break;
    const m={...w.towns[here].market[good]};
    let n=0, cash=c.coins-p.fee;
    while(n<qty && n<cart.capacity && m.stock>2 && cash>=buyPrice(m)) {
      cash-=buyPrice(m); m.stock--; n++;
    }
    if(n) run({type:"buy",cartId:1,good,qty:n});
    run({type:"send",cartId:1,roads:p.roads});
    trips++;
    wait=t+(strategy==="patient"?15:pause);
  }
  return {profit:previous-initial, trips, losses, peak, first, spring};
}

for (const name of (process.argv.slice(3).length ? process.argv.slice(3) : [...Object.keys(loops),"ledger","explore","patient","scout"])) {
  if (!(name in loops) && !["ledger","explore","patient","scout"].includes(name))
    throw new Error("Unknown strategy: "+name);
  for(const qty of batches) {
    // Adaptive strategies choose their own loads. Batch is their upgrade target.
    if (!(name in loops) && qty<10) continue;
    const runs=Array.from({length:seeds},(_,i)=>play(startSeed+i*17,name,qty));
    const avg=(key:keyof typeof runs[number])=>Math.round(runs.reduce((n,r)=>n+r[key],0)/seeds);
    const sorted=runs.map(r=>r.profit).sort((a,b)=>a-b);
    console.log(name,qty,"median", (sorted[Math.floor((seeds-1)/2)]+sorted[Math.floor(seeds/2)])/2,"spring",avg("spring"),"trips",avg("trips"),"losses",avg("losses"),"peak",avg("peak"),"first",avg("first"));
  }
}
