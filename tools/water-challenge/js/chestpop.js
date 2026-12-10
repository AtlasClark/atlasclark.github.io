/* Community Chest winner pop-up (rev 1.62.0): every page shows each chest win once (per
   browser, localStorage SEEN), up to CHEST_POP.days after it, once its ball has landed (reveal.js
   holds it till then). Read from everyone's records, so a page opened later still gets it.
   Looks: a fixed gold-on-navy card (the same in every theme) with coins bursting from a chest. */

import * as C from "./config.js";
import { S } from "./model.js";
import { spendsBy, prettyTime, todayKey, shiftKey, parseKey } from "./util.js";
import { pending } from "./reveal.js";
import { drawCoin } from "./art.js";

const SEEN = "awc-chest-pop", TAU = Math.PI * 2;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
let dlg = null, queue = [], raf = 0;

function seenIds() {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN) || "[]")); } catch { return new Set(); }
}
function markSeen(id) {
  const ids = [...seenIds(), id].slice(-40);
  try { localStorage.setItem(SEEN, JSON.stringify(ids)); } catch {}
}
const ago = days => shiftKey(todayKey(), -days) + "T00:00:00";

/* Chest wins this browser has not shown yet: [{ id, name, won, odds, at }], oldest first. */
export function newChestWins() {
  const seen = seenIds(), cut = ago(C.CHEST_POP.days), out = [];
  for (const p of S.participants) {
    const held = new Set(pending(p).map(d => d.id));
    for (const s of spendsBy(p, "plinko")) {
      if (!s.chest || !(Number(s.chest.won) > 0) || String(s.at) < cut || seen.has(s.id) || held.has(s.id)) continue;
      out.push({ id: s.id, name: p.name, won: Number(s.chest.won), odds: Number(s.chest.odds) || C.CHEST_CHANCE, at: String(s.at) });
    }
  }
  return out.sort((a, b) => a.at < b.at ? -1 : 1);
}

/* Called on every render: pops the next unseen win, if none is open. */
export function checkChestWins() {
  for (const w of newChestWins()) if (!queue.some(q => q.id === w.id)) queue.push(w);
  if (queue.length && !(dlg && dlg.open)) show(queue.shift());
}

function whenText(at) {
  const day = at.slice(0, 10), t = prettyTime(at);
  if (day === todayKey()) return "Today at " + t;
  const d = parseKey(day);
  return (d ? d.toLocaleDateString(undefined, { weekday: "long" }) : day) + " at " + t;
}

function build() {
  dlg = document.createElement("dialog");
  dlg.className = "chest-pop"; dlg.setAttribute("aria-labelledby", "cpTitle");
  dlg.innerHTML = '<canvas class="cp-fx" aria-hidden="true"></canvas><div class="cp-body"><p class="cp-kick">&#9733; Community Chest &#9733;</p>' +
    '<h3 id="cpTitle"></h3><p class="cp-amt"></p><p class="cp-sub"></p>' +
    '<form method="dialog"><button class="cp-ok" value="ok">Nice!</button></form></div>';
  document.body.append(dlg);
  dlg.addEventListener("close", () => { cancelAnimationFrame(raf); raf = 0; setTimeout(() => checkChestWins(), 400); });
}

function show(w) {
  if (!dlg) build();
  markSeen(w.id);
  const mine = w.name === S.mine;
  dlg.querySelector("#cpTitle").textContent = mine ? "You won it!" : w.name + " won it!";
  dlg.querySelector(".cp-amt").innerHTML = '<b>' + w.won + '</b> token' + (w.won === 1 ? '' : 's');
  dlg.querySelector(".cp-sub").textContent = whenText(w.at) + " · a " + +(w.odds * 100).toFixed(1) + "% shot";
  dlg.showModal();
  play(dlg.querySelector(".cp-fx"), Math.min(60, 10 + w.won));
}

/* The chest, lid thrown open, and a fountain of n coins. */
function play(cv, n) {
  const dpr = Math.min(devicePixelRatio || 1, 2), W = cv.clientWidth || 360, H = cv.clientHeight || 190;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const ctx = cv.getContext("2d"), cx = W / 2, cy = H * 0.78, t0 = performance.now() / 1000;
  const coins = Array.from({ length: n }, (_, i) => ({ t: i * 0.045, vx: (Math.random() - 0.5) * 220, vy: -(260 + Math.random() * 180),
                                                    spin: 4 + Math.random() * 8, d: 14 + Math.random() * 8 }));
  const frame = now => {
    const t = still() ? 1.2 : now / 1000 - t0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    ctx.save(); ctx.globalCompositeOperation = "lighter";                    /* rays */
    ctx.translate(cx, cy - 18); ctx.rotate(t * 0.25);
    for (let i = 0; i < 12; i++) {
      ctx.rotate(TAU / 12);
      const g = ctx.createLinearGradient(0, 0, 0, -H);
      g.addColorStop(0, "rgba(255,210,110,.32)"); g.addColorStop(1, "rgba(255,210,110,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-18, -H); ctx.lineTo(18, -H); ctx.fill();
    }
    ctx.restore();
    chest(ctx, cx, cy, Math.min(1, t * 4));
    for (const c of coins) {                                                 /* coins: up, spinning, and down */
      if (t < c.t) continue;
      const a = (t - c.t) % 2.4;                                            /* a fountain: each coin goes again */
      const x = cx + c.vx * a, y = cy - 26 + c.vy * a + 420 * a * a;
      if (y > H + 20) continue;
      ctx.save(); ctx.translate(x, y); ctx.scale(Math.max(0.12, Math.abs(Math.cos(a * c.spin))), 1); drawCoin(ctx, 0, 0, c.d); ctx.restore();
    }
    for (let i = 0; i < 14; i++) {                                           /* twinkles */
      const k = (t * 0.7 + i * 0.37) % 1, x = cx + Math.cos(i * 2.4) * (60 + i * 9), y = cy - 40 - Math.sin(i * 1.7 + 1) * 50 - i * 4;
      ctx.fillStyle = "rgba(255,240,190," + (Math.sin(k * Math.PI) * 0.9).toFixed(3) + ")";
      const r = 1.5 + 2.5 * Math.sin(k * Math.PI);
      ctx.beginPath(); ctx.moveTo(x, y - r * 2); ctx.lineTo(x + r * 0.5, y); ctx.lineTo(x, y + r * 2); ctx.lineTo(x - r * 0.5, y); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x - r * 2, y); ctx.lineTo(x, y + r * 0.5); ctx.lineTo(x + r * 2, y); ctx.lineTo(x, y - r * 0.5); ctx.closePath(); ctx.fill();
    }
    if (!still() && dlg.open) raf = requestAnimationFrame(frame);
  };
  cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
}

/* A treasure chest at (x, y) (its front bottom), lid opening by `open` 0..1. */
function chest(ctx, x, y, open) {
  const w = 92, h = 46;
  ctx.save(); ctx.translate(x, y);
  ctx.save(); ctx.globalCompositeOperation = "lighter";                      /* the glow inside */
  const gl = ctx.createRadialGradient(0, -h, 4, 0, -h, 90);
  gl.addColorStop(0, "rgba(255,220,120," + (0.8 * open).toFixed(3) + ")"); gl.addColorStop(1, "rgba(255,200,80,0)");
  ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(0, -h, 90, 0, TAU); ctx.fill(); ctx.restore();
  ctx.save(); ctx.translate(0, -h); ctx.scale(1, 1 - 1.6 * open);            /* the lid, swinging back */
  ctx.fillStyle = "#6b3a1c"; ctx.beginPath(); ctx.moveTo(-w / 2, 0); ctx.lineTo(-w / 2, -14); ctx.quadraticCurveTo(0, -36, w / 2, -14); ctx.lineTo(w / 2, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#e0b84a"; ctx.lineWidth = 4;
  for (const bx of [-w * 0.3, w * 0.3]) { ctx.beginPath(); ctx.moveTo(bx, 0); ctx.lineTo(bx, -24); ctx.stroke(); }
  ctx.restore();
  ctx.fillStyle = "#ffd76a"; ctx.beginPath(); ctx.ellipse(0, -h, w / 2 - 4, 9, 0, 0, TAU); ctx.fill();   /* gold, heaped */
  const body = ctx.createLinearGradient(0, -h, 0, 0);
  body.addColorStop(0, "#8a4b22"); body.addColorStop(1, "#5a2f14");
  ctx.fillStyle = body; ctx.fillRect(-w / 2, -h, w, h);
  ctx.strokeStyle = "#e0b84a"; ctx.lineWidth = 4;
  ctx.strokeRect(-w / 2 + 2, -h + 2, w - 4, h - 4);
  for (const bx of [-w * 0.3, w * 0.3]) { ctx.beginPath(); ctx.moveTo(bx, -h); ctx.lineTo(bx, 0); ctx.stroke(); }
  ctx.fillStyle = "#e0b84a"; ctx.fillRect(-8, -h + 6, 16, 18);                /* the lock */
  ctx.fillStyle = "#3a1e0a"; ctx.beginPath(); ctx.arc(0, -h + 13, 3, 0, TAU); ctx.fill(); ctx.fillRect(-1.2, -h + 13, 2.4, 7);
  ctx.restore();
}
