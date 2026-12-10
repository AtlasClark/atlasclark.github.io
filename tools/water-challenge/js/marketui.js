/* The Wet Street Exchange tab (rev 1.56.0): the players' pets as stocks. A ticker tape, the
   board of listed pets (a water-level sparkline of the price after each race), the desk (a
   chart drawn as a tank of water, invest and sell), your own pets (list them, see the
   kickback pot) and your portfolio. Rules are market.js; the saving is shop.js. */

import * as C from "./config.js";
import { S } from "./model.js";
import * as store from "./store.js";
import { $, esc } from "./util.js";
import { stocks, stockOf, stockKey, holdings, worth, kickback, listBlock, priceSeries, symOf, racesOf, investorsOf } from "./market.js";
import { buyBlock, sellBlock, stockBuy, stockSell, listPet } from "./shop.js";
import { petLabel, isGrave, penOf } from "./pets.js";
import { canRace, rankOf } from "./race.js";
import { shownShells } from "./reveal.js";
import { setMsg, setHtml, ui, purseHtml, ensureIcons } from "./ui.js";
import { shopFor } from "./shopui.js";

const PICK_KEY = "awc-market";
let hooks = null, busy = false, raf = 0;
const pick = { key: "", amt: 10 };
try { Object.assign(pick, JSON.parse(localStorage.getItem(PICK_KEY) || "{}")); } catch { }
const keep = () => { try { localStorage.setItem(PICK_KEY, JSON.stringify(pick)); } catch { } };

const shells = n => n + " shell" + (n === 1 ? "" : "s");
const one = n => (Math.round(n * 10) / 10).toFixed(1);                 /* values to one decimal (rev 1.57.1) */
const sharesTxt = u => u.toFixed(2) + (u.toFixed(2) === "1.00" ? " share" : " shares");   /* shares run small: two decimals */
const px = n => n.toFixed(2);
const pct = v => (v > 0 ? "+" : v < 0 ? "&minus;" : "") + Math.abs(v).toFixed(1) + "%";
const tide = v => v > 0.005 ? "up" : v < -0.005 ? "down" : "flat";
const gainTxt = g => Math.abs(g) < 0.05 ? "even" : (g > 0 ? "+" : "&minus;") + Math.abs(g).toFixed(1);
const fresh = p => (p && S.participants.find(q => q.name === p.name)) || p;
const icon = k => penOf(k) > 0 ? '<i class="pi pi-' + k + '"></i>' : '';

export function initMarket(h) {
  hooks = h;
  $("mkList").addEventListener("click", e => {
    const r = e.target.closest("[data-key]");
    if (!r) return;
    pick.key = r.dataset.key; keep(); renderMarket();
  });
  $("mkDesk").addEventListener("click", e => {
    const a = e.target.closest("[data-amt]"), act = e.target.closest("[data-act]");
    if (a) { const v = a.dataset.amt === "max" ? maxBuy() : Number(a.dataset.amt); if (v > 0) { pick.amt = v; $("mkAmt").value = v; keep(); renderTradeBits(); } }
    else if (act) trade(act.dataset.act);
  });
  $("mkDesk").addEventListener("input", e => {
    if (e.target.id !== "mkAmt") return;
    pick.amt = Math.max(0, Math.floor(Number(e.target.value) || 0)); keep(); renderTradeBits();
  });
  $("mkMine").addEventListener("click", e => {
    const b = e.target.closest("[data-list]");
    if (b) list(b.dataset.list === "pick" ? Number($("mkPick").value) : Number(b.dataset.list), b.dataset.on === "1");
    const v = e.target.closest("[data-view]");
    if (v) { pick.key = v.dataset.view; keep(); renderMarket(); $("mkDesk").scrollIntoView({ behavior: "smooth", block: "start" }); }
  });
  $("mkTape").addEventListener("click", e => {
    const t = e.target.closest("[data-key]");
    if (t) { pick.key = t.dataset.key; keep(); }
    hooks.openTab();
  });
  $("mkHold").addEventListener("click", e => { const r = e.target.closest("[data-key]"); if (r) { pick.key = r.dataset.key; keep(); renderMarket(); } });
  $("mkBalance").addEventListener("click", e => { if (e.target.closest("[data-act=whoami]")) hooks.whoAmI(); });
  window.addEventListener("resize", () => { if (ui.tab === "market") { paintSparks(); paintChart(); } });
}

const maxBuy = () => { const p = shopFor(); return p ? Math.min(C.MARKET.maxTrade, shownShells(p)) : 0; };
/* The stock on the desk: the one picked, else the first listed. */
function current() {
  const all = stocks();
  return all.find(s => s.key === pick.key) || all.find(s => s.listed) || all[0] || null;
}

export function renderMarket() {
  ensureIcons();
  const p = shopFor();
  setHtml("mkBalance", purseHtml(p));
  renderBoard(p);
  renderDesk(p);
  renderMine(p);
  renderHold(p);
  paintSparks();
  paintChart();
  if (!raf && ui.tab === "market" && !still()) raf = requestAnimationFrame(loop);
}

/* The ticker under the page header, on every tab (rev 1.58.0; it was the Exchange tab's own).
   Hidden while nothing is listed. ui.js render() calls it each time. */
export function renderTape() {
  const live = stocks().filter(s => s.listed);
  $("mkTape").hidden = !live.length;
  if (!live.length) return;
  const bits = live.map(s => '<span class="mk-tk ' + tide(s.move) + '" data-key="' + esc(s.key) + '"><b>' + esc(s.sym) + '</b> ' + px(s.now.price) +
    ' <i>' + (s.move >= 0 ? "&#9650;" : "&#9660;") + pct(s.move) + '</i></span>').join('<span class="mk-wave">&#8776;</span>');
  setHtml("mkTape", '<div class="mk-roll">' + bits + '<span class="mk-wave">&#8776;</span>' + bits + '<span class="mk-wave">&#8776;</span></div>');
  /* a steady speed however many stocks are listed (rev 1.63.0; it was the whole tape in 60 s, ~58 px/s with 38 listed) */
  const roll = $("mkTape").querySelector(".mk-roll"), half = roll ? roll.scrollWidth / 2 : 0;
  if (half > 0) {
    const secs = Math.max(30, Math.round(half / TAPE_SPEED)) + "s";
    if (roll.style.animationDuration !== secs) roll.style.animationDuration = secs;
  }
}
const TAPE_SPEED = 28;                                     /* px a second */

function renderBoard(p) {
  const held = p ? holdings(p) : {}, cur = current(), all = stocks().filter(s => s.listed || held[s.key]);
  setHtml("mkList", all.length ? all.map(s =>
    '<button type="button" class="mk-row' + (cur && s.key === cur.key ? " on" : "") + (s.listed && s.alive ? "" : " off") + '" data-key="' + esc(s.key) + '">' +
      '<span class="mk-pet">' + icon(s.k) + '</span>' +
      '<span class="mk-id"><b>' + esc(s.sym) + '</b><span>' + esc(s.name) + (s.listed ? s.alive ? '' : ' &middot; drowned' : ' &middot; off the board, frozen') + '</span></span>' +
      '<canvas class="mk-spark" data-spark="' + esc(s.key) + '" aria-hidden="true"></canvas>' +
      '<span class="mk-px"><b>' + px(s.now.price) + '</b><span class="' + tide(s.move) + '">' + pct(s.move) + '</span></span>' +
      (held[s.key] ? '<span class="mk-own" title="You hold some"><span class="shellico sm"></span></span>' : '<span class="mk-own"></span>') + '</button>').join("")
    : '<p class="dim">No pets listed yet. List one of yours below and invite the team to invest.</p>');
}

function renderDesk(p) {
  const s = current();
  $("mkDesk").hidden = !s;
  if (!s) return;
  const n = s.now, kb = kickback(s.p, s.k), h = p ? holdings(p)[s.key] : null;
  setHtml("mkHead", '<p class="eyebrow">' + esc(s.sym) + ' &middot; owned by ' + esc(s.owner) + '</p><h2>' + icon(s.k) + esc(s.name) + '</h2>' +
    '<p class="mk-big"><b>' + px(n.price) + '</b> ' + (s.frozen ? '<span class="flat">off the board &middot; price frozen</span>'
      : '<span class="' + tide(s.move) + '">' + (s.move >= 0 ? "high tide &#9650; " : "low tide &#9660; ") + pct(s.move) + ' today</span>') + '</p>');
  setHtml("mkForm", '<span title="Its stats now">rank <b>' + rankOf(n.rank) + '</b></span>' +
    (n.races ? '<span title="How its results stack up against the classes it ran in">races like <b>' + rankOf(Math.round(n.perf)) + '</b></span>' : '') +
    '<span><b>' + n.races + '</b> race' + (n.races === 1 ? '' : 's') + '</span>' +
    (n.races ? '<span>average place <b>' + n.avg.toFixed(1) + '</b>' + (n.races > C.MARKET.avgOf ? ' <span class="dim">(last ' + C.MARKET.avgOf + ')</span>' : '') + '</span>' : '') +
    '<span><b>' + n.week + '</b> this week' + (n.activity < 1 ? ' <span class="dim">&middot; idle pets slip</span>' : '') + '</span>' +
    '<span>' + kb.investors + ' investor' + (kb.investors === 1 ? '' : 's') + '</span>');
  const w = h ? worth(h) : null;
  setHtml("mkPos", h ? 'Your stake is worth <b>' + one(w.value) + ' shells</b>' + (Math.abs(w.value - w.cash) >= 0.05 ? ' <span class="dim">(sells for ' + w.cash + ')</span>' : '') + ' &middot; <span class="' + tide(w.gain) + '">' + gainTxt(w.gain) + '</span> on ' + shells(Math.round(h.paid)) + ' put in'
    : p && s.owner === p.name ? 'Your own pet. Race it to collect its pot: <b>' + kb.pot.toFixed(1) + '</b> shells waiting.'
    : 'You hold none. ' + Math.round(C.MARKET.fee * 100) + '% of what you put in goes to ' + esc(s.owner) + '&rsquo;s kickback pot.');
  const inv = investorsOf(s.owner, s.k), all = inv.reduce((a, x) => a + x.units, 0);
  setHtml("mkInv", inv.length ? '<p class="eyebrow">Investors &middot; ' + sharesTxt(all) + ' held</p><ul class="mk-inv-list">' + inv.map(x =>
      '<li' + (p && x.name === p.name ? ' class="me"' : '') + '><b>' + esc(x.name) + '</b><span>' + sharesTxt(x.units) + '</span>' +
      '<span class="dim">' + Math.round(x.units / all * 100) + '% &middot; ' + one(x.units * n.price) + ' shells</span></li>').join("") + '</ul>'
    : '<p class="dim mk-inv-none">No investors yet.</p>');
  if (document.activeElement !== $("mkAmt")) $("mkAmt").value = pick.amt || "";
  renderTradeBits();
}

/* The buttons and the hint under them follow the amount as it is typed. */
function renderTradeBits() {
  const p = shopFor(), s = current();
  if (!s) return;
  const h = p ? holdings(p)[s.key] : null, mine = !!p && s.owner === p.name;
  const bwhy = !p ? "Set your glass first." : busy ? "" : buyBlock(fresh(p), s.key, pick.amt);
  const swhy = !p || !h || busy ? "" : sellBlock(fresh(p), s.key, pick.amt);
  $("mkBuy").disabled = busy || !!bwhy;
  $("mkBuy").textContent = "Invest " + shells(pick.amt || 0);
  $("mkBuy").hidden = mine;
  $("mkSell").disabled = busy || !h || !!swhy;
  $("mkSell").textContent = "Sell " + shells(pick.amt || 0);
  $("mkSellAll").disabled = busy || !h || !!(p && sellBlock(fresh(p), s.key, 0));
  $("mkSellAll").hidden = $("mkSell").hidden = !h;
  $("mkNote").textContent = mine ? "" : !pick.amt ? "" : !h ? bwhy : bwhy && swhy ? bwhy : "";
}

/* Your own pets: the ones on the exchange (or once were) with their kickback pot, and a
   picker to list another. */
function renderMine(p) {
  if (!p) { setHtml("mkMine", '<p class="dim">Set your glass to list your pets.</p>'); return; }
  const listed = stocks().filter(s => s.owner === p.name), on = new Set(listed.filter(s => s.listed).map(s => s.k));
  const can = Object.keys(p.pets || {}).map(Number).filter(k => k < C.PET_MAX && canRace(k) && !isGrave(p, k) && !listed.some(x => x.k === k))   /* a pet once listed has its own row and List button */
    .sort((a, b) => racesOf(p, b).length - racesOf(p, a).length || a - b);
  const picker = on.size >= C.MARKET.maxListed ? '<p class="dim mk-one">' + C.MARKET.maxListed + ' pets on the exchange at a time. Take one off to list another.</p>' : can.length ? '<div class="mk-listpick"><select id="mkPick" aria-label="Pet to list">' +
      can.map(k => { const n = racesOf(p, k).length; return '<option value="' + k + '">' + esc(petLabel(k)) + (n ? ' (' + n + ' race' + (n === 1 ? '' : 's') + ')' : '') + '</option>'; }).join("") +
      '</select><button type="button" class="btn primary small" data-list="pick" data-on="1">List it</button></div>' : '';
  const rows = listed.map(s => s.k).sort((a, b) => on.has(b) - on.has(a) || a - b).map(k => {
    const s = listed.find(x => x.k === k), live = on.has(k), kb = s ? kickback(p, k) : null;
    return '<li class="' + (live ? "on" : "") + '">' + icon(k) + '<span class="mk-id"><b>' + esc(petLabel(k)) + '</b><span>' +
      (s ? esc(s.sym) + ' &middot; ' + px(s.now.price) + (live ? '' : ' &middot; off the board, price frozen') : 'not listed') + '</span></span>' +
      (kb ? '<span class="mk-kb" title="Shells waiting in its pot; each race pays you a quarter"><b>' + kb.pot.toFixed(1) + '</b> in the pot<br>' +
            '<span class="dim">' + kb.paid + ' paid &middot; ' + kb.investors + ' investor' + (kb.investors === 1 ? '' : 's') +
            (kb.investors ? ' &middot; ' + sharesTxt(investorsOf(p.name, k).reduce((a, x) => a + x.units, 0)) : '') + '</span></span>' : '<span></span>') +
      '<span class="mk-mine-acts">' + (s ? '<button type="button" class="btn small mk-view" data-view="' + esc(s.key) + '">View</button>' : '') +
      (live ? '<button type="button" class="btn small mk-sell" data-list="' + k + '" data-on="0">Take off</button>'
            : !listBlock(p, k) ? '<button type="button" class="btn primary small" data-list="' + k + '" data-on="1">List</button>' : '') + '</span></li>';
  });
  const keepPick = $("mkPick") && $("mkPick").value;
  setHtml("mkMine", (rows.length ? '<ul class="mk-mine-list">' + rows.join("") + '</ul>' : '<p class="dim">None listed yet. Pick a racer: the more it races, the more its price means.</p>') +
    (picker || (rows.length ? '' : '<p class="dim">No pets that can race yet.</p>')));
  if (keepPick && $("mkPick") && [...$("mkPick").options].some(o => o.value === keepPick)) $("mkPick").value = keepPick;
}

function renderHold(p) {
  const held = p ? holdings(p) : {}, keys = Object.keys(held);
  if (!keys.length) { setHtml("mkHold", '<p class="dim">Nothing yet. The water is warm.</p>'); return; }
  let tot = 0, paid = 0;
  const rows = keys.map(key => {
    const h = held[key], w = worth(h), s = stockOf(key);
    tot += w.value; paid += h.paid;
    return '<li data-key="' + esc(key) + '">' + icon(h.k) + '<span class="mk-id"><b>' + esc(s ? s.sym : symOf(h.owner, h.k)) + '</b><span>' + esc(h.owner) + '&rsquo;s ' + esc(petLabel(h.k)) + '</span></span>' +
      '<span class="mk-hv"><span class="shellico sm"></span><b>' + one(w.value) + '</b><span class="' + tide(w.gain) + '">' + gainTxt(w.gain) + ' (' + pct(h.paid > 0 ? (w.value / h.paid - 1) * 100 : 0) + ')</span></span></li>';
  });
  setHtml("mkHold", '<p class="mk-tot">Worth now: <span class="shellico sm"></span><b>' + one(tot) + '</b> <span class="' + tide(tot - paid) + '">' + gainTxt(tot - paid) + '</span></p>' +
    '<ul class="mk-hold">' + rows.join("") + '</ul>');
}

async function trade(act) {
  if (busy || !hooks.guard()) return;
  const p = shopFor(), s = current();
  if (!p) { hooks.whoAmI(); return; }
  if (!s) return;
  const amt = act === "sellall" ? 0 : pick.amt;
  busy = true; renderTradeBits();
  let sp = null, why = "";
  await store.serial(async () => {
    const q = fresh(p);
    why = act === "buy" ? buyBlock(q, s.key, amt) : sellBlock(q, s.key, amt);
    if (why) return;
    sp = act === "buy" ? await stockBuy(q, s.key, amt) : await stockSell(q, s.key, amt);
    if (!sp) { why = "That didn't go through. Try again."; return; }
    await hooks.settle();
  });
  busy = false;
  if (sp) setMsg(sp.role === "buy" ? "Invested " + shells(sp.amt) + " in " + s.name + " (" + sp.fee + " to " + s.owner + "’s pot)." : "Sold " + s.sym + " for " + shells(sp.got) + ".", true);
  else if (why) setMsg(why);
  renderMarket();
}
async function list(k, on) {
  if (busy || !hooks.guard()) return;
  const p = shopFor();
  if (!p) { hooks.whoAmI(); return; }
  busy = true;
  let sp = null;
  await store.serial(async () => {
    sp = await listPet(fresh(p), k, on);
    if (sp) await hooks.settle();
  });
  busy = false;
  if (sp && on) { pick.key = stockKey(p.name, k); keep(); }
  setMsg(sp ? (on ? "Your " + petLabel(k) + " is on the exchange." : "Your " + petLabel(k) + " is off the board. Investors can still sell.") : "That didn't save.", !!sp);
  renderMarket();
}

/* ---- drawing: water levels ------------------------------------------------------- */
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;    /* no moving water then */
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function fit(cv) {
  const r = cv.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2), w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, r.width, r.height);
  return { ctx, w: r.width, h: r.height };
}
/* The price line as a water surface. */
function waterPath(ctx, pts, w, h, pad, lo, hi, ph) {
  const X = i => pad + (w - 2 * pad) * (pts.length > 1 ? i / (pts.length - 1) : 0.5);
  const Y = v => pad + (h - 2 * pad) * (1 - (v - lo) / (hi - lo || 1));
  ctx.beginPath();
  pts.forEach((pt, i) => { const y = Y(pt[1]) + (ph ? Math.sin(i * 0.9 + ph) * 0.8 : 0); i ? ctx.lineTo(X(i), y) : ctx.moveTo(X(i), y); });
  return { X, Y };
}
const range = vals => { const lo = Math.min(...vals), hi = Math.max(...vals), m = (hi - lo) * 0.15 || 1; return [lo - m, hi + m]; };
function paintSparks() {
  for (const cv of $("mkList").querySelectorAll("canvas[data-spark]")) {
    const s = stockOf(cv.dataset.spark), { ctx, w, h } = fit(cv);
    if (!s) continue;
    const pts = priceSeries(s.races, 20, s.frozen, s.rate);
    if (pts.length < 2) continue;
    const [lo, hi] = range(pts.map(p => p[1])), up = pts[pts.length - 1][1] >= pts[0][1];
    const { X } = waterPath(ctx, pts, w, h, 2, lo, hi);
    ctx.lineTo(X(pts.length - 1), h); ctx.lineTo(X(0), h); ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, up ? "rgba(26,163,140,.35)" : "rgba(224,98,90,.3)"); g.addColorStop(1, "rgba(40,130,200,.04)");
    ctx.fillStyle = g; ctx.fill();
    waterPath(ctx, pts, w, h, 2, lo, hi);
    ctx.strokeStyle = up ? "#1aa38c" : "#e0625a"; ctx.lineWidth = 1.5; ctx.stroke();
  }
}
let chartT = 0;
function paintChart(t = performance.now()) {
  const cv = $("mkChart"), s = current();
  if (!cv || !cv.offsetParent || !s) return;
  const pts = priceSeries(s.races, 30, s.frozen, s.rate), { ctx, w, h } = fit(cv);
  if (pts.length < 2) {
    ctx.fillStyle = css("--muted") || "#888"; ctx.font = "600 13px system-ui"; ctx.textAlign = "center";
    ctx.fillText("No races yet. The price moves with every race.", w / 2, h / 2); ctx.textAlign = "left";
    return;
  }
  const [lo, hi] = range(pts.map(p => p[1])), ph = t / 700, pad = 10, up = s.move >= 0;
  const { X } = waterPath(ctx, pts, w, h, pad, lo, hi, ph);
  ctx.lineTo(X(pts.length - 1), h); ctx.lineTo(X(0), h); ctx.closePath();
  const g = ctx.createLinearGradient(0, pad, 0, h);
  g.addColorStop(0, "rgba(64,180,230,.55)"); g.addColorStop(1, "rgba(18,70,140,.55)");
  ctx.fillStyle = g; ctx.fill();
  ctx.save(); ctx.clip();                                         /* bubbles rising in the water */
  for (let i = 0; i < 14; i++) {
    const bx = pad + ((i * 0.618) % 1) * (w - 2 * pad), sp = 14 + (i % 5) * 6, by = h - ((t / 1000 * sp + i * 37) % (h + 20));
    ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(bx + Math.sin(t / 900 + i) * 3, by, 1.5 + (i % 3), 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
  waterPath(ctx, pts, w, h, pad, lo, hi, ph);
  ctx.strokeStyle = up ? "#1aa38c" : "#e0625a"; ctx.lineWidth = 2.2; ctx.stroke();
  ctx.fillStyle = css("--ink-2") || "#333"; ctx.font = "700 11px system-ui"; ctx.textAlign = "right";
  ctx.fillText(px(Math.max(...pts.map(p => p[1]))) + " high", w - pad, pad + 10);
  ctx.fillText(px(Math.min(...pts.map(p => p[1]))) + " low", w - pad, h - pad);
  ctx.textAlign = "left"; ctx.fillStyle = css("--muted") || "#888"; ctx.font = "600 10.5px system-ui";
  ctx.fillText("price after each race", pad + 4, h - pad);
}
function loop(t) {
  raf = 0;
  if (ui.tab !== "market" || document.hidden) return;
  if (t - chartT > 50) { chartT = t; paintChart(t); }
  raf = requestAnimationFrame(loop);
}
export function marketTabChanged(active) { if (active) renderMarket(); }
