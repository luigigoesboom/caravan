import { usd } from "./company.js";

const get = id => document.getElementById(id);
export const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const narrow = matchMedia("(max-width: 900px)");
const desk = document.querySelector(".hud.right");
const port = document.querySelector(".hud.town");
const log = document.querySelector(".hud.left");
const handle = get("handle");
let level = 1;

function layout() {
  if (narrow.matches) {
    handle.after(port);
    desk.append(log);
  } else desk.before(port, log);
  document.body.dataset.sheet = level;
}
layout();
narrow.onchange = layout;
export function showSheet(size = 1) {
  level = size;
  document.body.dataset.sheet = level;
  if (narrow.matches) desk.scrollTop = 0;
}
let start;
handle.onpointerdown = e => {
  start = e.clientY;
  handle.setPointerCapture(e.pointerId);
};
handle.onpointerup = e => {
  const delta = start - e.clientY;
  showSheet(Math.abs(delta) < 24 ? (level+1)%3 : Math.max(0,Math.min(2,level+Math.sign(delta))));
};
handle.onclick = e => { if (!e.detail) showSheet((level+1)%3); };

export function toggle(id, value) {
  get(id).setAttribute("aria-pressed", String(value));
  return value;
}
let audio;
// A quiet swell under the horns. Pause the entire soundscape in hidden tabs.
function harbour() {
  const noise = audio.createBuffer(1,audio.sampleRate*5,audio.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i=0;i<samples.length;i++) samples[i]=(Math.random()*2-1)*(.6-.4*Math.cos(2*Math.PI*i/samples.length));
  const waves = audio.createBufferSource(), filter = audio.createBiquadFilter(), volume = audio.createGain();
  waves.buffer = noise;
  waves.loop = true;
  filter.frequency.value = 650;
  volume.gain.value = .045;
  waves.connect(filter).connect(volume).connect(audio.destination);
  waves.start();
}
document.addEventListener("visibilitychange",()=>{
  if (audio && get("sound").ariaPressed==="true") {
    if (document.hidden) audio.suspend();
    else audio.resume();
  }
});
get("sound").onclick = async () => {
  if (!window.AudioContext) return;
  if (!audio) { audio = new AudioContext(); harbour(); }
  if (get("sound").ariaPressed === "true") {
    await audio.suspend();
    toggle("sound",false);
  } else {
    await audio.resume();
    toggle("sound",true);
    chime("port");
  }
};
export function chime(kind) {
  if (audio?.state !== "running" || document.hidden) return;
  const horn = kind === "port";
  const notes = horn ? [110,165] : kind === "award" ? [392,494,587,784] : [659,880];
  notes.forEach((hz,i) => {
    const tone = audio.createOscillator(), gain = audio.createGain();
    const t = audio.currentTime + (horn ? 0 : i*.09);
    tone.frequency.value = hz;
    tone.type = horn ? "triangle" : "sine";
    gain.gain.setValueAtTime(0,t);
    gain.gain.linearRampToValueAtTime(.035,t+.04);
    gain.gain.exponentialRampToValueAtTime(.0001,t+(horn ? 1.1 : .35));
    tone.connect(gain).connect(audio.destination);
    tone.start(t);
    tone.stop(t+1.2);
  });
}

let cash, frame;
export function cashTo(value) {
  if (cash === value) return;
  const from = cash ?? value, start = performance.now();
  cash = value;
  cancelAnimationFrame(frame);
  function step(t) {
    const f = reduced.matches || from === value ? 1 : Math.min(1,(t-start)/420);
    get("coins").textContent = usd(Math.round(value+(from-value)*(1-f)**3));
    if (f < 1) frame = requestAnimationFrame(step);
  }
  step(start);
}

export function celebrate(text, spot) {
  const tag = document.createElement("strong");
  tag.className = spot ? "profit-pop" : "stamp";
  tag.textContent = text;
  if (spot) {
    tag.style.left = Math.max(78,Math.min(innerWidth-78,spot.x))+"px";
    tag.style.top = Math.max(76,spot.y-20)+"px";
  }
  document.body.append(tag);
  setTimeout(()=>tag.remove(),1900);
}

export function paintShip(cart,company,act) {
  const dialog = get("livery");
  get("hull").value = cart.hull ?? "#69daef";
  get("flag").value = company.flag ?? "#f2c46d";
  dialog.onclose = () => {
    if (dialog.returnValue === "save") act({type:"livery",cartId:cart.id,
      hull:get("hull").value,flag:get("flag").value});
  };
  dialog.returnValue = "";
  dialog.showModal();
}
