/* The bank pile (rev 1.55.0): a glass owner's tokens (left bottom corner) and shells (right).
   Each balance range has one fixed, hand-placed arrangement (a "stage"): one coin, two, a
   small stack, rows of stacks, a tied sack at the top; shells grow the same way, from one
   shell to rows of shell stacks with pearls, a conch, a starfish and an open clam; past that (rev 1.65.1) a beach
   pail of shells, an open treasure chest, and the chest with a pearl crown. The same balance always looks
   the same; the real numbers are in the tooltips. Stages are drawn once per balance and size
   into a canvas of their own (glass.js draws that on the pile layer).

   Stage units: d = one coin across. x runs from the wall in towards the middle, y up from
   the floor. Items are drawn in list order (back first). */

import * as C from "./config.js";
import { drawCoin } from "./art.js";
import { drawShell } from "./cosmetics.js";
import { canvasEpoch } from "./util.js";

const P = C.PILE;
const STEP = 0.16;                      /* one coin's thickness in a stack */
const FACE = 0.45;                      /* a flat coin's face: height / width */

export const STAGES = {
  t: [
    [{ k: "flat", x: 1.0 }],
    [{ k: "flat", x: 0.8 }, { k: "flat", x: 1.35, y: 0.12 }],
    [{ k: "stack", x: 0.75, n: 2 }, { k: "flat", x: 1.55 }],
    [{ k: "stack", x: 0.75, n: 3 }, { k: "flat", x: 1.55 }],
    [{ k: "stack", x: 0.7, n: 4 }, { k: "stack", x: 1.5, n: 2 }, { k: "flat", x: 2.25 }],
    [{ k: "stack", x: 0.65, n: 7 }, { k: "stack", x: 1.4, n: 4 }, { k: "stack", x: 2.15, n: 2 }, { k: "flat", x: 2.75 }],
    [{ k: "stack", x: 0.65, n: 10 }, { k: "stack", x: 1.35, n: 7 }, { k: "stack", x: 2.05, n: 4 }, { k: "lean", x: 2.6, a: 0.35 }],
    [{ k: "stack", x: 0.6, n: 13 }, { k: "stack", x: 1.25, n: 10 }, { k: "stack", x: 1.9, n: 7 }, { k: "stack", x: 2.55, n: 4 },
     { k: "flat", x: 1.55 }],
    [{ k: "stack", x: 0.6, n: 16 }, { k: "stack", x: 1.25, n: 13 }, { k: "stack", x: 1.9, n: 10 }, { k: "stack", x: 2.55, n: 6 },
     { k: "stack", x: 0.95, n: 3 }, { k: "stack", x: 2.2, n: 2 }, { k: "lean", x: 2.95, a: 0.35 }],
    [{ k: "stack", x: 0.55, n: 18 }, { k: "stack", x: 1.15, n: 15 }, { k: "stack", x: 1.75, n: 11 }, { k: "stack", x: 2.35, n: 7 },
     { k: "stack", x: 0.85, n: 4 }, { k: "stack", x: 1.35, n: 2 }, { k: "sack", x: 2.35 }]
  ],
  s: [
    [{ k: "shell", x: 1.0, a: -0.15 }],
    [{ k: "shell", x: 0.75, a: 0.2 }, { k: "shell", x: 1.5, a: -0.25, s: 0.8 }],
    [{ k: "sstack", x: 0.75, n: 2 }, { k: "shell", x: 1.55, a: -0.2, s: 0.85 }],
    [{ k: "sstack", x: 0.75, n: 3 }, { k: "shell", x: 1.55, a: -0.2, s: 0.85 }, { k: "pearl", x: 2.2 }],
    [{ k: "sstack", x: 0.7, n: 4 }, { k: "sstack", x: 1.5, n: 2 }, { k: "shell", x: 2.25, a: -0.25, s: 0.8 }, { k: "pearl", x: 2.85 }],
    [{ k: "sstack", x: 0.65, n: 6 }, { k: "sstack", x: 1.4, n: 4 }, { k: "sstack", x: 2.15, n: 2 }, { k: "pearl", x: 2.8 }],
    [{ k: "sstack", x: 0.65, n: 8 }, { k: "sstack", x: 1.35, n: 6 }, { k: "sstack", x: 2.05, n: 3 }, { k: "conch", x: 2.65 }],
    [{ k: "sstack", x: 0.6, n: 10 }, { k: "sstack", x: 1.25, n: 8 }, { k: "sstack", x: 1.9, n: 5 }, { k: "sstack", x: 2.55, n: 3 },
     { k: "pearl", x: 1.58 }, { k: "conch", x: 2.85 }],
    [{ k: "sstack", x: 0.6, n: 12 }, { k: "sstack", x: 1.25, n: 10 }, { k: "sstack", x: 1.9, n: 7 }, { k: "sstack", x: 2.55, n: 4 },
     { k: "star", x: 1.6, a: 0.3 }, { k: "pearl", x: 2.95 }],
    [{ k: "sstack", x: 0.55, n: 13 }, { k: "sstack", x: 1.15, n: 11 }, { k: "sstack", x: 1.75, n: 8 },
     { k: "star", x: 0.95, a: -0.2 }, { k: "clam", x: 2.3 }],
    [{ k: "sstack", x: 0.55, n: 14 }, { k: "sstack", x: 1.15, n: 12 }, { k: "sstack", x: 1.75, n: 9 }, { k: "sstack", x: 2.35, n: 6 },
     { k: "star", x: 0.85, a: -0.2 }, { k: "clam", x: 1.9 }, { k: "pail", x: 3.35 }, { k: "pearl", x: 4.2 }],
    [{ k: "sstack", x: 0.55, n: 16 }, { k: "sstack", x: 1.15, n: 14 }, { k: "sstack", x: 1.75, n: 11 }, { k: "sstack", x: 2.35, n: 8 },
     { k: "sstack", x: 2.95, n: 5 }, { k: "pail", x: 1.0 }, { k: "star", x: 2.2, a: 0.25 }, { k: "chest", x: 3.75 }, { k: "pearl", x: 4.85 }],
    [{ k: "sstack", x: 0.55, n: 17 }, { k: "sstack", x: 1.15, n: 15 }, { k: "sstack", x: 1.75, n: 13 }, { k: "sstack", x: 2.35, n: 10 },
     { k: "sstack", x: 2.95, n: 7 }, { k: "pail", x: 0.95 }, { k: "clam", x: 2.3 }, { k: "chest", x: 4.0, crown: true }, { k: "pearl", x: 5.1 }]
  ]
};
const SSTEP = 0.24;                    /* one shell's rise in a shell stack */

/* Which stage a balance of `kind` ("t" / "s") shows: the last of PILE.at[kind] it reaches; -1 = none. */
export function stageOf(n, kind) {
  n = Math.floor(Number(n) || 0);
  let i = -1;
  P.at[kind].forEach((v, j) => { if (n >= v) i = j; });
  return i;
}

/* The box an item covers, in d: [x0, x1, y1] (y0 is the floor or the item's own y). */
function itemBox(it) {
  const x = it.x, y = it.y || 0, s = it.s || 0.9;
  switch (it.k) {
    case "flat": return [x - 0.5, x + 0.5, y + STEP + FACE];
    case "stack": return [x - 0.55, x + 0.55, it.n * STEP + FACE];
    case "lean": return [x - 0.4, x + 0.4, y + 1.0];
    case "sstack": return [x - 0.45, x + 0.45, (it.n - 1) * SSTEP + 0.8 * 0.9];
    case "sack": return [x - 0.65, x + 0.65, 1.75];
    case "shell": return [x - 0.5 * s, x + 0.5 * s, y + 0.8 * s];
    case "pearl": return [x - 0.18, x + 0.18, y + 0.36];
    case "conch": return [x - 0.55, x + 0.55, y + 0.6];
    case "star": return [x - 0.42, x + 0.42, y + 0.8];
    case "clam": return [x - 0.85, x + 0.85, y + 1.7];
    case "pail": return [x - 0.66, x + 0.66, y + 1.65];
    case "chest": return [x - 0.92, x + 0.92, y + 1.75];
  }
  return [x, x, y];
}
export function stageBox(stage) {
  let x0 = Infinity, x1 = -Infinity, y1 = 0;
  for (const it of stage) { const b = itemBox(it); x0 = Math.min(x0, b[0]); x1 = Math.max(x1, b[1]); y1 = Math.max(y1, b[2]); }
  return { x0, x1, y1 };
}

/* ---- the pieces, drawn at (x, y) in px with u px per d; y is the floor point ---------- */
function coin(ctx, x, yb, u) {                           /* one flat coin resting at yb: its edge, then its face */
  const ry = 0.5 * u * FACE, top = yb - ry - STEP * u;
  ctx.fillStyle = "#9c6d0c";
  ctx.beginPath(); ctx.ellipse(x, yb - ry, 0.5 * u, ry, 0, 0, 6.2832); ctx.fill();
  ctx.fillRect(x - 0.5 * u, top, u, STEP * u);
  ctx.save(); ctx.translate(x, top); ctx.scale(1, FACE); drawCoin(ctx, 0, 0, u); ctx.restore();
}
const JOG = [0, 0.05, -0.03, 0.04, -0.05, 0.02, -0.02, 0.05];     /* a hand-stacked lean, the same every time */
function stack(ctx, x, u, n) {
  for (let i = 0; i < n; i++) coin(ctx, x + JOG[i % JOG.length] * u, -i * STEP * u, u);
  const tx = x + JOG[(n - 1) % JOG.length] * u, ty = -(n - 1) * STEP * u - 0.5 * u * FACE - STEP * u;
  ctx.save(); ctx.globalAlpha = 0.5; ctx.fillStyle = "#fff3b8";                    /* a glint on the top coin */
  ctx.beginPath(); ctx.ellipse(tx - 0.17 * u, ty - 0.03 * u, 0.12 * u, 0.04 * u, -0.25, 0, 6.2832); ctx.fill();
  ctx.restore();
}
function lean(ctx, x, y, u, a) {                         /* a coin standing on its edge, tipped */
  ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.translate(0, -0.48 * u);
  ctx.fillStyle = "#9c6d0c"; ctx.beginPath(); ctx.ellipse(0.06 * u, 0, 0.19 * u, 0.5 * u, 0, 0, 6.2832); ctx.fill();
  ctx.scale(0.36, 1); drawCoin(ctx, 0, 0, u);
  ctx.restore();
}
/* A stack of shells, each nested a step above the last with a small alternating tilt. */
const TILT = [0, 0.1, -0.08, 0.06, -0.1, 0.04, -0.05, 0.09];
function shellStack(ctx, x, u, n) {
  for (let i = 0; i < n; i++) shell(ctx, x + JOG[i % JOG.length] * 0.8 * u, -i * SSTEP * u, u, 0.9, TILT[i % TILT.length]);
}
/* One shell standing with its hinge on y. */
function shell(ctx, x, y, u, s, a) {
  ctx.save(); ctx.translate(x, y - 0.465 * s * u); ctx.rotate(a || 0); drawShell(ctx, 0, 0, s * u); ctx.restore();
}
function sack(ctx, x, u) {                               /* a tied coin bag, coins at its mouth */
  ctx.save(); ctx.translate(x * u, 0);
  ctx.fillStyle = "#8a5a2b";
  ctx.beginPath(); ctx.moveTo(-0.6 * u, -0.1 * u);
  ctx.bezierCurveTo(-0.72 * u, -0.9 * u, -0.35 * u, -1.25 * u, -0.18 * u, -1.32 * u);
  ctx.lineTo(0.18 * u, -1.32 * u);
  ctx.bezierCurveTo(0.35 * u, -1.25 * u, 0.72 * u, -0.9 * u, 0.6 * u, -0.1 * u);
  ctx.quadraticCurveTo(0, 0.05 * u, -0.6 * u, -0.1 * u); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.12)"; ctx.beginPath(); ctx.ellipse(-0.28 * u, -0.75 * u, 0.12 * u, 0.4 * u, 0.25, 0, 6.2832); ctx.fill();
  ctx.fillStyle = "#6b4320"; ctx.beginPath();                       /* the flared neck */
  ctx.moveTo(-0.2 * u, -1.3 * u); ctx.lineTo(-0.42 * u, -1.6 * u); ctx.lineTo(0.42 * u, -1.6 * u); ctx.lineTo(0.2 * u, -1.3 * u); ctx.fill();
  ctx.strokeStyle = "#e0b04a"; ctx.lineWidth = Math.max(1, 0.08 * u);                 /* the cord */
  ctx.beginPath(); ctx.moveTo(-0.22 * u, -1.33 * u); ctx.lineTo(0.22 * u, -1.33 * u); ctx.stroke();
  ctx.save(); ctx.translate(0, -1.62 * u); ctx.scale(1, FACE); drawCoin(ctx, -0.15 * u, 0, 0.5 * u); drawCoin(ctx, 0.17 * u, -0.1 * u, 0.5 * u); ctx.restore();
  ctx.save(); ctx.translate(0, -0.6 * u); drawCoin(ctx, 0, 0, 0.5 * u); ctx.restore();     /* a coin badge on the front */
  ctx.restore();
}
function pearl(ctx, x, y, u, r = 0.17) {
  const g = ctx.createRadialGradient(x - r * 0.35 * u, y - r * 1.35 * u, r * 0.1 * u, x, y - r * u, r * u);
  g.addColorStop(0, "#ffffff"); g.addColorStop(1, "#cbc3dc");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y - r * u, r * u, 0, 6.2832); ctx.fill();
}
function conch(ctx, x, y, u) {                           /* a spiral shell, point to the middle */
  ctx.save(); ctx.translate(x, y - 0.3 * u);
  ctx.fillStyle = "#f2e0c2";
  ctx.beginPath(); ctx.moveTo(-0.5 * u, -0.05 * u); ctx.quadraticCurveTo(-0.35 * u, -0.32 * u, 0.05 * u, -0.28 * u);
  ctx.lineTo(0.55 * u, 0); ctx.lineTo(0.05 * u, 0.26 * u); ctx.quadraticCurveTo(-0.4 * u, 0.25 * u, -0.5 * u, -0.05 * u); ctx.fill();
  ctx.fillStyle = "#f2a59b"; ctx.beginPath(); ctx.ellipse(-0.22 * u, 0.02 * u, 0.2 * u, 0.13 * u, 0.2, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = "#c9a57a"; ctx.lineWidth = Math.max(0.8, 0.05 * u);
  for (const k of [0.12, 0.27, 0.4]) { ctx.beginPath(); ctx.moveTo(k * u, -0.27 * u * (1 - k)); ctx.lineTo((k + 0.06) * u, 0.24 * u * (1 - k)); ctx.stroke(); }
  ctx.restore();
}
function star(ctx, x, y, u, a) {
  ctx.save(); ctx.translate(x, y - 0.4 * u); ctx.rotate(a);
  ctx.fillStyle = "#ee8a3a"; ctx.beginPath();
  for (let i = 0; i < 10; i++) { const r = (i % 2 ? 0.16 : 0.4) * u, t = -Math.PI / 2 + i * Math.PI / 5; ctx.lineTo(Math.cos(t) * r, Math.sin(t) * r); }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#ffd2a8";
  for (let i = 0; i < 5; i++) { const t = -Math.PI / 2 + i * 2 * Math.PI / 5; ctx.beginPath(); ctx.arc(Math.cos(t) * 0.22 * u, Math.sin(t) * 0.22 * u, 0.035 * u, 0, 6.2832); ctx.fill(); }
  ctx.restore();
}
function fan(ctx, w, h, col, ribs) {                     /* half a clam: a ribbed fan opening upward */
  ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(-w / 2, 0);
  ctx.quadraticCurveTo(-w / 2, -h * 1.1, 0, -h); ctx.quadraticCurveTo(w / 2, -h * 1.1, w / 2, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = ribs; ctx.lineWidth = Math.max(0.8, w * 0.025);
  for (let i = 1; i < 6; i++) { const k = i / 6 - 0.5; ctx.beginPath(); ctx.moveTo(k * w * 0.3, 0); ctx.lineTo(k * w * 0.95, -h * (0.9 - Math.abs(k) * 0.6)); ctx.stroke(); }
}
function clam(ctx, x, y, u) {                            /* an open clam holding a big pearl */
  ctx.save(); ctx.translate(x, y - 0.48 * u);                         /* the lower half rests on the floor */
  ctx.save(); ctx.translate(0, -0.25 * u); ctx.rotate(-0.35); ctx.translate(0, -0.05 * u); fan(ctx, 1.5 * u, 0.85 * u, "#a690cf", "#8b74b8"); ctx.restore();
  pearl(ctx, 0.05 * u, -0.22 * u, u, 0.28);
  ctx.save(); ctx.scale(1, -0.55); fan(ctx, 1.6 * u, 0.8 * u, "#c9b6e4", "#a993cf"); ctx.restore();
  ctx.restore();
}

function pail(ctx, x, y, u) {                            /* a beach pail heaped with shells (rev 1.65.1) */
  const H = 1.05 * u, hw = t => (0.48 + 0.14 * t) * u;                /* half width at t = 0 (floor) .. 1 (rim) */
  ctx.save(); ctx.translate(x, y);
  ctx.strokeStyle = "#cfdde6"; ctx.lineWidth = Math.max(1, 0.06 * u);          /* the handle, behind the heap */
  ctx.beginPath(); ctx.moveTo(-0.6 * u, -0.9 * u); ctx.bezierCurveTo(-0.6 * u, -1.85 * u, 0.6 * u, -1.85 * u, 0.6 * u, -0.9 * u); ctx.stroke();
  shell(ctx, -0.32 * u, -0.95 * u, u, 0.58, -0.35); shell(ctx, 0.3 * u, -0.95 * u, u, 0.58, 0.3);
  shell(ctx, 0, -1.08 * u, u, 0.6, 0.05); pearl(ctx, 0.42 * u, -1.0 * u, u, 0.12);
  ctx.fillStyle = "#2f8fd0"; ctx.beginPath();
  ctx.moveTo(-hw(0), 0); ctx.lineTo(hw(0), 0); ctx.lineTo(hw(1), -H); ctx.lineTo(-hw(1), -H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#ffd34d"; ctx.beginPath();                                   /* a painted band */
  ctx.moveTo(-hw(0.32), -0.32 * H); ctx.lineTo(hw(0.32), -0.32 * H); ctx.lineTo(hw(0.46), -0.46 * H); ctx.lineTo(-hw(0.46), -0.46 * H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.22)"; ctx.beginPath();
  ctx.moveTo(-0.34 * u, -0.06 * u); ctx.lineTo(-0.22 * u, -0.06 * u); ctx.lineTo(-0.3 * u, -0.9 * u); ctx.lineTo(-0.44 * u, -0.9 * u); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#1f6ea6"; ctx.beginPath(); ctx.roundRect(-0.67 * u, -H - 0.05 * u, 1.34 * u, 0.17 * u, 0.06 * u); ctx.fill();
  ctx.restore();
}
function crown(ctx, yb, u) {                             /* a small gold crown with pearl tips, sitting at yb */
  ctx.fillStyle = "#f2c94c"; ctx.beginPath(); ctx.moveTo(-0.36 * u, yb);
  for (const [px, py] of [[-0.36, 0.42], [-0.17, 0.22], [0, 0.48], [0.17, 0.22], [0.36, 0.42], [0.36, 0]]) ctx.lineTo(px * u, yb - py * u);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#c99a2e"; ctx.fillRect(-0.36 * u, yb - 0.12 * u, 0.72 * u, 0.12 * u);
  ctx.fillStyle = "#d94a5a"; ctx.beginPath(); ctx.ellipse(0, yb - 0.06 * u, 0.07 * u, 0.045 * u, 0, 0, 6.2832); ctx.fill();
  for (const [px, py] of [[-0.36, 0.42], [0, 0.48], [0.36, 0.42]]) pearl(ctx, px * u, yb - (py - 0.06) * u, u, 0.065);
}
function chest(ctx, x, y, u, crowned) {                  /* an open treasure chest full of shells and pearls (rev 1.65.1) */
  const B = 0.85 * u, w = 0.9 * u;
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = "#5e3716"; ctx.beginPath();                                   /* the lid, open behind */
  ctx.moveTo(-w, -B + 0.05 * u); ctx.lineTo(-0.86 * u, -1.6 * u); ctx.quadraticCurveTo(0, -1.75 * u, 0.86 * u, -1.6 * u); ctx.lineTo(w, -B + 0.05 * u); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#3f240c"; ctx.beginPath();
  ctx.moveTo(-0.76 * u, -B); ctx.lineTo(-0.72 * u, -1.5 * u); ctx.quadraticCurveTo(0, -1.62 * u, 0.72 * u, -1.5 * u); ctx.lineTo(0.76 * u, -B); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#e0b04a"; ctx.lineWidth = Math.max(1, 0.08 * u);
  ctx.beginPath(); ctx.moveTo(-0.86 * u, -1.6 * u); ctx.quadraticCurveTo(0, -1.75 * u, 0.86 * u, -1.6 * u); ctx.stroke();
  for (const [sx, sy, s, a] of [[-0.55, -0.74, 0.6, -0.3], [0.52, -0.74, 0.6, 0.35], [-0.14, -0.82, 0.62, -0.08], [0.24, -0.92, 0.55, 0.22]]) shell(ctx, sx * u, sy * u, u, s, a);
  pearl(ctx, -0.34 * u, -0.9 * u, u, 0.13); pearl(ctx, 0.42 * u, -0.96 * u, u, 0.12); pearl(ctx, 0.02 * u, -1.02 * u, u, 0.11);
  if (crowned) crown(ctx, -1.0 * u, u);
  ctx.fillStyle = "#7a4a22"; ctx.beginPath(); ctx.roundRect(-w, -B, 2 * w, B, 0.06 * u); ctx.fill();          /* the box front */
  ctx.fillStyle = "#5e3716"; for (const k of [0.3, 0.58]) ctx.fillRect(-w, -k * u, 2 * w, Math.max(1, 0.035 * u));
  ctx.fillStyle = "#e0b04a"; ctx.fillRect(-w, -B, 2 * w, 0.1 * u);
  for (const bx of [-0.64, 0.52]) ctx.fillRect(bx * u, -B, 0.12 * u, B);
  ctx.fillStyle = "#f2c94c"; ctx.beginPath(); ctx.roundRect(-0.13 * u, -0.64 * u, 0.26 * u, 0.3 * u, 0.04 * u); ctx.fill();
  ctx.fillStyle = "#3f240c"; ctx.beginPath(); ctx.arc(0, -0.53 * u, 0.04 * u, 0, 6.2832); ctx.fill(); ctx.fillRect(-0.018 * u, -0.53 * u, 0.036 * u, 0.1 * u);
  ctx.restore();
}

/* One stage in a corner: side -1 left wall, 1 right wall; ex = the wall-side edge (px),
   floor = the floor (px), u = px per d. Returns its box in px. */
function drawStage(ctx, stage, kind, side, ex, floor, u) {
  ctx.save();
  ctx.translate(ex, floor); ctx.scale(-side, 1);                      /* local x runs from the wall inward */
  for (const it of stage) {
    const x = it.x * u, y = -(it.y || 0) * u;
    switch (it.k) {
      case "flat": coin(ctx, x, y, u); break;
      case "stack": stack(ctx, x, u, it.n); break;
      case "lean": lean(ctx, x, y, u, it.a || 0); break;
      case "sstack": shellStack(ctx, x, u, it.n); break;
      case "sack": sack(ctx, it.x, u); break;
      case "shell": shell(ctx, x, y, u, it.s || 0.9, it.a); break;
      case "pearl": pearl(ctx, x, y, u); break;
      case "conch": conch(ctx, x, y, u); break;
      case "star": star(ctx, x, y, u, it.a || 0); break;
      case "clam": clam(ctx, x, y, u); break;
      case "pail": pail(ctx, x, y, u); break;
      case "chest": chest(ctx, x, y, u, it.crown); break;
    }
  }
  ctx.restore();
  const b = stageBox(stage);
  const a = ex - side * b.x0 * u, c = ex - side * b.x1 * u;
  return { x0: Math.min(a, c), x1: Math.max(a, c), top: floor - b.y1 * u };
}

/* The coin size and the wall-side edge for a glass W wide with bottom corner radius rb. */
/* The wall-side edge of a stage sits `tuck` past the inner wall, so the wall-side stacks
   go a little behind the glass edge and into the round corner, as if seen through the glass. */
export function pileFit(W, H, rb) {
  const d = Math.min(P.item[1], Math.max(P.item[0], W * 0.13)), tuck = d * 0.15;
  return { d, wall: W / 2 + tuck, room: W / 2 + tuck - 2, maxH: H * P.height };
}

/* Both stages, the glass middle at cx. Returns { t, s } boxes (px), null for an empty one. */
export function drawPile(ctx, cx, floor, W, H, rb, tokens, shells) {
  const f = pileFit(W, H, rb), out = { t: null, s: null };
  for (const [kind, n, side] of [["t", tokens, -1], ["s", shells, 1]]) {
    const i = stageOf(n, kind);
    if (i < 0) continue;
    const st = STAGES[kind][i], b = stageBox(st);
    const u = f.d * Math.min(1, f.room / (b.x1 * f.d), f.maxH / (b.y1 * f.d));
    out[kind] = drawStage(ctx, st, kind, side, cx + side * f.wall, floor, u);
  }
  return out;
}

/* The stages for a glass, cached on `st` (one canvas per stage pair and size). Glass inside
   px: the image runs EDGE px past each side wall and the bottom, under the glass edge; the
   floor is 1 px below the inside bottom, so the pieces sit on it. */
const EDGE = 4;
export function pileImage(st, W, H, rb, tokens, shells, dpr) {
  const ti = stageOf(tokens, "t"), si = stageOf(shells, "s");
  const key = ti + "|" + si + "|" + W + "|" + H + "|" + rb + "|" + dpr + "|" + canvasEpoch();
  if (st.pileKey === key) return st.pile;
  st.pileKey = key;
  if (ti < 0 && si < 0) return (st.pile = null);
  const top = Math.ceil(H * P.height + P.item[1]), w = W + 2 * EDGE, ch = top + EDGE;
  const cv = st.pileCv || (st.pileCv = document.createElement("canvas"));
  cv.width = Math.round(w * dpr); cv.height = Math.round(ch * dpr);
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, ch);
  const b = drawPile(ctx, w / 2, top + 1, W, H, rb, ti < 0 ? 0 : tokens, si < 0 ? 0 : shells), y = H - top;
  const at = box => box && { x0: box.x0 - EDGE, x1: box.x1 - EDGE, top: y + box.top };
  return (st.pile = { cv, x: -EDGE, y, w, h: ch, t: at(b.t), s: at(b.s) });
}
