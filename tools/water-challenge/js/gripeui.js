/* The complaints box (rev 1.62.0, user 2026-12-09: a gag). The box sits at the top right of the Today
   tab. A complaint is written on a note, the box's front drops open on a shredder, and the note goes
   through it into the bin; the box shuts and gets a RESOLVED stamp. The text is never kept or sent:
   only who and when is saved (shop.js fileGripe), for the Whiners block in the recaps.
   Fixed colours (the same in every theme): ink on paper >= 12:1, light text on the card >= 9:1. */

import { findParticipant } from "./model.js";
import * as store from "./store.js";
import { $, todayKey } from "./util.js";
import { fileGripe, gripeBlock, gripesOn } from "./shop.js";
import { shopFor } from "./shopui.js";

const TAU = Math.PI * 2, MAX = 280, W = 340, H = 360;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = u => 1 - (1 - u) * (1 - u), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const DONE = ["Your complaint has been resolved.", "Thank you. We take every complaint seriously.", "Filed. Thoroughly.",
              "Processed in record time.", "A specialist has looked into it.", "Your feedback has been taken on board.",
              "We hear you. We just don't keep it."];
let hooks = { settle: async () => {} }, dlg = null, raf = 0;

export function initGripe(h) {
  hooks = Object.assign(hooks, h);
  const btn = $("gripeBtn");
  if (btn) btn.addEventListener("click", open);
}

function build() {
  dlg = document.createElement("dialog");
  dlg.className = "gripe-dlg"; dlg.setAttribute("aria-labelledby", "gdTitle");
  dlg.innerHTML =
    '<div class="gd-head"><p class="gd-kick">Complaints Department</p><h3 id="gdTitle">File a complaint</h3>' +
    '<p class="gd-sub">Your feedback is very important to us.</p></div>' +
    '<form class="gd-form"><textarea class="gd-text" maxlength="' + MAX + '" rows="5" placeholder="What&rsquo;s wrong?" aria-label="Your complaint"></textarea>' +
    '<div class="gd-row"><span class="gd-count">0 / ' + MAX + '</span><button type="button" class="gd-btn gd-quiet" data-g="close">Never mind</button>' +
    '<button type="submit" class="gd-btn gd-go" disabled>Submit complaint</button></div></form>' +
    '<canvas class="gd-stage" width="' + W + '" height="' + H + '" aria-hidden="true" hidden></canvas>' +
    '<div class="gd-done" hidden role="status"><p class="gd-line"></p><p class="gd-note"></p>' +
    '<div class="gd-row"><button type="button" class="gd-btn gd-quiet" data-g="again">File another</button>' +
    '<button type="button" class="gd-btn gd-go" data-g="close">Done</button></div></div>';
  document.body.append(dlg);
  const ta = dlg.querySelector(".gd-text"), go = dlg.querySelector(".gd-form .gd-go"), count = dlg.querySelector(".gd-count");
  ta.addEventListener("input", () => {
    count.textContent = ta.value.length + " / " + MAX;
    go.disabled = !ta.value.trim();
  });
  ta.addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && ta.value.trim()) { e.preventDefault(); submit(); } });
  dlg.querySelector(".gd-form").addEventListener("submit", e => { e.preventDefault(); submit(); });
  dlg.addEventListener("click", e => {
    const g = e.target.closest("[data-g]");
    if (!g) return;
    if (g.dataset.g === "close") dlg.close();
    if (g.dataset.g === "again") reset();
  });
  dlg.addEventListener("close", () => { cancelAnimationFrame(raf); raf = 0; });
}

function reset() {
  cancelAnimationFrame(raf); raf = 0;
  const ta = dlg.querySelector(".gd-text");
  ta.value = ""; ta.dispatchEvent(new Event("input"));
  dlg.querySelector(".gd-form").hidden = false;
  dlg.querySelector(".gd-head").hidden = false;
  dlg.querySelector(".gd-stage").hidden = true;
  dlg.querySelector(".gd-done").hidden = true;
  ta.focus();
}

function open() {
  if (!dlg) build();
  dlg.showModal();
  reset();
}

async function submit() {
  const ta = dlg.querySelector(".gd-text"), text = ta.value.trim().slice(0, MAX);
  if (!text) return;
  ta.value = "";                                                              /* gone from the page at once */
  dlg.querySelector(".gd-form").hidden = true;
  dlg.querySelector(".gd-head").hidden = true;
  const cv = dlg.querySelector(".gd-stage");
  cv.hidden = false;
  const saved = count();                                                     /* saved while it shreds */
  await play(cv, text);
  const n = await saved;
  dlg.querySelector(".gd-line").textContent = DONE[Math.floor(Math.random() * DONE.length)];
  dlg.querySelector(".gd-note").textContent = typeof n === "number" ? (n === 1 ? "Your first complaint today." : "That's " + n + " today.") : n;
  dlg.querySelector(".gd-done").hidden = false;
  dlg.querySelector(".gd-done .gd-go").focus();
}

/* Saves who complained (never what). The count today, or why it was not counted. */
async function count() {
  const p = shopFor();
  const why = gripeBlock(p);
  if (why) return why;
  let ok = false;
  try {
    await store.serial(async () => {
      const q = findParticipant(p.name) || p;
      ok = !gripeBlock(q) && !!(await fileGripe(q));
      if (ok) await hooks.settle();
    });
  } catch { ok = false; }
  const q = findParticipant(p.name) || p;
  return ok ? gripesOn(q, todayKey()) : "It didn't count this time (the save failed).";
}

/* ---- the show ------------------------------------------------------------------------ */
const BOX = { x: 50, w: 240, top: 150, bot: 350 }, SLOT = 144, MOUTH = 160, OUT = 216, BIN = { top: 222, bot: 346 };
const PAPER = { w: 150, h: 130 }, PX = (W - PAPER.w) / 2, STRIPS = 12;
const T = { drop: 0.7, open: [0.8, 1.45], feed: [1.6, 4.3], fall: 4.3, shut: [5.1, 5.75], stamp: 5.9, end: 6.7 };

function paperImage(text, dpr) {
  const c = document.createElement("canvas");
  c.width = PAPER.w * dpr; c.height = PAPER.h * dpr;
  const x = c.getContext("2d");
  x.scale(dpr, dpr);
  x.fillStyle = "#fffdf3"; x.fillRect(0, 0, PAPER.w, PAPER.h);
  x.strokeStyle = "rgba(70,120,200,.28)"; x.lineWidth = 1;
  for (let y = 30; y < PAPER.h; y += 15) { x.beginPath(); x.moveTo(0, y + 0.5); x.lineTo(PAPER.w, y + 0.5); x.stroke(); }
  x.strokeStyle = "rgba(210,60,60,.45)"; x.beginPath(); x.moveTo(16.5, 0); x.lineTo(16.5, PAPER.h); x.stroke();
  x.fillStyle = "#8a2b22"; x.font = "700 9px ui-sans-serif, system-ui, sans-serif"; x.fillText("COMPLAINT", 22, 14);
  x.fillStyle = "#1f2733"; x.font = '13px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';
  const words = text.split(/\s+/), lines = [];
  let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (x.measureText(t).width > PAPER.w - 28 && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  const fit = Math.floor((PAPER.h - 26) / 15);
  if (lines.length > fit) { lines.length = fit; lines[fit - 1] = lines[fit - 1].replace(/\s*\S*$/, "") + "…"; }
  lines.forEach((l, i) => x.fillText(l, 22, 27 + i * 15));
  return c;
}

function play(cv, text) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  cv.width = W * dpr; cv.height = H * dpr;
  const ctx = cv.getContext("2d"), img = paperImage(text, dpr), t0 = performance.now() / 1000;
  const bits = Array.from({ length: 70 }, (_, i) => ({ u: Math.random(), v: Math.random(), a: Math.random() * TAU, k: i / 70 }));
  return new Promise(done => {
    const frame = now => {
      const t = still() ? T.end : now / 1000 - t0;
      draw(ctx, dpr, t, img, bits);
      if (t >= T.end) { raf = 0; done(); return; }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  });
}

function draw(ctx, dpr, t, img, bits) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const run = t > T.feed[0] && t < T.fall + 0.5, jit = run ? Math.sin(t * 90) * 0.8 : 0;
  /* how open the front is: 0 shut .. 1 flat down */
  const open = t < T.open[0] ? 0 : t < T.open[1] ? bounce((t - T.open[0]) / (T.open[1] - T.open[0]))
             : t < T.shut[0] ? 1 : t < T.shut[1] ? 1 - ease((t - T.shut[0]) / (T.shut[1] - T.shut[0])) : 0;
  /* the paper: drops in, then feeds down through the slot */
  const feed = clamp((t - T.feed[0]) / (T.feed[1] - T.feed[0]), 0, 1);
  const py = t < T.drop ? -PAPER.h + (8 + PAPER.h) * ease(t / T.drop) : 8 + feed * (OUT + 4 - 8);
  const tilt = t < T.drop ? (1 - t / T.drop) * -0.18 : 0;

  insides(ctx, t, jit, run, bits, feed);
  strips(ctx, t, img, py, feed);
  binFront(ctx);
  front(ctx, open);
  lid(ctx);
  ctx.save();                                                                  /* the paper, above the slot */
  ctx.beginPath(); ctx.rect(0, 0, W, SLOT); ctx.clip();
  ctx.translate(PX + PAPER.w / 2, py + PAPER.h / 2); ctx.rotate(tilt);
  ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
  ctx.drawImage(img, -PAPER.w / 2, -PAPER.h / 2, PAPER.w, PAPER.h);
  ctx.restore();
  if (t > T.stamp) stamp(ctx, t - T.stamp);
}

/* The front panel swings down on its bottom hinge (overshoots a little, then settles). */
const bounce = u => u < 0.75 ? Math.pow(u / 0.75, 2) : 1 - Math.sin((u - 0.75) / 0.25 * Math.PI) * 0.08;

function insides(ctx, t, jit, run, bits, feed) {
  const { x, w, top, bot } = BOX;
  ctx.fillStyle = "#2a1a0e"; ctx.fillRect(x, top, w, bot - top);              /* inside the box */
  ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fillRect(x, top, w, 10);
  /* the bin, behind its front: a pile of shreds that grows */
  ctx.fillStyle = "#1c120a"; ctx.fillRect(x + 30, BIN.top, w - 60, BIN.bot - BIN.top);
  const pile = clamp((t - T.feed[0] - 1.2) / 3, 0, 1);
  for (const b of bits) {
    if (b.k > pile) continue;
    const bx = x + 38 + b.u * (w - 76), by = BIN.bot - 4 - b.v * 34 * pile;
    ctx.save(); ctx.translate(bx, by); ctx.rotate(b.a);
    ctx.fillStyle = b.k % 0.2 < 0.1 ? "#f4efdf" : "#fffdf3"; ctx.fillRect(-1.5, -9, 3, 18);
    ctx.restore();
  }
  /* the shredder head */
  ctx.save(); ctx.translate(jit, 0);
  const g = ctx.createLinearGradient(0, MOUTH - 4, 0, OUT);
  g.addColorStop(0, "#c9ced8"); g.addColorStop(0.5, "#8d94a3"); g.addColorStop(1, "#5c6372");
  ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(x + 16, MOUTH - 4, w - 32, OUT - MOUTH + 4, 8); ctx.fill();
  ctx.fillStyle = "#14161c"; ctx.fillRect(x + 40, MOUTH - 1, w - 80, 6);    /* the mouth */
  ctx.strokeStyle = "rgba(255,255,255,.18)"; ctx.lineWidth = 1;
  for (let i = 0; i < 18; i++) { const gx = x + 46 + i * ((w - 92) / 17); ctx.beginPath(); ctx.moveTo(gx, OUT - 18); ctx.lineTo(gx, OUT - 6); ctx.stroke(); }
  ctx.fillStyle = "#14161c"; ctx.font = "700 9px ui-sans-serif, system-ui, sans-serif"; ctx.textAlign = "center";
  ctx.fillText("SHRED-O-MATIC", x + w / 2, MOUTH + 22); ctx.textAlign = "left";
  const on = run || (t > T.feed[0] - 0.2 && t < T.fall + 0.6);               /* the light */
  ctx.fillStyle = on ? "#3be36b" : "#2f3b33"; ctx.beginPath(); ctx.arc(x + w - 34, MOUTH + 18, 4, 0, TAU); ctx.fill();
  if (on) { ctx.fillStyle = "rgba(59,227,107,.3)"; ctx.beginPath(); ctx.arc(x + w - 34, MOUTH + 18, 9, 0, TAU); ctx.fill(); }
  ctx.restore();
  if (run && feed > 0 && feed < 1) {                                          /* motion lines */
    ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 2; ctx.lineCap = "round";
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
      const k = (t * 3 + i / 3) % 1, ax = sx < 0 ? x + 10 : x + w - 10, ay = MOUTH + 6 + i * 14;
      ctx.globalAlpha = 1 - k; ctx.beginPath(); ctx.moveTo(ax + sx * k * 8, ay); ctx.lineTo(ax + sx * (k * 8 + 7), ay); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

/* The note in strips below the shredder; once through, they drop into the bin. */
function strips(ctx, t, img, py, feed) {
  const sw = PAPER.w / STRIPS, through = py > OUT, drop = through ? Math.pow(Math.max(0, t - T.fall), 2) * 420 : 0;
  for (let i = 0; i < STRIPS; i++) {
    const mid = (STRIPS - 1) / 2, spread = (i - mid) * 5.5 * feed, sway = Math.sin(t * 7 + i * 1.3) * 2.4 * feed;
    const lag = ((i * 37) % 7) * 2.2 * feed;                                    /* strips come out uneven */
    ctx.save();
    ctx.beginPath(); ctx.rect(BOX.x + 30, OUT, BOX.w - 60, BIN.bot - OUT); ctx.clip();
    ctx.translate(PX + i * sw + sw / 2 + spread + sway, py + drop - lag);
    ctx.rotate((i - mid) * 0.035 * feed + Math.sin(t * 5 + i) * 0.03 * feed);
    ctx.drawImage(img, i * sw * (img.width / PAPER.w), 0, sw * (img.width / PAPER.w), img.height, -sw / 2 + 1, 0, sw - 2, PAPER.h);
    ctx.restore();
  }
}

function binFront(ctx) {
  const x0 = BOX.x + 30, x1 = BOX.x + BOX.w - 30;
  ctx.strokeStyle = "rgba(200,205,215,.55)"; ctx.lineWidth = 1.2;              /* a wire basket: you see the shreds through it */
  for (let x = x0; x <= x1; x += 12) { ctx.beginPath(); ctx.moveTo(x, BIN.top + 30); ctx.lineTo(x, BIN.bot); ctx.stroke(); }
  for (let y = BIN.top + 30; y <= BIN.bot; y += 14) { ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); }
  ctx.strokeStyle = "#c9ced8"; ctx.lineWidth = 3; ctx.strokeRect(x0, BIN.top + 30, x1 - x0, BIN.bot - BIN.top - 30);
}

function front(ctx, open) {
  const { x, w, top, bot } = BOX, hgt = bot - top, k = Math.cos(open * Math.PI / 2);   /* 1 shut .. 0 flat */
  if (k < 0.02) return;
  const y0 = bot - hgt * k;
  ctx.save();
  const g = ctx.createLinearGradient(0, y0, 0, bot);
  g.addColorStop(0, "#9a6531"); g.addColorStop(1, "#7a4b22");
  ctx.fillStyle = g; ctx.fillRect(x, y0, w, bot - y0);
  ctx.strokeStyle = "rgba(60,30,10,.35)"; ctx.lineWidth = 1;                   /* grain */
  for (let i = 1; i < 7; i++) { const gy = y0 + (bot - y0) * i / 7; ctx.beginPath(); ctx.moveTo(x + 6, gy); ctx.bezierCurveTo(x + w * 0.3, gy - 3 * k, x + w * 0.7, gy + 3 * k, x + w - 6, gy); ctx.stroke(); }
  ctx.strokeStyle = "#4e2f12"; ctx.lineWidth = 3; ctx.strokeRect(x + 1.5, y0 + 1.5, w - 3, bot - y0 - 3);
  ctx.translate(x + w / 2, y0 + (bot - y0) * 0.26); ctx.scale(1, k);         /* the brass plate */
  ctx.fillStyle = "#d9b45a"; ctx.beginPath(); ctx.roundRect(-74, -16, 148, 32, 5); ctx.fill();
  ctx.strokeStyle = "#8a6a1f"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = "#2a1c05"; ctx.font = "800 16px ui-sans-serif, system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("COMPLAINTS", 0, 1);
  ctx.restore();
}

function lid(ctx) {
  const { x, w, top } = BOX;
  ctx.fillStyle = "#a8733b"; ctx.beginPath(); ctx.moveTo(x - 6, top); ctx.lineTo(x + 10, SLOT - 8); ctx.lineTo(x + w - 10, SLOT - 8); ctx.lineTo(x + w + 6, top); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#4e2f12"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = "#120a04"; ctx.fillRect(PX - 6, SLOT - 4, PAPER.w + 12, 5);  /* the slot */
}

function stamp(ctx, a) {
  const k = clamp(a / 0.18, 0, 1), s = 2.4 - 1.4 * ease(k), shake = k < 1 ? 0 : Math.max(0, 0.25 - (a - 0.18)) * Math.sin(a * 80) * 6;
  ctx.save();
  ctx.translate(W / 2 + shake, BOX.top + 120); ctx.rotate(-0.2); ctx.scale(s, s);
  ctx.globalAlpha = 0.25 + 0.7 * k;
  ctx.strokeStyle = "#d62f2f"; ctx.lineWidth = 4; ctx.beginPath(); ctx.roundRect(-82, -22, 164, 44, 6); ctx.stroke();
  ctx.fillStyle = "#d62f2f"; ctx.font = "900 26px ui-sans-serif, system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("RESOLVED", 0, 2);
  ctx.restore();
}
