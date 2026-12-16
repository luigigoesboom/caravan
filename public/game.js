// Browser side: polls the server for state, draws the map, sends actions.
// All rules live on the server; this file only shows things and asks.

import { TILE, loadTiles, drawTile, drawBase, iconCanvas } from "./sprites.js";

const SCALE = 2;                  // screen pixels per tile pixel on the map canvas
const PX = TILE * SCALE;          // screen pixels per map tile
const TRADER_COLOR = "#d2c2f5";   // other merchants' wagons
const SELECTED_COLOR = "#f0c850";
const EMPTY_COLOR = "#c89060";

let C = null;           // fixed content from the server: map, goods, towns, roads
let GOODS = [];
let st = null;          // last state from the server
let clockOffset = 0;    // server time minus local time
let selected = 1;       // selected cart id
const cartSpots = [];   // where carts were drawn, for clicking
const traderSpots = [];  // where other merchants were drawn, for clicking
let ROUTES = {};        // road id -> tiles from its first town to its second

// --- Roads as lists of tiles

// A line of tiles where each step moves one tile sideways or up/down, never
// diagonally, so roads drawn tile by tile have no gaps.
function line([x0, y0], [x1, y1]) {
  const pts = [[x0, y0]];
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = Math.sign(x1 - x0), sy = Math.sign(y1 - y0);
  let ix = 0, iy = 0;
  while (ix < dx || iy < dy) {
    if ((0.5 + ix) / dx < (0.5 + iy) / dy) { x0 += sx; ix++; }
    else { y0 += sy; iy++; }
    pts.push([x0, y0]);
  }
  return pts;
}

function buildRoutes() {
  ROUTES = Object.fromEntries(Object.entries(C.roads).map(([id, road]) => {
    let pts = [];
    for (let i = 0; i < road.path.length - 1; i++) pts = pts.concat(line(road.path[i], road.path[i + 1]).slice(i ? 1 : 0));
    return [id, pts];
  }));
}

const roadEnds = id => id.split("-").slice(0, 2);
const otherEnd = (road, town) => roadEnds(road).find(t => t !== town) ?? town;

function routeOf(trip) {
  const pts = ROUTES[trip.road];
  return roadEnds(trip.road)[0] === trip.from ? pts : pts.slice().reverse();
}

function roadMinutes(road) {
  const r = C.roads[road];
  const winter = C.seasons.names[st.season] === "winter";
  return r.minutes * (r.kind === "pass" && winter ? C.seasons.passSlowdownInWinter : 1);
}

function dangerWord(d) {
  return d === 0 ? "safe" : d < 0.1 ? "some risk" : "dangerous";
}

// --- Server

const now = () => Date.now() + clockOffset;

let lastShown = "";

function accept(state) {
  st = state;
  clockOffset = state.now - Date.now();
  if (!st.company.carts.some(c => c.id === selected)) selected = st.company.carts[0].id;
  // Rebuilding the panels replaces their buttons, which can swallow a click
  // in progress, so only rebuild when something visible changed.
  const quotes = Object.entries(st.here).map(([town, q]) => [town, q.buy, q.sell]);
  const shown = JSON.stringify([st.company, quotes, st.season]);
  if (shown !== lastShown) { render(); lastShown = shown; }
  else if (openTrader) renderTown();   // merchants move even when nothing of yours changed
}

// Returns [ok, body], or null if the server could not be reached.
async function request(path, options) {
  try {
    const res = await fetch(path, options);
    return [res.ok, await res.json()];
  } catch {
    showError("Can't reach the server.");
    return null;
  }
}

async function refresh() {
  const r = await request("/api/state");
  if (r && r[0]) accept(r[1]);
}

async function act(action) {
  showError("");
  const r = await request("/api/act", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(action),
  });
  if (!r) return;
  if (!r[0]) return showError(r[1].error);
  accept(r[1]);
}

// --- DOM helpers

function el(tag, { dataset, ...props } = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  Object.assign(node.dataset, dataset);  // node.dataset itself is read-only
  for (const c of children) node.append(c);
  return node;
}

function button(label, onclick, extra = {}) {
  return el("button", { textContent: label, onclick, ...extra });
}

function showError(text) {
  document.getElementById("error").textContent = text;
}

function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function ago(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} h ago`;
}

function time(at) {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

const goodIcon = g => iconCanvas(C.goods[g].icon, g === "spice" ? C.goods[g].color : null);
const load = cart => GOODS.reduce((s, g) => s + cart.cargo[g], 0);
const townName = id => C.towns[id].name;

// --- Panels

function render() {
  const c = st.company;
  document.getElementById("coins").textContent = c.coins;
  document.getElementById("season").textContent = C.seasons.names[st.season];

  document.getElementById("carts").replaceChildren(...c.carts.map(cart => {
    const where = cart.town
      ? townName(cart.town)
      : el("span", {}, `to ${townName(cart.trip.to)} `, el("span", { className: "eta", dataset: { arrive: cart.trip.arriveAt } }));
    return el("button", {
      className: `cart-row${cart.id === selected ? " selected" : ""}`,
      onclick: () => { selected = cart.id; render(); },
    }, `Cart ${cart.id} · `, where, ` · ${load(cart)}/${cart.capacity}`);
  }));

  renderCart(c.carts.find(k => k.id === selected));
  renderTown();

  document.getElementById("log").replaceChildren(...c.log.map(entry =>
    el("li", { className: entry.text.startsWith("News") ? "news" : "" }, el("time", { textContent: time(entry.at) }), ...linkify(entry.text))));
  updateClocks();
}

function renderCart(cart) {
  const panel = document.getElementById("cart-panel");
  if (!cart.town) {
    const cargo = GOODS.filter(g => cart.cargo[g]).map(g => `${cart.cargo[g]} ${g}`).join(", ") || "empty";
    let at = cart.trip.to;
    const later = (cart.plan ?? []).map(r => townName(at = otherEnd(r, at)));
    panel.replaceChildren(
      el("h2", { textContent: `Cart ${cart.id} on ${C.roads[cart.trip.road].name}` }),
      el("p", {}, `Heading to ${townName(cart.trip.to)}, arrives in `, el("span", { className: "eta", dataset: { arrive: cart.trip.arriveAt } }), "."),
      later.length ? el("p", {}, `Then on to ${later.join(" → ")}.`) : "",
      el("p", { className: "muted", textContent: `Carrying: ${cargo}` }),
      later.length ? el("div", { className: "row" }, button(`Stop in ${townName(cart.trip.to)}`, () => act({ type: "stop", cartId: cart.id }))) : "",
    );
    return;
  }

  const town = C.towns[cart.town];
  const quote = st.here[cart.town];
  const id = cart.id;
  const rows = GOODS.map(g => el("tr", {},
    el("td", {}, goodLink(g, goodKind(town, g))),
    el("td", { textContent: quote.buy[g] }),
    el("td", { textContent: quote.sell[g] }),
    el("td", { textContent: cart.cargo[g] || "" }),
    el("td", { className: "actions" },
      button("+1", () => act({ type: "buy", cartId: id, good: g, qty: 1 })),
      button("+5", () => act({ type: "buy", cartId: id, good: g, qty: 5 })),
      button("-1", () => act({ type: "sell", cartId: id, good: g, qty: 1 })),
      button("all", () => act({ type: "sell", cartId: id, good: g, qty: Math.max(1, cart.cargo[g]) }))),
  ));

  panel.replaceChildren(
    el("h2", { textContent: `Cart ${id} in ${town.name} · ${load(cart)}/${cart.capacity}` }),
    el("p", { className: "legend" }, el("span", { className: "made", textContent: "made here" }), " · ", el("span", { className: "wanted", textContent: "wanted here" })),
    el("table", {},
      el("tr", {}, ...["good", "buy", "sell", "have", ""].map(h => el("th", { textContent: h }))),
      ...rows),
    el("p", { className: "muted hint", textContent: "Click a town on the map to see what you know about it and travel there." }),
    el("div", { className: "row" },
      button(`New cart (${C.prices.cart})`, () => act({ type: "buyCart", cartId: id })),
      button(`Bigger cart (${C.prices.upgrade})`, () => act({ type: "upgrade", cartId: id }))),
  );
}

const goodKind = (town, g) => (town.makes.includes(g) ? "made" : town.needs.includes(g) ? "wanted" : "");

// --- Side panel: a town (click it on the map) or a good (click its name anywhere)

let openTown = null;
let openGood = null;
let openTrader = null;   // trader id

function openTownPanel(id) {
  openTown = id; openGood = null; openTrader = null;
  renderTown();
}

function openGoodPanel(g) {
  openGood = g; openTown = null; openTrader = null;
  renderTown();
}

function openTraderPanel(id) {
  openTrader = id; openTown = null; openGood = null;
  renderTown();
}

// Turn town names and goods inside a log line into links that open their panel.
let linkPattern = null;
function linkify(text) {
  linkPattern ??= new RegExp(`\\b(${[...Object.values(C.towns).map(t => t.name), ...GOODS].join("|")})\\b`, "g");
  const townByName = Object.fromEntries(Object.entries(C.towns).map(([id, t]) => [t.name, id]));
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(linkPattern)) {
    parts.push(text.slice(last, m.index));
    const word = m[0], town = townByName[word];
    parts.push(town
      ? el("button", { className: "link town-link", textContent: word, onclick: () => openTownPanel(town) })
      : el("button", { className: "link", textContent: word, onclick: () => openGoodPanel(word) }));
    last = m.index + word.length;
  }
  parts.push(text.slice(last));
  return parts;
}

// Another merchant: what anyone on the road could see. Their purse and cargo stay hidden.
function renderTrader(panel) {
  const t = st.traders.find(k => k.id === openTrader);
  if (!t) { openTrader = null; panel.hidden = true; return; }
  const where = t.town
    ? el("p", {}, "Resting in ", el("button", { className: "link town-link", textContent: townName(t.town), onclick: () => openTownPanel(t.town) }), ".")
    : el("p", {}, `On ${C.roads[t.trip.road].name}, from ${townName(t.trip.from)} to `,
        el("button", { className: "link town-link", textContent: townName(t.trip.to), onclick: () => openTownPanel(t.trip.to) }),
        ", arrives in ", el("span", { className: "eta", dataset: { arrive: t.trip.arriveAt } }), ".");
  panel.replaceChildren(
    el("div", { className: "title" },
      el("strong", { textContent: t.name }),
      button("×", () => openTraderPanel(null), { className: "close", title: "Close" })),
    el("p", { className: "muted", textContent: "A merchant working the same roads as you." }),
    where,
  );
  updateClocks();
}

// A good's icon and name; clicking it shows where it is cheap or dear.
function goodLink(g, className = "") {
  return el("button", { className: `link ${className}`, title: `Where to buy and sell ${g}`, onclick: () => openGoodPanel(g) }, goodIcon(g), ` ${g}`);
}

// Cheapest route by `cost(road)`, as a list of road ids (null if unreachable).
function bestRoute(from, to, cost) {
  const dist = { [from]: 0 }, via = {}, done = new Set();
  while (true) {
    let t = null;
    for (const k in dist) if (!done.has(k) && (t === null || dist[k] < dist[t])) t = k;
    if (t === null) return null;
    if (t === to) break;
    done.add(t);
    for (const r of Object.keys(C.roads)) {
      if (!roadEnds(r).includes(t)) continue;
      const n = otherEnd(r, t), d = dist[t] + cost(r);
      if (dist[n] === undefined || d < dist[n]) { dist[n] = d; via[n] = r; }
    }
  }
  const roads = [];
  for (let t = to; t !== from; t = otherEnd(via[t], t)) roads.unshift(via[t]);
  return roads;
}

function routeSummary(from, roads) {
  let at = from;
  const stops = roads.map(r => (at = otherEnd(r, at)));
  const minutes = roads.reduce((s, r) => s + roadMinutes(r), 0);
  const tolls = roads.reduce((s, r) => s + (C.roads[r].toll ?? 0), 0);
  const danger = Math.max(...roads.map(r => C.roads[r].danger));
  const snow = C.seasons.names[st.season] === "winter" && roads.some(r => C.roads[r].kind === "pass");
  const way = roads.length === 1 ? `by ${C.roads[roads[0]].name}` : `via ${stops.slice(0, -1).map(townName).join(", ")}`;
  const bits = [way, clock((minutes * 60000) / st.speed), dangerWord(danger)];
  if (tolls) bits.push(`toll ${tolls}`);
  if (snow) bits.push("snow");
  return bits.join(" · ");
}

function travelOptions(cart, id) {
  if (!cart.town) return [el("p", { className: "muted", textContent: `Cart ${cart.id} is on the road to ${townName(cart.trip.to)}.` })];
  if (cart.town === id) return [el("p", { className: "muted", textContent: `Cart ${cart.id} is here. Trade in the cart panel.` })];
  const fastest = bestRoute(cart.town, id, r => roadMinutes(r));
  if (!fastest) return [el("p", { className: "muted", textContent: "No road leads there." })];
  // Safest: avoid danger first, time breaks ties.
  const safest = bestRoute(cart.town, id, r => roadMinutes(r) + C.roads[r].danger * 10000);
  const options = [["Fastest", fastest]];
  if (safest.join() !== fastest.join()) options.push(["Safest", safest]);
  else options[0][0] = "Go";
  return [el("div", { className: "roads" }, ...options.map(([name, roads]) =>
    button(`${name} · ${routeSummary(cart.town, roads)}`, () => act({ type: "send", cartId: cart.id, roads }), { className: "road" })))];
}

function heardSpan(s, live) {
  return live ? el("span", { textContent: "live" }) : el("span", { className: "ago", dataset: { at: s.at } });
}

function renderTown() {
  const panel = document.getElementById("town-panel");
  panel.hidden = !openTown && !openGood && !openTrader;
  if (openGood) return renderGood(panel);
  if (openTrader) return renderTrader(panel);
  if (!openTown) return;
  const id = openTown, town = C.towns[id];
  const live = st.here[id];                       // a cart stands here: prices are live
  const s = live ?? st.company.known[id];
  const cart = st.company.carts.find(k => k.id === selected);
  const goodsLine = (label, list, cls) => el("p", { className: "goods-line" },
    el("span", { className: "muted", textContent: label }), ...list.map(g => goodLink(g, cls)));

  const prices = s
    ? el("table", {},
        el("tr", {}, ...["good", "buy", "sell", "you carry"].map(h => el("th", { textContent: h }))),
        ...GOODS.filter(g => s.buy[g] !== undefined).map(g => el("tr", {},
          el("td", {}, goodLink(g, goodKind(town, g))),
          el("td", { textContent: s.buy[g] }),
          el("td", { textContent: s.sell[g] }),
          el("td", { className: "muted", textContent: cart.cargo[g] || "" }))))
    : el("p", { className: "muted", textContent: "No news yet. Send a cart there to find out." });

  panel.replaceChildren(
    el("div", { className: "title" },
      el("strong", { textContent: town.name }),
      button("×", () => openTownPanel(null), { className: "close", title: "Close" })),
    goodsLine("makes ", town.makes, "made"),
    goodsLine("wants ", town.needs, "wanted"),
    el("h2", { className: "sub" }, "prices · ", s ? heardSpan(s, live) : "unknown"),
    prices,
    el("h2", { className: "sub", textContent: `travel · cart ${cart.id}` }),
    ...travelOptions(cart, id),
  );
  updateClocks();
}

// Everything your notes say about one good, cheapest to buy first.
function renderGood(panel) {
  const g = openGood;
  const rows = Object.keys(C.towns)
    .map(id => ({ id, live: !!st.here[id], s: st.here[id] ?? st.company.known[id] }))
    .filter(r => r.s && r.s.buy[g] !== undefined)
    .sort((a, b) => a.s.buy[g] - b.s.buy[g]);
  const cheapest = rows[0]?.id;
  const dearest = rows.slice().sort((a, b) => b.s.sell[g] - a.s.sell[g])[0]?.id;
  const unknown = Object.keys(C.towns).filter(id => !rows.some(r => r.id === id));
  const makers = Object.values(C.towns).filter(t => t.makes.includes(g)).map(t => t.name);
  const wanters = Object.values(C.towns).filter(t => t.needs.includes(g)).map(t => t.name);

  panel.replaceChildren(
    el("div", { className: "title" },
      el("strong", {}, goodIcon(g), ` ${g}`),
      button("×", () => openGoodPanel(null), { className: "close", title: "Close" })),
    el("p", { className: "goods-line" }, el("span", { className: "muted", textContent: "made in " }), el("span", { className: "made", textContent: makers.join(", ") || "nowhere" })),
    el("p", { className: "goods-line" }, el("span", { className: "muted", textContent: "wanted in " }), el("span", { className: "wanted", textContent: wanters.join(", ") || "nowhere" })),
    el("h2", { className: "sub", textContent: "what you've heard" }),
    rows.length
      ? el("table", {},
          el("tr", {}, ...["town", "buy", "sell", "heard"].map(h => el("th", { textContent: h }))),
          ...rows.map(({ id, live, s }) => el("tr", {},
            el("td", {}, el("button", { className: "link", textContent: townName(id), onclick: () => openTownPanel(id) })),
            el("td", { className: id === cheapest ? "made" : "", textContent: s.buy[g] }),
            el("td", { className: id === dearest ? "wanted" : "", textContent: s.sell[g] }),
            el("td", { className: "muted" }, heardSpan(s, live)))))
      : el("p", { className: "muted", textContent: "You haven't heard any prices for it yet." }),
    unknown.length ? el("p", { className: "muted hint", textContent: `No news from ${unknown.map(townName).join(", ")}.` }) : "",
  );
  updateClocks();
}

function updateClocks() {
  const t = now();
  for (const span of document.querySelectorAll(".eta")) span.textContent = clock(Number(span.dataset.arrive) - t);
  for (const span of document.querySelectorAll(".ago")) span.textContent = ago(t - Number(span.dataset.at));
}

// --- Map: fills the window. Drag to pan, scroll to zoom.

const canvas = document.getElementById("map");
const ctx = canvas.getContext("2d");
let base = null;                       // the still parts of the map, PX pixels per tile
const cam = { x: 0, y: 0, z: 1 };      // view's top-left in base pixels; z = screen px per base px
let dpr = 1;

// Where a cart is, in tiles (fractional while travelling). Waiting carts line
// up in a row `row` tiles below the town's road end (negative = above the houses).
function cartPosition(cart, index, t, row = 0) {
  if (cart.town) {
    const [x, y] = C.towns[cart.town].pos;
    return [x - 1 + (index % 3), y + row + Math.sign(row || 1) * Math.floor(index / 3)];
  }
  const { departAt, arriveAt } = cart.trip;
  const pts = routeOf(cart.trip);
  const p = Math.min(1, Math.max(0, (t - departAt) / (arriveAt - departAt))) * (pts.length - 1);
  const i = Math.min(Math.floor(p), pts.length - 2), k = p - i;
  return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k];
}

const zoomLimits = () => {
  const fit = Math.min(innerWidth / base.width, innerHeight / base.height);
  return [fit, 3];
};

// Keep the map on screen: centred when it is smaller than the window, else no empty edges.
function clampCamera() {
  const [lo, hi] = zoomLimits();
  cam.z = Math.min(hi, Math.max(lo, cam.z));
  const vw = innerWidth / cam.z, vh = innerHeight / cam.z;
  cam.x = vw >= base.width ? (base.width - vw) / 2 : Math.min(Math.max(cam.x, 0), base.width - vw);
  cam.y = vh >= base.height ? (base.height - vh) / 2 : Math.min(Math.max(cam.y, 0), base.height - vh);
}

function resize() {
  dpr = devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  clampCamera();
}

function toScreen(bx, by) {
  return [(bx - cam.x) * cam.z, (by - cam.y) * cam.z];
}

function label(text, bx, by) {
  const [x, y] = toScreen(bx, by);
  ctx.font = "500 13px ui-monospace, Consolas, monospace";
  ctx.textAlign = "center";
  ctx.lineWidth = 4; ctx.strokeStyle = "#1b1d1f"; ctx.strokeText(text, x, y);
  ctx.fillStyle = "#ece4cf"; ctx.fillText(text, x, y);
}

function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#1b1d1f";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  // Map space: base pixels, moved and scaled by the camera.
  ctx.setTransform(dpr * cam.z, 0, 0, dpr * cam.z, -cam.x * dpr * cam.z, -cam.y * dpr * cam.z);
  ctx.drawImage(base, 0, 0);
  // The selected cart's road ahead, including the rest of its route.
  const sel = st?.company.carts.find(k => k.id === selected);
  if (sel?.trip) {
    ctx.fillStyle = "rgba(240, 200, 80, 0.35)";
    let at = sel.trip.from;
    for (const r of [sel.trip.road, ...(sel.plan ?? [])]) {
      const pts = roadEnds(r)[0] === at ? ROUTES[r] : ROUTES[r].slice().reverse();
      for (const [x, y] of pts) ctx.fillRect((x + 0.25) * PX, (y + 0.25) * PX, PX / 2, PX / 2);
      at = otherEnd(r, at);
    }
  }
  if (openTown) {
    const t = C.towns[openTown];
    ctx.strokeStyle = SELECTED_COLOR;
    ctx.lineWidth = 2;
    ctx.strokeRect((t.pos[0] - 1.2) * PX, (t.pos[1] - 1.2) * PX, (t.look.length + 0.4) * PX, 1.4 * PX);
  }
  cartSpots.length = 0;
  traderSpots.length = 0;
  if (st) {
    const t = now();
    const traderIndex = {};
    for (const trader of st.traders) {
      const i = trader.town ? (traderIndex[trader.town] = (traderIndex[trader.town] ?? -1) + 1) : 0;
      const [x, y] = cartPosition(trader, i, t, -2);
      if (trader.id === openTrader) {
        ctx.strokeStyle = SELECTED_COLOR;
        ctx.lineWidth = 2;
        ctx.strokeRect(Math.round(x * PX) - 2, Math.round(y * PX) - 2, PX + 4, PX + 4);
      }
      drawTile(ctx, "wagon", Math.round(x * PX), Math.round(y * PX), PX, TRADER_COLOR);
      traderSpots.push({ id: trader.id, x: x + 0.5, y: y + 0.5 });
    }
    const idleIndex = {};
    for (const cart of st.company.carts) {
      const i = cart.town ? (idleIndex[cart.town] = (idleIndex[cart.town] ?? -1) + 1) : 0;
      const [x, y] = cartPosition(cart, i, t);
      const top = GOODS.filter(g => cart.cargo[g]).sort((a, b) => cart.cargo[b] - cart.cargo[a])[0];
      const tint = cart.id === selected ? SELECTED_COLOR : top ? C.goods[top].color : EMPTY_COLOR;
      drawTile(ctx, "wagon", Math.round(x * PX), Math.round(y * PX), PX, tint);
      cartSpots.push({ id: cart.id, x: x + 0.5, y: y + 0.5 });
    }
  }
  // Screen space: labels stay the same size at any zoom.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const t of Object.values(C.towns)) label(t.name, (t.pos[0] + 0.5) * PX, (t.pos[1] + 1.9) * PX);
  requestAnimationFrame(draw);
}

// A press that moves less than this is a click (select a cart), not a drag.
const DRAG_THRESHOLD = 4;
let press = null;

canvas.addEventListener("pointerdown", e => {
  press = { x: e.clientX, y: e.clientY, camX: cam.x, camY: cam.y, dragging: false };
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener("pointermove", e => {
  if (!press) { canvas.style.cursor = hitAt(e.clientX, e.clientY) ? "pointer" : ""; return; }
  const dx = e.clientX - press.x, dy = e.clientY - press.y;
  if (!press.dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
  press.dragging = true;
  canvas.classList.add("dragging");
  cam.x = press.camX - dx / cam.z;
  cam.y = press.camY - dy / cam.z;
  clampCamera();
});

canvas.addEventListener("pointerup", e => {
  canvas.classList.remove("dragging");
  const wasClick = press && !press.dragging;
  press = null;
  if (!wasClick) return;
  const hit = hitAt(e.clientX, e.clientY);
  if (hit?.cart) { selected = hit.cart; render(); }
  else if (hit?.trader) openTraderPanel(hit.trader);
  else openTownPanel(hit?.town ?? null);   // clicking empty map closes the town panel
});

// Your carts first, then towns (houses and name label).
function hitAt(clientX, clientY) {
  const tx = (cam.x + clientX / cam.z) / PX, ty = (cam.y + clientY / cam.z) / PX;
  // Wagons are small when zoomed out: never less than about 14 screen pixels from centre.
  const r = Math.max(0.7, 14 / (PX * cam.z));
  const near = s => Math.abs(s.x - tx) < r && Math.abs(s.y - ty) < r;
  const cart = cartSpots.find(near);
  if (cart) return { cart: cart.id };
  const trader = traderSpots.find(near);
  if (trader) return { trader: trader.id };
  const town = Object.entries(C.towns).find(([, t]) =>
    tx >= t.pos[0] - 1.3 && tx <= t.pos[0] - 0.7 + t.look.length && ty >= t.pos[1] - 1.3 && ty <= t.pos[1] + 2.2);
  return town ? { town: town[0] } : null;
}

// Zoom around the cursor: the point under it stays put.
canvas.addEventListener("wheel", e => {
  e.preventDefault();
  const bx = cam.x + e.clientX / cam.z, by = cam.y + e.clientY / cam.z;
  cam.z *= Math.exp(-e.deltaY * 0.0015);
  clampCamera();
  cam.x = bx - e.clientX / cam.z;
  cam.y = by - e.clientY / cam.z;
  clampCamera();
}, { passive: false });

addEventListener("resize", resize);

// --- Start

const [, loaded] = (await request("/api/content")) ?? [];
if (loaded) {
  C = loaded;
  GOODS = Object.keys(C.goods);
  buildRoutes();
  await loadTiles();
  base = new OffscreenCanvas(C.map.width * PX, C.map.height * PX);
  drawBase(base.getContext("2d"), C, ROUTES, SCALE);
  // Start zoomed so the map covers the window, looking at the middle.
  cam.z = Math.max(innerWidth / base.width, innerHeight / base.height);
  cam.x = (base.width - innerWidth / cam.z) / 2;
  cam.y = (base.height - innerHeight / cam.z) / 2;
  resize();

  setInterval(refresh, 2000);
  // Countdowns and "heard N min ago" tick between polls without rebuilding any buttons.
  setInterval(() => { if (st) updateClocks(); }, 1000);
  await refresh();
  requestAnimationFrame(draw);
}
