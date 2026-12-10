/* Monster week (rev 1.42.0): how the four monsters look. Each takes the page background
   (drawn by themefx.js like the holiday themes, data-holiday "m-<key>"); monster.hp (0..1)
   changes it: a hurt monster sinks, dims and cracks, and a hit makes it flinch. Once beaten
   it goes down on screen and an aftermath scene stays to the end of the week (rev 1.62.0). The
   rules are monster.js. Localhost ?boss=<key>&hp=<0..100> previews any of them (hp=0: the kill). */

const seeded = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* Who they are and why they have to go (banner text). */
export const MONSTERS = {
  kraken: { name: "The Kraken", tag: "It's in the water cooler",
            flavor: "Facilities thinks it came up through the drain. Either way, nobody can get to the water cooler. Drink enough and it'll let go.",
            twist: "Heals overnight unless the team made its goal." },
  leviathan: { name: "The Leviathan", tag: "It's drinking the bay",
               flavor: "It's huge, it's old, and it's been drinking the bay since Sunday. It's headed this way. Drink faster than it does.",
               twist: "Tough hide. Days when everyone hits their goal hit twice as hard." },
  pirate: { name: "Captain Saltbeard", tag: "He wants your shells",
            flavor: "Captain Saltbeard parked his ship outside the break room. He's after your shells, and he'd rather you drank seawater. He can't stand the fresh stuff.",
            twist: "First pour of the day counts double." },
  ai: { name: "DRY_RUN", tag: "It filed a ticket",
        flavor: "Someone gave the office AI a body. It read that people are 60% water and opened a ticket to fix that. Let's close it.",
        twist: "It learns. Pour the same amount twice in a row and it only takes half." }
};

/* Health 0..1 the scenes draw from (set by ui.js). die = how far the kill has gone (0..1). */
export const monster = { hp: 1, hitAt: -9, dead: false, die: 0, dieAt: -1e9, fight: "" };
/* A drop in health makes the monster flinch (scenes shake for HIT_SECS). */
const HIT_SECS = 0.5;
/* Beaten (rev 1.62.0): the kill plays once per browser per fight (DIE_SECS: the monster goes
   down, then the aftermath fades in from FADE_AT), and the aftermath stays for the rest of
   the week. `fight` = the fight's start day ("dev" = the localhost preview, played each load). */
const DIE_SECS = 6, FADE_AT = 0.6, SEEN_KEY = "awc-kill-seen";
const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
export function setMonsterHp(v, fight = "") {
  const hp = clamp(Number(v) || 0, 0, 1), dead = hp <= 0;
  if (monster.set && hp < monster.hp - 1e-4) monster.hitAt = performance.now() / 1000;   /* not on the first show */
  if (dead && (!monster.dead || monster.fight !== fight)) {
    let seen = !fight;
    try { seen = seen || (fight !== "dev" && localStorage.getItem(SEEN_KEY) === fight); } catch { seen = true; }
    monster.dieAt = seen || still() ? -1e9 : null;                         /* null: starts on the next frame drawn */
  }
  monster.hp = hp; monster.set = true; monster.dead = dead; monster.fight = fight;
}
function dieK(t) {
  if (monster.dieAt === null) {
    monster.dieAt = t;
    try { if (monster.fight !== "dev") localStorage.setItem(SEEN_KEY, monster.fight); } catch {}
  }
  return still() ? 1 : clamp((t - monster.dieAt) / DIE_SECS, 0, 1);
}
const shaken = draw => (ctx, w, h, t, sc, night) => {
  const u = t - monster.hitAt;
  if (u >= 0 && u < HIT_SECS) {
    const k = (1 - u / HIT_SECS) * 9;
    ctx.save(); ctx.translate(Math.sin(u * 70) * k, Math.cos(u * 53) * k * 0.5);
    draw(ctx, w, h, t, sc, night); ctx.restore();
    ctx.fillStyle = "rgba(255,255,255," + (0.12 * (1 - u / HIT_SECS)).toFixed(3) + ")"; ctx.fillRect(0, 0, w, h);
  } else draw(ctx, w, h, t, sc, night);
};
/* A scene with its kill and aftermath: alive (reads monster.die while it goes down), then
   the aftermath drawn over it, fading in. */
const fated = (alive, after) => {
  const live = shaken(alive);
  let off = null;
  return (ctx, w, h, t, sc, night) => {
    if (!monster.dead) { monster.die = 0; live(ctx, w, h, t, sc, night); return; }
    const k = dieK(t);
    if (k >= 1) { monster.die = 1; after(ctx, w, h, t, sc); return; }
    monster.die = clamp(k / FADE_AT, 0, 1);
    live(ctx, w, h, t, sc, night);
    const f = clamp((k - FADE_AT) / (1 - FADE_AT), 0, 1);
    if (f <= 0) return;
    off = off || document.createElement("canvas");
    if (off.width !== ctx.canvas.width || off.height !== ctx.canvas.height) { off.width = ctx.canvas.width; off.height = ctx.canvas.height; }
    const o = off.getContext("2d");
    o.setTransform(ctx.getTransform()); o.clearRect(0, 0, w, h);
    after(o, w, h, t, sc);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = f * f * (3 - 2 * f); ctx.drawImage(off, 0, 0); ctx.restore();
  };
};
/* Seeded bits of an aftermath scene, made on first use. */
const afterOf = (sc, make) => sc.after || (sc.after = make(seeded(97)));

/* ---- shared drawing ------------------------------------------------------------- */
/* A tapered limb along a curling centreline: base (x, y), angle a0, length L, curl
   (radians over its length, + = clockwise), widths w0 -> w1; sway moves it with time. */
function limb(x, y, a0, L, curl, sway, n = 34) {
  const pts = [];
  let a = a0;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    pts.push([x, y, a, u]);
    a = a0 + curl * Math.pow(u, 1.3) + sway * u;
    x += Math.cos(a) * L / n; y += Math.sin(a) * L / n;
  }
  return pts;
}
function limbPath(ctx, pts, w0, w1) {
  const L = [], R = [];
  for (const [x, y, a, u] of pts) {
    const r = (w0 + (w1 - w0) * Math.pow(u, 0.8)) / 2, nx = -Math.sin(a), ny = Math.cos(a);
    L.push([x + nx * r, y + ny * r]); R.push([x - nx * r, y - ny * r]);
  }
  ctx.beginPath(); ctx.moveTo(L[0][0], L[0][1]);
  for (const p of L) ctx.lineTo(p[0], p[1]);
  const tip = pts[pts.length - 1];
  ctx.arc(tip[0], tip[1], Math.max(1, w1 / 2), tip[2] - Math.PI / 2, tip[2] + Math.PI / 2);
  for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
  ctx.closePath();
  return { L, R };
}
/* Catmull-Rom through points, sampled. */
function spline(P, per = 16) {
  const out = [];
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    for (let j = 0; j < per; j++) {
      const t = j / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(k => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  out.push(P[P.length - 1].slice());
  return out;
}
function glowDot(ctx, x, y, r, rgb, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, "rgba(" + rgb + "," + a + ")"); g.addColorStop(1, "rgba(" + rgb + ",0)");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}
/* n bubbles rising up the page round x (across `spread` px), `secs` after they set off. */
function bubbles(ctx, x, h, spread, secs, n) {
  ctx.lineWidth = 1.5;
  for (let i = 0; i < n; i++) {
    const v = 90 + (i * 53 % 7) * 35, y = h * 0.95 - ((secs * v + i * 41) % (h * 1.05));
    ctx.strokeStyle = "rgba(200,240,255," + (0.25 + (i % 3) * 0.12).toFixed(2) + ")";
    ctx.beginPath(); ctx.arc(x + (((i * 0.618) % 1) - 0.5) * spread + Math.sin(secs * 3 + i) * 6, y, 2 + (i % 4) * 1.6, 0, TAU); ctx.stroke();
  }
}
/* Captain Saltbeard's hat, brim edge at y -64 (his units). */
function pirateHat(ctx) {
  ctx.fillStyle = "#101426";
  ctx.beginPath(); ctx.moveTo(-170, -64); ctx.quadraticCurveTo(-110, -78, -70, -150); ctx.quadraticCurveTo(0, -112, 70, -150);
  ctx.quadraticCurveTo(110, -78, 170, -64); ctx.quadraticCurveTo(0, -30, -170, -64); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#d8b24a"; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(-170, -64); ctx.quadraticCurveTo(0, -30, 170, -64); ctx.stroke();
  ctx.fillStyle = "#e9e6dc";                                                /* skull and bones */
  ctx.save(); ctx.translate(0, -84);
  ctx.strokeStyle = "#e9e6dc"; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(-24, -12); ctx.lineTo(24, 18); ctx.moveTo(24, -12); ctx.lineTo(-24, 18); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, -4, 15, 0, TAU); ctx.fill(); ctx.fillRect(-8, 6, 16, 9);
  ctx.fillStyle = "#101426"; ctx.beginPath(); ctx.arc(-6, -5, 4, 0, TAU); ctx.arc(6, -5, 4, 0, TAU); ctx.fill();
  ctx.restore();
}

/* ---- the Kraken: a crimson head peering over the glasses, its arms round the page --- */
function krakenScene() {
  const r = seeded(11);
  return {
    snow: Array.from({ length: 80 }, () => ({ x: r(), y: r(), s: 0.6 + r() * 1.8, v: 3 + r() * 9 })),
    spots: Array.from({ length: 26 }, () => ({ x: r() * 2 - 1, y: r(), s: 0.01 + r() * 0.03 })),
    /* per side, left as drawn (the right is its mirror): root offset in head widths, start
       angle, length in screen heights, curl over the length, sway phase */
    arms: [[0.36, 3.25, 0.95, 1.9, 0.0], [0.27, 2.8, 1.0, 2.3, 1.1], [0.16, 2.25, 0.8, 1.9, 2.3], [0.05, 1.75, 0.5, -0.8, 3.2]],
    blink: 0
  };
}
function drawKraken(ctx, w, h, t, sc) {
  const hp = monster.hp, d = monster.die;                                   /* d: it lets go and sinks */
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#03111f"); bg.addColorStop(0.55, "#06263a"); bg.addColorStop(1, "#0a3346");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.save(); ctx.globalCompositeOperation = "lighter";                  /* light from the surface */
  for (let i = 0; i < 6; i++) {
    const x0 = w * (0.05 + i * 0.19) + Math.sin(t * 0.17 + i * 1.7) * 40;
    const g = ctx.createLinearGradient(0, 0, 0, h * 0.85);
    g.addColorStop(0, "rgba(120,210,240,.09)"); g.addColorStop(1, "rgba(120,210,240,0)");
    ctx.fillStyle = g; ctx.beginPath();
    ctx.moveTo(x0, 0); ctx.lineTo(x0 + 70, 0); ctx.lineTo(x0 + 230, h * 0.85); ctx.lineTo(x0 + 90, h * 0.85); ctx.fill();
  }
  ctx.restore();

  const mw = clamp(w * 0.5, 380, 940), mh = mw, cx = w / 2;
  const top = h * (0.03 + (1 - hp) * 0.24) + Math.sin(t * 0.5) * 6 + d * d * h * 1.05, breathe = 1 + Math.sin(t * 0.7) * 0.012;
  const ARM = "#8f2d55", ARM_D = "#5e1838", SUCK = "#f3bfd0", root = top + mh * 0.8;
  /* eight arms from under the head: out to the sides, then curling up the page */
  const arm = (bx, by, a0, L, curl, ph, w0) => {
    const pts = limb(bx, by, a0, L, curl, Math.sin(t * 0.55 + ph) * 0.35 * (1 - d));
    ctx.fillStyle = ARM; const side = limbPath(ctx, pts, w0, 4); ctx.fill();
    ctx.strokeStyle = ARM_D; ctx.lineWidth = 2; ctx.stroke();
    const inner = curl > 0 ? side.L : side.R;                             /* suckers inside the curl */
    for (let i = 4; i < inner.length - 3; i += 2) {
      const u = i / inner.length, r = (w0 * (1 - u) + 4 * u) * 0.17;
      ctx.fillStyle = SUCK; ctx.beginPath(); ctx.arc(inner[i][0], inner[i][1], r, 0, TAU); ctx.fill();
      ctx.fillStyle = "#c98aa0"; ctx.beginPath(); ctx.arc(inner[i][0], inner[i][1], r * 0.45, 0, TAU); ctx.fill();
    }
  };
  for (const [f, a0, L, curl, ph] of sc.arms) for (const sx of [-1, 1]) {
    arm(cx + sx * f * mw, root, sx < 0 ? a0 : Math.PI - a0, h * L, -sx * curl * (1 - 0.6 * d), ph + (sx > 0 ? 1.3 : 0), mw * 0.1);
  }

  /* the head: a bulb, breathing */
  ctx.save(); ctx.translate(cx, root); ctx.scale(breathe, breathe); ctx.translate(-cx, -root);
  ctx.beginPath();
  ctx.moveTo(cx, top);
  ctx.bezierCurveTo(cx + mw * 0.32, top, cx + mw * 0.52, top + mh * 0.3, cx + mw * 0.48, top + mh * 0.58);
  ctx.bezierCurveTo(cx + mw * 0.45, top + mh * 0.78, cx + mw * 0.3, top + mh * 0.9, cx, top + mh * 0.9);
  ctx.bezierCurveTo(cx - mw * 0.3, top + mh * 0.9, cx - mw * 0.45, top + mh * 0.78, cx - mw * 0.48, top + mh * 0.58);
  ctx.bezierCurveTo(cx - mw * 0.52, top + mh * 0.3, cx - mw * 0.32, top, cx, top);
  ctx.closePath();
  const mg = ctx.createRadialGradient(cx - mw * 0.14, top + mh * 0.25, mw * 0.05, cx, top + mh * 0.45, mw * 0.6);
  mg.addColorStop(0, "#c24d76"); mg.addColorStop(0.5, "#7c2249"); mg.addColorStop(1, "#3d0b26");
  ctx.fillStyle = mg; ctx.fill();
  ctx.strokeStyle = ARM_D; ctx.lineWidth = 2; ctx.stroke();
  ctx.save(); ctx.clip();
  for (const s of sc.spots) {                                              /* freckles */
    const x = cx + s.x * mw * 0.42, y = top + mh * (0.08 + s.y * 0.7);
    ctx.fillStyle = "rgba(255,170,200,.14)"; ctx.beginPath(); ctx.ellipse(x, y, mw * s.s, mw * s.s * 0.8, 0, 0, TAU); ctx.fill();
  }
  const scars = Math.floor((1 - hp) * 7);                                   /* wounds as its health falls */
  ctx.strokeStyle = "rgba(255,214,226,.55)"; ctx.lineWidth = 3; ctx.lineCap = "round";
  for (let i = 0; i < scars; i++) {
    const x = cx + (((i * 0.37) % 1) - 0.5) * mw * 0.6, y = top + mh * (0.15 + ((i * 0.53) % 1) * 0.3);
    ctx.beginPath(); ctx.moveTo(x - 26, y - 14); ctx.lineTo(x + 24, y + 12); ctx.stroke();
  }
  ctx.restore();
  /* eyes: gold, a slot pupil, a heavy brow; a blink now and then */
  const ey = top + mh * 0.62, look = Math.sin(t * 0.31) * mw * 0.016;
  if (t > sc.blink + 0.18 && Math.random() < 0.006) sc.blink = t;
  const lid = Math.max(clamp(1 - Math.abs(t - sc.blink - 0.09) / 0.09, 0, 1), clamp(d * 4, 0, 1));
  for (const sx of [-1, 1]) {
    const ex = cx + sx * mw * 0.22, rx = mw * 0.085, ry = mw * 0.062;
    ctx.fillStyle = "#2a0616"; ctx.beginPath(); ctx.ellipse(ex, ey, rx * 1.25, ry * 1.35, 0, 0, TAU); ctx.fill();
    ctx.save(); ctx.shadowColor = "rgba(255,190,60,.7)"; ctx.shadowBlur = 30 * hp + 6;
    const ig = ctx.createRadialGradient(ex - rx * 0.3, ey - ry * 0.3, 1, ex, ey, rx);
    ig.addColorStop(0, "#fff0a8"); ig.addColorStop(0.5, "#f6b62a"); ig.addColorStop(1, "#b5600c");
    ctx.fillStyle = ig; ctx.beginPath(); ctx.ellipse(ex, ey, rx, ry * (1 - lid), 0, 0, TAU); ctx.fill(); ctx.restore();
    if (lid < 0.8) {
      ctx.fillStyle = "#14030b"; ctx.beginPath(); ctx.ellipse(ex + look, ey, rx * 0.62, ry * 0.2 * (1 - lid), 0, 0, TAU); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.beginPath(); ctx.arc(ex - rx * 0.35, ey - ry * 0.4, rx * 0.11, 0, TAU); ctx.fill();
    }
    ctx.strokeStyle = "#3d0b22"; ctx.lineWidth = mw * 0.03; ctx.lineCap = "round";        /* the brow */
    ctx.beginPath(); ctx.moveTo(ex + sx * rx * 1.35, ey - ry * 1.75); ctx.quadraticCurveTo(ex, ey - ry * 1.5, ex - sx * rx * 1.25, ey - ry * 0.95); ctx.stroke();   /* low at the middle: cross */
  }
  ctx.restore();
  if (d > 0) {                                                              /* going down: an ink cloud and bubbles */
    const iy = h * 0.27 + mh * 0.45;
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * TAU, u = clamp(d * 1.6 - i * 0.04, 0, 1);
      ctx.fillStyle = "rgba(14,4,22," + (0.55 * u * (1 - d * 0.6)).toFixed(3) + ")";
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * mw * 0.3 * u, iy + Math.sin(a) * mh * 0.22 * u - d * h * 0.15, mw * (0.12 + 0.3 * u), 0, TAU); ctx.fill();
    }
    bubbles(ctx, cx, h, mw * 1.1, d * DIE_SECS * FADE_AT, 46);
  }

  /* marine snow */
  for (const s of sc.snow) {
    const y = ((s.y * h + t * s.v) % h), x = s.x * w + Math.sin(t * 0.4 + s.y * 9) * 8;
    ctx.fillStyle = "rgba(210,235,245,.35)"; ctx.beginPath(); ctx.arc(x, y, s.s, 0, TAU); ctx.fill();
  }
}

/* ---- the Leviathan: an abyssal serpent coiled under everything, one burning eye ----- */
function leviathanScene() {
  const r = seeded(29);
  return { motes: Array.from({ length: 90 }, () => ({ x: r(), y: r(), s: 0.5 + r() * 1.6, ph: r() * TAU })) };
}
function drawLeviathan(ctx, w, h, t, sc) {
  const hp = monster.hp, d = monster.die, glow = (0.35 + hp * 0.65) * (1 - d);   /* d: its lights go out, it sinks */
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#010409"); bg.addColorStop(0.6, "#03101b"); bg.addColorStop(1, "#061c28");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  for (const m of sc.motes) {                                               /* glowing plankton */
    const a = 0.25 + 0.25 * Math.sin(t * 1.3 + m.ph);
    ctx.fillStyle = "rgba(90,230,255," + a.toFixed(3) + ")"; ctx.beginPath();
    ctx.arc(m.x * w + Math.sin(t * 0.2 + m.ph) * 10, (m.y * h - t * 4 + h) % h, m.s, 0, TAU); ctx.fill();
  }
  const S = Math.min(w, h * 1.4), sink = (1 - hp) * h * 0.12, sw = Math.sin(t * 0.35) * (1 - d), dd = d * d * h * 0.9;
  /* the body: from the head, down the right side, then in humps across the bottom */
  const P = [[w * 0.8, h * 0.3 + sink], [w * 0.9, h * 0.48 + sink], [w * 0.86, h * 0.72], [w * 0.68, h * 0.84 + sw * 10],
             [w * 0.5, h * 0.6 + sw * 16], [w * 0.32, h * 0.8 - sw * 12], [w * 0.15, h * 0.58 + sw * 14], [-w * 0.04, h * 0.7]].map(([x, y]) => [x, y + dd]);
  const C = spline(P, 22), T0 = S * 0.16, T1 = S * 0.05;
  const L = [], R = [];
  C.forEach((p, i) => {
    const q = C[Math.min(C.length - 1, i + 1)], o = C[Math.max(0, i - 1)], a = Math.atan2(q[1] - o[1], q[0] - o[0]);
    const u = i / (C.length - 1), r = (T0 + (T1 - T0) * u) / 2;
    p.push(a, u, r);
    L.push([p[0] - Math.sin(a) * r, p[1] + Math.cos(a) * r]); R.push([p[0] + Math.sin(a) * r, p[1] - Math.cos(a) * r]);
  });
  /* dorsal spines on the upper edge */
  ctx.fillStyle = "#0e3640";
  for (let i = 4; i < C.length - 4; i += 5) {
    const [x, y, a, u, r] = C[i], nx = Math.sin(a), ny = -Math.cos(a), s = r * 0.9;
    ctx.beginPath(); ctx.moveTo(x + nx * r * 0.8 - Math.cos(a) * s * 0.5, y + ny * r * 0.8 - Math.sin(a) * s * 0.5);
    ctx.lineTo(x + nx * (r + s * 1.3) - Math.cos(a) * s * 0.8, y + ny * (r + s * 1.3) - Math.sin(a) * s * 0.8);
    ctx.lineTo(x + nx * r * 0.8 + Math.cos(a) * s * 0.5, y + ny * r * 0.8 + Math.sin(a) * s * 0.5); ctx.fill();
  }
  ctx.beginPath(); ctx.moveTo(L[0][0], L[0][1]);
  for (const p of L) ctx.lineTo(p[0], p[1]);
  for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
  ctx.closePath();
  const bgr = ctx.createLinearGradient(0, h * 0.3, 0, h);
  bgr.addColorStop(0, "#123d48"); bgr.addColorStop(1, "#071a21");
  ctx.fillStyle = bgr; ctx.fill();
  ctx.save(); ctx.clip();
  ctx.strokeStyle = "rgba(110,220,235,.07)"; ctx.lineWidth = 1.5;           /* scales */
  for (let i = 0; i < C.length; i += 2) {
    const [x, y, a, u, r] = C[i];
    for (let k = -2; k <= 2; k++) {
      const ox = x + Math.sin(a) * k * r * 0.4, oy = y - Math.cos(a) * k * r * 0.4;
      ctx.beginPath(); ctx.arc(ox, oy, r * 0.22, a + 0.6, a + Math.PI - 0.6); ctx.stroke();
    }
  }
  ctx.restore();
  ctx.strokeStyle = "rgba(160,240,255,.18)"; ctx.lineWidth = 2;            /* rim light on the top edge */
  ctx.beginPath(); R.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke();
  ctx.save(); ctx.globalCompositeOperation = "lighter";                     /* lights running down its flank */
  for (let i = 3; i < C.length - 2; i += 3) {
    const [x, y, a, u, r] = C[i], pulse = 0.5 + 0.5 * Math.sin(i * 0.35 - t * 2.2);
    glowDot(ctx, x + Math.sin(a) * r * 0.35, y - Math.cos(a) * r * 0.35, r * 0.28, "80,235,255", (0.15 + 0.6 * pulse) * glow);
  }
  ctx.restore();
  /* tail fin */
  const tp = C[C.length - 1];
  ctx.fillStyle = "#0b2a33";
  ctx.beginPath(); ctx.moveTo(tp[0] + 10, tp[1]); ctx.lineTo(tp[0] - S * 0.12, tp[1] - S * 0.1); ctx.lineTo(tp[0] - S * 0.06, tp[1]); ctx.lineTo(tp[0] - S * 0.12, tp[1] + S * 0.09); ctx.closePath(); ctx.fill();

  /* the head, facing left, at the top of the neck */
  const [hx, hy] = C[0], k = S * 0.0021, nod = Math.sin(t * 0.4) * 0.04;
  ctx.save(); ctx.translate(hx, hy); ctx.rotate(-0.12 + nod); ctx.scale(k, k);
  ctx.fillStyle = "#0c2e37";                                                /* frill fins behind the head */
  for (let i = 0; i < 4; i++) {
    ctx.save(); ctx.rotate(-0.9 + i * 0.32 + Math.sin(t * 0.8 + i) * 0.05);
    ctx.beginPath(); ctx.moveTo(10, -10); ctx.quadraticCurveTo(150, -40, 190, 10); ctx.quadraticCurveTo(120, 10, 30, 20); ctx.fill();
    ctx.restore();
    glowDot(ctx, Math.cos(-0.9 + i * 0.32) * 185, Math.sin(-0.9 + i * 0.32) * 185 + 10, 14, "80,235,255", 0.5 * glow);
  }
  const jaw = 0.12 + 0.06 * Math.sin(t * 0.9);                               /* jaw open a little, breathing */
  ctx.save(); ctx.rotate(jaw);
  ctx.fillStyle = "#0a252d";
  ctx.beginPath(); ctx.moveTo(30, 30); ctx.quadraticCurveTo(-120, 70, -230, 40); ctx.lineTo(-220, 22); ctx.quadraticCurveTo(-100, 30, 20, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#e7f3f2";
  for (let i = 0; i < 7; i++) { const x = -200 + i * 30; ctx.beginPath(); ctx.moveTo(x, 28 - i * 0.6); ctx.lineTo(x + 9, 28 - i * 0.6); ctx.lineTo(x + 4, 8); ctx.fill(); }
  ctx.restore();
  ctx.fillStyle = "#3a0f1a"; ctx.beginPath(); ctx.moveTo(10, 8); ctx.lineTo(-215, 18); ctx.lineTo(-200, 34); ctx.closePath(); ctx.fill();   /* the throat */
  const sk = ctx.createLinearGradient(0, -90, 0, 30);
  sk.addColorStop(0, "#1c5462"); sk.addColorStop(1, "#0b2830");
  ctx.fillStyle = sk;                                                       /* skull and snout */
  ctx.beginPath(); ctx.moveTo(60, 20); ctx.quadraticCurveTo(70, -80, -20, -92); ctx.quadraticCurveTo(-110, -96, -170, -54);
  ctx.quadraticCurveTo(-230, -30, -250, 8); ctx.quadraticCurveTo(-120, 14, 0, 10); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#e7f3f2";
  for (let i = 0; i < 8; i++) { const x = -236 + i * 28; ctx.beginPath(); ctx.moveTo(x, 6); ctx.lineTo(x + 10, 6); ctx.lineTo(x + 5, 26 - (i % 2) * 6); ctx.fill(); }
  ctx.fillStyle = "#0e3640";                                                /* horns and brow ridge */
  ctx.beginPath(); ctx.moveTo(-40, -86); ctx.quadraticCurveTo(10, -170, 90, -190); ctx.quadraticCurveTo(30, -150, 0, -82); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-150, -58); ctx.quadraticCurveTo(-100, -86, -50, -80); ctx.lineTo(-60, -66); ctx.quadraticCurveTo(-100, -70, -150, -50); ctx.fill();
  const ex = -92, ey = -55, open = (0.25 + 0.75 * hp) * (1 - d);                     /* the eye narrows as it weakens */
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  glowDot(ctx, ex, ey, 80, "60,230,255", 0.35 * glow);
  ctx.restore();
  ctx.fillStyle = "#bff8ff"; ctx.beginPath(); ctx.ellipse(ex, ey, 26, 16 * open, -0.15, 0, TAU); ctx.fill();
  ctx.fillStyle = "#38dcff"; ctx.beginPath(); ctx.ellipse(ex, ey, 18, 13 * open, -0.15, 0, TAU); ctx.fill();
  ctx.fillStyle = "#021015"; ctx.beginPath(); ctx.ellipse(ex - 2 + Math.sin(t * 0.3) * 3, ey, 3.5, 12 * open, -0.15, 0, TAU); ctx.fill();
  ctx.save(); ctx.globalCompositeOperation = "lighter";                     /* lights along the snout */
  for (let i = 0; i < 5; i++) glowDot(ctx, -200 + i * 34, -22 - i * 9, 8, "80,235,255", (0.3 + 0.4 * Math.sin(t * 2 + i)) * glow);
  ctx.restore();
  ctx.restore();
  if (d > 0) bubbles(ctx, hx - S * 0.2, h, S * 0.5, d * DIE_SECS * FADE_AT, 30);
}

/* ---- Captain Saltbeard: a ghost galleon at anchor, its captain looming in the sky -- */
function pirateScene() {
  const r = seeded(43);
  return { stars: Array.from({ length: 110 }, () => ({ x: r(), y: r() * 0.6, s: 0.4 + r() * 1.2, ph: r() * TAU })),
           clouds: Array.from({ length: 7 }, () => ({ x: r(), y: 0.08 + r() * 0.35, s: 0.6 + r() * 0.8, v: 4 + r() * 6 })),
           shot: null, nextShot: 3 };
}
function cloud(ctx, x, y, s, col) {
  ctx.fillStyle = col; ctx.beginPath();
  for (const [dx, dy, r] of [[0, 0, 60], [60, 10, 46], [-58, 12, 42], [24, -26, 40], [-24, -18, 36], [100, 22, 30], [-96, 22, 28]]) {
    ctx.moveTo(x + dx * s + r * s, y + dy * s); ctx.arc(x + dx * s, y + dy * s, r * s, 0, TAU);
  }
  ctx.fill();
}
function drawPirate(ctx, w, h, t, sc) {
  const hp = monster.hp, d = monster.die, hz = h * 0.74;                    /* d: he fades off, the ship goes under */
  const sky = ctx.createLinearGradient(0, 0, 0, hz);
  sky.addColorStop(0, "#060a1c"); sky.addColorStop(0.7, "#151a3a"); sky.addColorStop(1, "#2a2350");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, hz);
  for (const s of sc.stars) {
    ctx.fillStyle = "rgba(230,235,255," + (0.35 + 0.35 * Math.sin(t * 1.6 + s.ph)).toFixed(3) + ")";
    ctx.fillRect(s.x * w, s.y * hz, s.s, s.s);
  }
  const mx = w * 0.07, my = h * 0.13;                                       /* the moon */
  glowDot(ctx, mx, my, 120, "200,230,255", 0.25);
  ctx.fillStyle = "#e9f1ff"; ctx.beginPath(); ctx.arc(mx, my, 34, 0, TAU); ctx.fill();
  ctx.fillStyle = "rgba(160,175,210,.35)";
  for (const [dx, dy, r] of [[-10, -8, 7], [12, 6, 5], [-4, 14, 4]]) { ctx.beginPath(); ctx.arc(mx + dx, my + dy, r, 0, TAU); ctx.fill(); }

  /* the captain, a ghost the size of the sky, fading as he weakens */
  const cx = w * 0.87, cy = h * 0.36, S = clamp(Math.min(w, h) * 0.00115, 0.5, 1.2) * (1 + d * 0.35), fade = (0.35 + 0.65 * hp) * (1 - d);
  const bob = Math.sin(t * 0.6) * 8 - d * 90;
  ctx.save(); ctx.translate(cx, cy + bob); ctx.scale(S, S); ctx.globalAlpha = fade;
  const body = ctx.createLinearGradient(0, -40, 0, 330);
  body.addColorStop(0, "rgba(110,255,200,.26)"); body.addColorStop(1, "rgba(110,255,200,0)");
  ctx.fillStyle = body;                                                     /* coat and shoulders, into the mist */
  ctx.beginPath(); ctx.moveTo(-70, 40); ctx.quadraticCurveTo(-220, 70, -260, 200); ctx.lineTo(-200, 330); ctx.lineTo(200, 330); ctx.lineTo(260, 200);
  ctx.quadraticCurveTo(220, 70, 70, 40); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "rgba(240,200,90,.45)";                                    /* epaulettes */
  for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sx * 170, 92, 52, 18, sx * 0.35, 0, TAU); ctx.fill(); }
  ctx.strokeStyle = "rgba(240,200,90,.35)"; ctx.lineWidth = 3;
  for (const sx of [-1, 1]) for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(sx * (130 + i * 16), 104); ctx.lineTo(sx * (126 + i * 17), 128 + (i % 2) * 6); ctx.stroke(); }
  const face = ctx.createRadialGradient(0, -10, 10, 0, 0, 110);
  face.addColorStop(0, "rgba(170,255,220,.42)"); face.addColorStop(1, "rgba(120,255,200,.08)");
  ctx.fillStyle = face; ctx.beginPath(); ctx.ellipse(0, 0, 82, 100, 0, 0, TAU); ctx.fill();
  ctx.lineCap = "round";                                                    /* the beard, drifting */
  for (let i = 0; i < 15; i++) {
    const x0 = -66 + i * 9.5, len = 120 + 70 * Math.sin(i * 1.7) ** 2;
    ctx.strokeStyle = "rgba(150,255,210," + (0.18 + 0.12 * (i % 3)).toFixed(2) + ")"; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(x0, 36);
    ctx.bezierCurveTo(x0 + Math.sin(t * 1.1 + i) * 14, 36 + len * 0.4, x0 - 10 + Math.sin(t * 0.9 + i * 0.7) * 22, 36 + len * 0.75, x0 + Math.sin(t * 0.7 + i) * 26, 36 + len);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(6,12,24,.75)";                                       /* eye sockets, mouth */
  for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sx * 30, -12, 20, 15, sx * -0.2, 0, TAU); ctx.fill(); }
  ctx.beginPath(); ctx.moveTo(-34, 44); ctx.quadraticCurveTo(0, 62, 34, 44); ctx.quadraticCurveTo(0, 54, -34, 44); ctx.fill();
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  for (const sx of [-1, 1]) { glowDot(ctx, sx * 30, -12, 30, "90,255,170", 0.9 * fade); }
  ctx.restore();
  ctx.fillStyle = "#d6ffe9"; for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(sx * 30, -12, 4.5, 0, TAU); ctx.fill(); }
  ctx.globalAlpha = (0.6 + 0.4 * fade) * (1 - d);                           /* the hat stays dark and solid */
  pirateHat(ctx);
  ctx.restore();

  for (const c of sc.clouds) {                                               /* clouds drift across him */
    const x = ((c.x * (w + 400) + t * c.v) % (w + 400)) - 200;
    cloud(ctx, x, c.y * h, c.s, "rgba(28,30,62,.55)");
  }

  /* the sea */
  const sea = ctx.createLinearGradient(0, hz, 0, h);
  sea.addColorStop(0, "#1a2448"); sea.addColorStop(1, "#070b1c");
  ctx.fillStyle = sea; ctx.fillRect(0, hz, w, h - hz);
  ctx.fillStyle = "rgba(220,235,255,.18)";                                   /* moon glint */
  for (let i = 0; i < 9; i++) ctx.fillRect(mx - 30 + Math.sin(t * 2 + i) * 14, hz + 6 + i * 11, 60 - i * 4, 2);

  /* the galleon, rocking, listing as it is hurt */
  const sx = w * 0.24, sy = hz + 4, SS = clamp(w * 0.0005, 0.4, 0.8), list = (1 - hp) * 0.12 + d * 0.45;
  ctx.save();
  if (d > 0) { ctx.beginPath(); ctx.rect(0, 0, w, sy + 42 * SS); ctx.clip(); }    /* going under */
  ctx.translate(sx, sy + Math.sin(t * 0.9) * 3 + Math.pow(d, 1.6) * 520 * SS); ctx.rotate(Math.sin(t * 0.7) * 0.025 + list); ctx.scale(SS, SS);
  ctx.strokeStyle = "#1b1410"; ctx.lineWidth = 7;
  for (const [x, top] of [[-150, -300], [0, -380], [140, -290]]) { ctx.beginPath(); ctx.moveTo(x, -20); ctx.lineTo(x, top); ctx.stroke(); }
  const torn = 1 - hp;
  for (const [x, top, sw, n] of [[-150, -280, 90, 2], [0, -360, 120, 3], [140, -270, 86, 2]]) {    /* ghost sails */
    for (let k = 0; k < n; k++) {
      const y0 = top + k * 95, y1 = y0 + 80, billow = 14 + Math.sin(t * 1.2 + x) * 6;
      ctx.fillStyle = "rgba(170,255,215," + (0.22 + 0.1 * k).toFixed(2) + ")";
      ctx.beginPath(); ctx.moveTo(x - sw / 2, y0); ctx.lineTo(x + sw / 2, y0);
      ctx.quadraticCurveTo(x + sw / 2 + billow, (y0 + y1) / 2, x + sw / 2, y1);
      for (let j = 0; j <= 5; j++) ctx.lineTo(x + sw / 2 - j * sw / 5, y1 - (j % 2) * (10 + torn * 26));   /* ragged hem */
      ctx.quadraticCurveTo(x - sw / 2 + billow, (y0 + y1) / 2, x - sw / 2, y0); ctx.fill();
    }
  }
  const fw = Math.sin(t * 3) * 6;                                           /* the flag */
  ctx.fillStyle = "#0b0b10"; ctx.beginPath(); ctx.moveTo(0, -380); ctx.lineTo(76, -372 + fw); ctx.lineTo(70, -330 + fw); ctx.lineTo(0, -336); ctx.fill();
  ctx.fillStyle = "#e9e6dc"; ctx.beginPath(); ctx.arc(36, -358 + fw / 2, 8, 0, TAU); ctx.fill();
  ctx.fillStyle = "#18100b";                                                 /* hull */
  ctx.beginPath(); ctx.moveTo(-250, -60); ctx.lineTo(220, -60); ctx.lineTo(260, -110); ctx.lineTo(300, -112); ctx.lineTo(250, 10);
  ctx.quadraticCurveTo(0, 40, -230, 10); ctx.lineTo(-270, -90); ctx.lineTo(-240, -92); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#5a3a1e"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-250, -30); ctx.lineTo(240, -30); ctx.stroke();
  for (let i = 0; i < 7; i++) { ctx.fillStyle = "#ffb04a"; ctx.fillRect(-190 + i * 58, -24, 16, 12); }   /* gun ports */
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  for (const [x, y] of [[-262, -96], [292, -120]]) glowDot(ctx, x, y, 26, "255,180,80", 0.7);           /* lanterns */
  ctx.restore();
  ctx.restore();
  ctx.restore();
  if (d > 0) for (let i = 0; i < 3; i++) {                                    /* rings where it went down */
    const a = (d * 2.2 + i / 3) % 1;
    ctx.strokeStyle = "rgba(220,235,255," + (0.45 * (1 - a) * Math.min(1, d * 3)).toFixed(3) + ")"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(sx, sy + 6, (40 + a * 160) * SS * 2, (6 + a * 22) * SS * 2, 0, 0, TAU); ctx.stroke();
  }

  /* now and then a broadside: a flash, smoke, and a ball arcing away */
  if (!d && t > sc.nextShot && !sc.shot) { sc.shot = { t0: t, port: Math.floor(Math.random() * 7) }; sc.nextShot = t + 4 + Math.random() * 4; }
  if (sc.shot) {
    const u = (t - sc.shot.t0) / 1.6, px = sx + (-190 + sc.shot.port * 58 + 8) * SS, py = sy - 18 * SS;
    if (u > 1) sc.shot = null;
    else {
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      glowDot(ctx, px, py, 50 * (1 - u), "255,200,120", 0.9 * (1 - u));
      ctx.restore();
      ctx.fillStyle = "rgba(200,205,220," + (0.4 * (1 - u)).toFixed(3) + ")";
      ctx.beginPath(); ctx.arc(px - 20 * u, py - 10 * u, 18 + 40 * u, 0, TAU); ctx.fill();
      ctx.fillStyle = "#0a0a0a"; ctx.beginPath(); ctx.arc(px - u * w * 0.35, py - Math.sin(u * Math.PI) * h * 0.18, 5, 0, TAU); ctx.fill();
    }
  }
  ctx.strokeStyle = "rgba(160,190,240,.22)"; ctx.lineWidth = 1.5;          /* waves */
  for (let row = 0; row < 6; row++) {
    const y = hz + 14 + row * row * 9 + 6, amp = 2 + row;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 12) ctx.lineTo(x, y + Math.sin(x * 0.03 + t * (0.8 + row * 0.2) + row) * amp);
    ctx.stroke();
  }
}

/* ---- DRY_RUN: a machine face over a field of circuits, scanning the team ------------- */
function aiScene() {
  const r = seeded(71), traces = [];
  for (let i = 0; i < 46; i++) {                                            /* circuit traces, in fractions of the screen */
    let x = r(), y = r();
    const pts = [[x, y]];
    for (let k = 0; k < 4; k++) {
      if (k % 2) y += (r() - 0.5) * 0.3; else x += (r() - 0.5) * 0.3;
      pts.push([x, y]);
    }
    traces.push({ pts, ph: r() * 10, v: 0.15 + r() * 0.25 });
  }
  return { traces, rain: Array.from({ length: 40 }, () => ({ x: r(), y: r(), v: 30 + r() * 80, n: 6 + Math.floor(r() * 14) })),
           next: 4, scan: null, glitch: 0 };
}
const HUD = ["DRY_RUN v9 // HYDRATION AUDIT", "SUBJECTS: 60% WATER", "TARGET: 0%", "STATUS: OPTIMIZING"];
const HUD_DOWN = ["DRY_RUN v9 // HYDRATION AUDIT", "ERR: LIQUID IN CHASSIS", "CORE: DAMP", "STATUS: SHUTTING DOWN"];
function drawAI(ctx, w, h, t, sc) {
  const hp = monster.hp, d = monster.die, live = 1 - d, RED = "255,52,64";   /* d: it shorts out and slumps */
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#050509"); bg.addColorStop(1, "#110810");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.lineWidth = 1.2; ctx.lineJoin = "round";
  for (const tr of sc.traces) {                                             /* circuits with pulses running along */
    ctx.strokeStyle = "rgba(" + RED + ",.11)"; ctx.beginPath();
    tr.pts.forEach(([x, y], i) => i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)); ctx.stroke();
    const end = tr.pts[tr.pts.length - 1];
    ctx.fillStyle = "rgba(" + RED + ",.3)"; ctx.beginPath(); ctx.arc(end[0] * w, end[1] * h, 2.5, 0, TAU); ctx.fill();
    const u = ((t * tr.v + tr.ph) % 1.6) / 1.6 * (tr.pts.length - 1), i = Math.floor(u), f = u - i;
    if (i < tr.pts.length - 1) {
      const a = tr.pts[i], b = tr.pts[i + 1];
      glowDot(ctx, (a[0] + (b[0] - a[0]) * f) * w, (a[1] + (b[1] - a[1]) * f) * h, 6, RED, 0.8);
    }
  }
  ctx.font = "10px ui-monospace, Consolas, monospace";
  for (const d of sc.rain) {                                                /* data falling */
    const y0 = (d.y * h + t * d.v) % (h + 200) - 200;
    for (let k = 0; k < d.n; k++) {
      ctx.fillStyle = "rgba(" + RED + "," + (0.04 + 0.2 * (k / d.n)).toFixed(3) + ")";
      ctx.fillText(((k * 7 + Math.floor(t * 3)) % 2) ? "1" : "0", d.x * w, y0 + k * 12);
    }
  }
  /* the face */
  const S = clamp(Math.min(w * 0.42, h * 0.62), 260, 600), cx = w / 2, cy = h * (0.41 + (1 - hp) * 0.06) + 60 * S / 400 + d * d * h * 0.4;   /* the eye in the gap above the tabs */
  const gx = sc.glitch > t || (d > 0 && d < 0.5) ? (Math.random() - 0.5) * (d ? 34 : 18) : 0;
  ctx.save(); ctx.translate(cx + gx, cy); ctx.scale(S / 400, S / 400);
  ctx.strokeStyle = "#1a1b22"; ctx.lineWidth = 14; ctx.lineCap = "round";   /* cables down to the floor */
  for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo(sx * (120 + i * 18), 150);
    ctx.bezierCurveTo(sx * (200 + i * 40), 330, sx * (330 + i * 70), 320 + Math.sin(t + i) * 10, sx * (420 + i * 110), 700); ctx.stroke();
    ctx.strokeStyle = "rgba(" + RED + ",.25)"; ctx.lineWidth = 2; ctx.stroke(); ctx.strokeStyle = "#1a1b22"; ctx.lineWidth = 14;
  }
  const plate = ctx.createLinearGradient(0, -210, 0, 210);
  plate.addColorStop(0, "#343846"); plate.addColorStop(0.5, "#1c1e27"); plate.addColorStop(1, "#0c0d12");
  ctx.fillStyle = plate;                                                    /* the mask: brow, cheeks, narrow jaw */
  ctx.beginPath(); ctx.moveTo(-170, -150); ctx.lineTo(-60, -205); ctx.lineTo(60, -205); ctx.lineTo(170, -150); ctx.lineTo(190, -20);
  ctx.lineTo(130, 120); ctx.lineTo(50, 190); ctx.lineTo(-50, 190); ctx.lineTo(-130, 120); ctx.lineTo(-190, -20); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#5c6274"; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.strokeStyle = "rgba(120,128,150,.35)"; ctx.lineWidth = 1.5;            /* panel seams */
  for (const [a, b, c, d] of [[-170, -150, -120, -40], [170, -150, 120, -40], [-120, -40, -60, 60], [120, -40, 60, 60], [-60, 60, 60, 60], [0, -205, 0, -120]]) {
    ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke();
  }
  for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) {                    /* cheek vents */
    const on = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * 3 + i + sx));
    ctx.fillStyle = "rgba(" + RED + "," + (on * 0.7 * (0.4 + 0.6 * hp) * live).toFixed(3) + ")";
    ctx.fillRect(sx * 150 - (sx > 0 ? 34 : 0), -10 + i * 14, 34, 5);
  }
  ctx.fillStyle = "#0a0a0f";                                                /* mouth grille, lit when it "talks" */
  ctx.fillRect(-58, 110, 116, 46);
  const talk = Math.max(0, Math.sin(t * 1.3)) * Math.abs(Math.sin(t * 11)) * live;
  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = "rgba(" + RED + "," + (0.15 + 0.7 * talk * (1 - Math.abs(i - 3) / 4)).toFixed(3) + ")";
    ctx.fillRect(-52 + i * 16, 116, 10, 34);
  }
  /* the eye: a lens of rings, turning, looking about */
  const lx = Math.sin(t * 0.37) * 16, ly = Math.sin(t * 0.23) * 6;
  ctx.fillStyle = "#07070a"; ctx.beginPath(); ctx.arc(0, -60, 92, 0, TAU); ctx.fill();
  ctx.strokeStyle = "#60667a"; ctx.lineWidth = 4; ctx.stroke();
  ctx.save(); ctx.translate(lx, -60 + ly);
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  glowDot(ctx, 0, 0, 140, RED, 0.35 * (0.3 + 0.7 * hp) * live);
  ctx.restore();
  for (const [r, n, v, wd] of [[72, 24, 0.4, 5], [56, 12, -0.7, 4], [40, 6, 1.1, 3]]) {
    ctx.strokeStyle = "rgba(" + RED + "," + (0.75 * live).toFixed(3) + ")"; ctx.lineWidth = wd;
    for (let i = 0; i < n; i++) { const a = i / n * TAU + t * v; ctx.beginPath(); ctx.arc(0, 0, r, a, a + TAU / n * 0.6); ctx.stroke(); }
  }
  const flick = (hp < 0.4 && Math.sin(t * 23) > 0.6 ? 0.35 : 1) * (d ? live * (Math.random() < 0.5 ? 0.2 : 1) : 1);   /* a hurt eye flickers */
  const core = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
  core.addColorStop(0, "rgba(255,240,240," + flick + ")"); core.addColorStop(0.4, "rgba(255,70,80," + flick + ")"); core.addColorStop(1, "rgba(120,0,10,0)");
  ctx.fillStyle = core; ctx.beginPath(); ctx.arc(0, 0, 26, 0, TAU); ctx.fill();
  if (d > 0.15 && d < 0.6) {                                                /* the picture shrinks to a line and goes */
    const u = (d - 0.15) / 0.45;
    ctx.fillStyle = "rgba(255,235,235," + (1 - u * 0.5).toFixed(3) + ")"; ctx.fillRect(-90 * (1 - u), -2, 180 * (1 - u), 4);
  }
  ctx.restore();
  const cracks = Math.floor((1 - hp) * 5);                                  /* damage */
  ctx.strokeStyle = "rgba(255,120,120,.55)"; ctx.lineWidth = 2;
  for (let i = 0; i < cracks; i++) {
    const x0 = [-140, 120, -40, 80, -100][i], y0 = [-120, -100, 40, 130, 80][i];
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + 22, y0 + 18); ctx.lineTo(x0 + 14, y0 + 40); ctx.lineTo(x0 + 34, y0 + 58); ctx.stroke();
  }
  ctx.restore();
  /* two hands gripping the bottom corners */
  for (const sxn of [-1, 1]) {
    const bx = sxn < 0 ? w * 0.06 : w * 0.94, by = h + 20 + d * S * 0.7;
    ctx.save(); ctx.translate(bx, by); ctx.scale(sxn * S / 400, S / 400);
    ctx.fillStyle = "#1c1e27"; ctx.strokeStyle = "#5c6274"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-70, 0); ctx.lineTo(-60, -120); ctx.lineTo(60, -130); ctx.lineTo(80, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    for (let f = 0; f < 3; f++) {                                           /* fingers, curling in and out */
      const fx = -40 + f * 45, bend = (0.5 + 0.15 * Math.sin(t * 0.8 + f)) * live + 0.05 * d;
      ctx.save(); ctx.translate(fx, -125);
      for (let seg = 0; seg < 3; seg++) {
        ctx.rotate(seg ? bend : -0.2);
        ctx.fillStyle = "#23252f"; ctx.beginPath(); ctx.roundRect(-11, -58, 22, 58, 8); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "rgba(" + RED + ",.6)"; ctx.beginPath(); ctx.arc(0, 0, 4, 0, TAU); ctx.fill();
        ctx.translate(0, -56);
      }
      ctx.restore();
    }
    ctx.restore();
  }
  /* a scan sweeps the page now and then */
  if (!d && t > sc.next && !sc.scan) { sc.scan = t; sc.next = t + 7 + Math.random() * 5; }
  if (sc.scan) {
    const u = (t - sc.scan) / 2.4;
    if (u > 1) { sc.scan = null; sc.glitch = hp < 0.6 ? t + 0.25 : 0; }
    else {
      const y = u * h, ex = cx, ey = cy - 60 * S / 400;
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      const g = ctx.createLinearGradient(0, y - 40, 0, y + 4);
      g.addColorStop(0, "rgba(" + RED + ",0)"); g.addColorStop(1, "rgba(" + RED + ",.22)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(0, y - 40); ctx.lineTo(0, y + 2); ctx.lineTo(w, y + 2); ctx.lineTo(w, y - 40); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "rgba(" + RED + ",.7)"; ctx.fillRect(0, y, w, 2);
      ctx.restore();
    }
  }
  ctx.fillStyle = "rgba(" + RED + ",.55)"; ctx.font = "11px ui-monospace, Consolas, monospace";   /* readouts */
  (d ? HUD_DOWN : HUD).forEach((s, i) => { if (Math.sin(t * 2 + i * 1.3) > -0.85) ctx.fillText(s, 18, h - 70 + i * 15); });
  ctx.textAlign = "right";
  ctx.fillText("INTEGRITY " + Math.round(hp * 100) + "%", w - 18, h - 70);
  ctx.fillText(d ? "SHUTTING DOWN…" : sc.scan ? "SCANNING…" : "IDLE", w - 18, h - 55);
  ctx.textAlign = "left";
}

/* ---- goal effects (rev 1.55.2): someone reaches their goal and the team lands a hit.
   Played over the whole page by themefx.js holidayGoal; each one aims at where its
   monster is drawn now and makes it flinch. None once the monster is beaten. -------- */
const hitMonster = () => { monster.hitAt = performance.now() / 1000; };
const ease = u => 1 - (1 - u) * (1 - u);
const bez = (a, c, b, u) => [(1 - u) * (1 - u) * a[0] + 2 * (1 - u) * u * c[0] + u * u * b[0],
                             (1 - u) * (1 - u) * a[1] + 2 * (1 - u) * u * c[1] + u * u * b[1]];
/* A burst of drops at (x, y) from time t0 (s): they fly out, fall and fade. */
function splash(x, y, t0, n, spread, up) {
  return { t0, x, y, d: Array.from({ length: n }, () => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * spread, v = 140 + Math.random() * 260;
    return { vx: Math.cos(a) * v, vy: Math.sin(a) * v * up, r: 1.5 + Math.random() * 3.5 };
  }) };
}
function drawSplash(ctx, sp, t, rgb) {
  const a = t - sp.t0;
  if (a < 0 || a > 1.1) return;
  const k = 1 - a / 1.1;
  ctx.strokeStyle = "rgba(" + rgb + "," + (0.7 * k).toFixed(3) + ")"; ctx.lineWidth = 3 * k + 0.5;   /* the ring */
  ctx.beginPath(); ctx.ellipse(sp.x, sp.y, 20 + a * 150, 8 + a * 60, 0, 0, TAU); ctx.stroke();
  ctx.fillStyle = "rgba(" + rgb + "," + (0.9 * k).toFixed(3) + ")";
  for (const q of sp.d) { ctx.beginPath(); ctx.arc(sp.x + q.vx * a, sp.y + q.vy * a + 420 * a * a, q.r * (0.5 + k * 0.5), 0, TAU); ctx.fill(); }
}
/* Where each monster's face is now, in page px (the same sums as its scene); s = its size. */
function aim(key, w, h) {
  const hp = monster.hp;
  if (key === "kraken") { const mw = clamp(w * 0.5, 380, 940); return { x: w / 2, y: h * (0.03 + (1 - hp) * 0.24) + mw * 0.62, s: mw }; }
  if (key === "leviathan") { const S = Math.min(w, h * 1.4); return { x: w * 0.8 - S * 0.19, y: h * 0.3 + (1 - hp) * h * 0.12 - S * 0.11, s: S }; }
  if (key === "pirate") { const SS = clamp(w * 0.0005, 0.4, 0.8); return { x: w * 0.24, y: h * 0.74 - 120 * SS, s: SS, cx: w * 0.87, cy: h * 0.36 }; }
  const S = clamp(Math.min(w * 0.42, h * 0.62), 260, 600);                 /* the AI's eye */
  return { x: w / 2, y: h * (0.41 + (1 - hp) * 0.06), s: S };
}

/* Kraken: three jets of water arc up from the glasses into its face. */
function krakenGoal(w, h) {
  if (monster.hp <= 0) return null;
  const A = aim("kraken", w, h), secs = 2.6, FLY = 0.65, splashes = [];
  const J = [-1, 0, 1].map((k, i) => {
    const from = [w * (0.5 + k * 0.32), h + 10], to = [A.x + k * A.s * 0.22, A.y + (k ? 0 : A.s * 0.12)];
    return { from, to, c: [(from[0] + to[0]) / 2 + k * w * 0.08, Math.min(from[1], to[1]) - h * 0.1], t0: 0.15 + i * 0.28, hit: false };
  });
  return { secs, draw(ctx, u) {
    const t = u * secs;
    ctx.lineCap = "round";
    for (const j of J) {
      const a = (t - j.t0) / FLY;
      if (a <= 0) continue;
      const head = Math.min(1, a), tail = clamp(a - 0.45, 0, 1), fade = clamp(1.8 - a, 0, 1);
      if (a >= 1 && !j.hit) { j.hit = true; hitMonster(); splashes.push(splash(j.to[0], j.to[1], t, 22, 2.6, 1)); }
      if (tail >= 1) continue;
      for (const [wd, col] of [[22, "rgba(60,180,230,"], [12, "rgba(150,225,255,"], [4, "rgba(255,255,255,"]]) {
        ctx.strokeStyle = col + (0.85 * fade).toFixed(3) + ")"; ctx.lineWidth = wd;
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) { const p = bez(j.from, j.c, j.to, tail + (head - tail) * i / 24); i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }
        ctx.stroke();
      }
    }
    for (const sp of splashes) drawSplash(ctx, sp, t, "180,235,255");
  } };
}

/* Leviathan: a wave rolls in from the left, rears up and breaks over its head. */
function leviathanGoal(w, h) {
  if (monster.hp <= 0) return null;
  const A = aim("leviathan", w, h), secs = 2.8, RUN = 1.3, splashes = [];
  let hit = false;
  return { secs, draw(ctx, u) {
    const t = u * secs, r = clamp(t / RUN, 0, 1), F = -w * 0.1 + (A.x + w * 0.1) * ease(r);
    const top = h - (h - A.y + 30) * (0.25 + 0.75 * r);                     /* the crest climbs as it runs */
    const fall = clamp((t - RUN) / (secs - RUN), 0, 1), crest = top + (h - top) * ease(fall) * 0.9;
    if (r >= 1 && !hit) { hit = true; hitMonster(); splashes.push(splash(A.x, A.y, t, 40, 2.2, 1.2)); }
    const alpha = 1 - fall * fall, lip = Math.min(140, w * 0.09) * (1 - fall);
    const pts = [];
    for (let i = 0; i <= 40; i++) {                                         /* a broad swell rising to the crest */
      const x = -10 + (F + 10) * i / 40, s = i / 40, k = clamp((s - 0.15) / 0.85, 0, 1), sm = k * k * (3 - 2 * k);
      pts.push([x, h - (h - crest) * (0.12 + 0.88 * Math.pow(sm, 1.4)) + Math.sin(x * 0.03 + t * 6) * 6 * s]);
    }
    const g = ctx.createLinearGradient(0, crest, 0, h);
    g.addColorStop(0, "rgba(120,230,250," + (0.75 * alpha).toFixed(3) + ")"); g.addColorStop(1, "rgba(10,70,110," + (0.55 * alpha).toFixed(3) + ")");
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-10, h + 10);
    for (const p of pts) ctx.lineTo(p[0], p[1]);
    ctx.quadraticCurveTo(F + lip, crest - lip * 0.2, F + lip * 0.6, crest + lip * 0.7);   /* the curl at the front */
    ctx.lineTo(F + lip * 0.3, h + 10); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255," + (0.8 * alpha).toFixed(3) + ")"; ctx.lineWidth = 3;   /* foam */
    ctx.beginPath(); pts.slice(20).forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
    ctx.quadraticCurveTo(F + lip, crest - lip * 0.2, F + lip * 0.6, crest + lip * 0.7); ctx.stroke();
    for (const sp of splashes) drawSplash(ctx, sp, t, "200,245,255");
  } };
}

/* Captain Saltbeard: fresh-water balloons lobbed at the ship and at him. */
function pirateGoal(w, h) {
  if (monster.hp <= 0) return null;
  const A = aim("pirate", w, h), secs = 2.9, FLY = 0.9, splashes = [];
  const B = Array.from({ length: 6 }, (_, i) => {
    const capt = i % 2 === 1, from = [w * (0.15 + Math.random() * 0.7), h + 20];
    const to = capt ? [A.cx + (Math.random() - 0.5) * 80, A.cy + (Math.random() - 0.5) * 60]
                    : [A.x + (Math.random() - 0.5) * 300 * A.s, A.y + (Math.random() - 0.3) * 120 * A.s];
    return { from, to, c: [(from[0] + to[0]) / 2, Math.min(from[1], to[1]) - h * 0.3], t0: i * 0.22, hit: false,
             hue: ["#4fb6ff", "#6fd3ff", "#3d8bff"][i % 3], spin: (Math.random() - 0.5) * 6 };
  });
  return { secs, draw(ctx, u) {
    const t = u * secs;
    for (const b of B) {
      const a = (t - b.t0) / FLY;
      if (a <= 0) continue;
      if (a >= 1) { if (!b.hit) { b.hit = true; hitMonster(); splashes.push(splash(b.to[0], b.to[1], t, 18, 3, 1)); } continue; }
      const [x, y] = bez(b.from, b.c, b.to, a), r = 13 + 4 * Math.sin(a * 3);
      ctx.save(); ctx.translate(x, y); ctx.rotate(a * b.spin);
      ctx.fillStyle = b.hue; ctx.beginPath(); ctx.ellipse(0, 0, r, r * 1.15, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-3, r * 1.1); ctx.lineTo(3, r * 1.1); ctx.lineTo(0, r * 1.45); ctx.closePath(); ctx.fill();   /* the knot */
      ctx.fillStyle = "rgba(255,255,255,.55)"; ctx.beginPath(); ctx.ellipse(-r * 0.35, -r * 0.4, r * 0.28, r * 0.18, -0.6, 0, TAU); ctx.fill();
      ctx.restore();
    }
    for (const sp of splashes) drawSplash(ctx, sp, t, "150,215,255");
  } };
}

/* DRY_RUN: a bucket's worth of water over its eye; it shorts out and says so. */
function aiGoal(w, h) {
  if (monster.hp <= 0) return null;
  const A = aim("ai", w, h), secs = 2.8, FALL = 0.55, wd = A.s * 0.32, splashes = [], MSG = "ERR: LIQUID IN CHASSIS";
  const sparks = Array.from({ length: 26 }, () => ({ x: (Math.random() - 0.5) * A.s * 0.9, y: (Math.random() - 0.3) * A.s * 0.8,
                                                     t: FALL + Math.random() * 1.4, a: Math.random() * TAU }));
  let hit = false;
  return { secs, draw(ctx, u) {
    const t = u * secs, a = clamp(t / FALL, 0, 1), end = clamp((t - FALL) / 0.6, 0, 1);
    if (a >= 1 && !hit) { hit = true; hitMonster(); splashes.push(splash(A.x, A.y - wd * 0.3, t, 40, 3.4, 0.8)); }
    if (end < 1) {                                                           /* the falling sheet of water */
      const y0 = -h * 0.1 + (A.y + h * 0.1) * end, y1 = -h * 0.1 + (A.y + h * 0.1) * ease(a);
      const g = ctx.createLinearGradient(0, y0, 0, y1 + 1);
      g.addColorStop(0, "rgba(120,210,255,.15)"); g.addColorStop(1, "rgba(170,235,255,.75)");
      ctx.fillStyle = g; ctx.beginPath();
      ctx.moveTo(A.x - wd * 0.35, y0); ctx.lineTo(A.x + wd * 0.35, y0);
      ctx.lineTo(A.x + wd / 2 + Math.sin(t * 20) * 4, y1); ctx.lineTo(A.x - wd / 2 - Math.sin(t * 17) * 4, y1); ctx.closePath(); ctx.fill();
    }
    if (hit) {
      const g2 = clamp(1 - (t - FALL) / (secs - FALL), 0, 1);
      for (let i = 0; i < 7; i++) if (Math.random() < 0.55 * g2) {           /* glitch bars */
        const y = A.y + (Math.random() - 0.5) * A.s, bh = 3 + Math.random() * 14, x = A.x - A.s * 0.6 + (Math.random() - 0.5) * 60;
        ctx.fillStyle = Math.random() < 0.5 ? "rgba(255,52,64,.35)" : "rgba(60,230,255,.3)"; ctx.fillRect(x, y, A.s * 1.2, bh);
      }
      ctx.strokeStyle = "#fff3a0"; ctx.lineWidth = 2; ctx.lineCap = "round";   /* sparks */
      for (const s of sparks) {
        const k = (t - s.t) / 0.25;
        if (k < 0 || k > 1) continue;
        const x = A.x + s.x, y = A.y + s.y, L = 8 + 18 * k;
        ctx.globalAlpha = 1 - k; ctx.beginPath();
        for (let j = 0; j < 4; j++) { const an = s.a + j * TAU / 4; ctx.moveTo(x + Math.cos(an) * L * 0.3, y + Math.sin(an) * L * 0.3); ctx.lineTo(x + Math.cos(an) * L, y + Math.sin(an) * L); }
        ctx.stroke();
      }
      ctx.globalAlpha = Math.min(1, g2 * 3);
      const n = Math.floor(clamp((t - FALL - 0.2) / 0.9, 0, 1) * MSG.length);  /* it types its own error */
      ctx.font = "700 " + Math.round(clamp(A.s * 0.055, 14, 24)) + "px ui-monospace, Consolas, monospace";
      ctx.textAlign = "center"; ctx.fillStyle = "#ff3440";
      ctx.fillText(MSG.slice(0, n) + (Math.floor(t * 4) % 2 ? "_" : ""), A.x, A.y + A.s * 0.68);
      ctx.textAlign = "left"; ctx.globalAlpha = 1;
    }
    for (const sp of splashes) drawSplash(ctx, sp, t, "170,235,255");
  } };
}

/* ---- aftermath (rev 1.62.0): what the page shows from the kill to the end of the week -- */

/* Kraken: clear water, fish back, and a much smaller kraken behind a rock with a white flag. */
function krakenAfter(ctx, w, h, t, sc) {
  const A = afterOf(sc, r => ({
    fish: Array.from({ length: 16 }, () => ({ x: r(), y: r(), s: 0.7 + r() * 0.8, v: 18 + r() * 14 })),
    kelp: Array.from({ length: 9 }, (_, i) => ({ x: (i + 0.3 + r() * 0.4) / 9, L: 0.1 + r() * 0.14, ph: r() * TAU, wd: 4 + r() * 4,
                                                c: ["#1f6a55", "#2a7d5e", "#185a4c"][i % 3] }))
  }));
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#05253c"); bg.addColorStop(0.6, "#0a3a50"); bg.addColorStop(1, "#0f4658");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.save(); ctx.globalCompositeOperation = "lighter";                     /* stronger light now it's gone */
  for (let i = 0; i < 8; i++) {
    const x0 = w * (0.02 + i * 0.14) + Math.sin(t * 0.15 + i * 1.3) * 40;
    const g = ctx.createLinearGradient(0, 0, 0, h * 0.9);
    g.addColorStop(0, "rgba(140,220,240,.12)"); g.addColorStop(1, "rgba(140,220,240,0)");
    ctx.fillStyle = g; ctx.beginPath();
    ctx.moveTo(x0, 0); ctx.lineTo(x0 + 80, 0); ctx.lineTo(x0 + 240, h * 0.9); ctx.lineTo(x0 + 100, h * 0.9); ctx.fill();
  }
  ctx.restore();
  for (const f of A.fish) {                                                  /* a school, swimming by */
    const x = ((f.x * (w + 200) + t * f.v) % (w + 200)) - 100, y = h * (0.3 + f.y * 0.28) + Math.sin(t * 0.8 + f.x * 9) * 12, s = f.s;
    const wag = Math.sin(t * 8 + f.x * 20) * 2 * s;
    ctx.fillStyle = "rgba(170,225,235,.4)";
    ctx.beginPath(); ctx.ellipse(x, y, 9 * s, 3.6 * s, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x - 7 * s, y); ctx.lineTo(x - 14 * s, y - 4 * s + wag); ctx.lineTo(x - 14 * s, y + 4 * s + wag); ctx.fill();
  }
  const fy = h * 0.9, floor = x => fy + Math.sin(x * 0.012) * 10 + Math.sin(x * 0.031) * 5;
  ctx.lineCap = "round";
  for (const k of A.kelp) {                                                  /* kelp */
    const bx = k.x * w;
    ctx.strokeStyle = k.c; ctx.lineWidth = k.wd; ctx.beginPath(); ctx.moveTo(bx, floor(bx) + 8);
    for (let i = 1; i <= 10; i++) { const u = i / 10; ctx.lineTo(bx + Math.sin(t * 0.7 + k.ph + u * 3) * 16 * u, floor(bx) + 8 - k.L * h * u); }
    ctx.stroke();
  }
  ctx.fillStyle = "#123b45"; ctx.beginPath(); ctx.moveTo(0, h);              /* sand */
  for (let x = 0; x <= w + 20; x += 20) ctx.lineTo(x, floor(x));
  ctx.lineTo(w, h); ctx.closePath(); ctx.fill();

  const s = clamp(Math.min(w, h) * 0.0012, 0.6, 1.1), kx = w * 0.5, ky = floor(w * 0.5) + 2;
  ctx.save(); ctx.translate(kx, ky); ctx.scale(s, s);
  const bob = Math.sin(t * 0.6) * 3;
  ctx.beginPath(); ctx.ellipse(0, -34 + bob, 50, 54, 0, 0, TAU);             /* its head, peeking */
  const mg = ctx.createRadialGradient(-16, -58, 4, 0, -30, 62);
  mg.addColorStop(0, "#c24d76"); mg.addColorStop(0.55, "#7c2249"); mg.addColorStop(1, "#3d0b26");
  ctx.fillStyle = mg; ctx.fill(); ctx.strokeStyle = "#5e1838"; ctx.lineWidth = 2; ctx.stroke();
  if (t > (A.blink || 0) + 0.2 && Math.random() < 0.005) A.blink = t;
  const lid = Math.max(0.5, clamp(1 - Math.abs(t - (A.blink || -9) - 0.1) / 0.1, 0, 1));
  for (const sx of [-1, 1]) {                                                /* sulky eyes */
    const ex = sx * 19, ey = -30 + bob, glance = Math.sin(t * 0.25) * 2;
    ctx.fillStyle = "#2a0616"; ctx.beginPath(); ctx.ellipse(ex, ey, 12, 10, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = "#f6b62a"; ctx.beginPath(); ctx.ellipse(ex, ey + 7 * lid * 0.5, 9.5, 7 * (1 - lid), 0, 0, TAU); ctx.fill();
    ctx.fillStyle = "#14030b"; ctx.fillRect(ex - 5 + glance, ey + 7 * lid * 0.5 - 1, 10, 2);
    ctx.strokeStyle = "#3d0b22"; ctx.lineWidth = 4; ctx.lineCap = "round";   /* brows up in the middle: sorry */
    ctx.beginPath(); ctx.moveTo(ex + sx * 12, ey - 10); ctx.quadraticCurveTo(ex, ey - 14, ex - sx * 10, ey - 19); ctx.stroke();
  }
  ctx.fillStyle = "#0c2a33"; ctx.beginPath(); ctx.ellipse(0, 10, 118, 40, 0, Math.PI, TAU); ctx.lineTo(118, 30); ctx.lineTo(-118, 30); ctx.fill();   /* the rock */
  ctx.fillStyle = "rgba(140,200,210,.12)"; ctx.beginPath(); ctx.ellipse(-20, -18, 70, 10, -0.08, 0, TAU); ctx.fill();
  ctx.strokeStyle = "#8f2d55"; ctx.lineWidth = 10;                           /* two arm tips over the rock */
  for (const sx of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(sx * 34, -26); ctx.quadraticCurveTo(sx * 70, -30, sx * 74, -6);
    ctx.quadraticCurveTo(sx * 76, 8, sx * 66, 10); ctx.stroke();
  }
  const wave = Math.sin(t * 2.4);                                            /* the white flag */
  ctx.strokeStyle = "#c9b48a"; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(70, -4); ctx.lineTo(96, -112); ctx.stroke();
  ctx.fillStyle = "rgba(240,242,236,.92)"; ctx.beginPath(); ctx.moveTo(95, -110);
  ctx.quadraticCurveTo(116, -116 + wave * 6, 140, -108 + wave * 4); ctx.lineTo(136, -78 + wave * 4);
  ctx.quadraticCurveTo(114, -86 + wave * 6, 89, -82); ctx.closePath(); ctx.fill();
  ctx.restore();
  bubbles(ctx, kx, h * 0.84, 200 * s, t * 0.35, 8);
  for (const p of sc.snow) {                                                 /* marine snow */
    const y = ((p.y * h + t * p.v) % h), x = p.x * w + Math.sin(t * 0.4 + p.y * 9) * 8;
    ctx.fillStyle = "rgba(210,235,245,.35)"; ctx.beginPath(); ctx.arc(x, y, p.s, 0, TAU); ctx.fill();
  }
}

/* Leviathan: asleep, coiled on the floor of the deep, its lights low; jellyfish drift up. */
function leviathanAfter(ctx, w, h, t, sc) {
  const A = afterOf(sc, r => ({
    jelly: Array.from({ length: 5 }, (_, i) => ({ x: 0.08 + r() * 0.5, y: r(), s: 0.7 + r() * 0.7, v: 6 + r() * 8, ph: r() * TAU,
                                                  rgb: ["120,200,255", "190,140,255", "120,240,220"][i % 3] }))
  }));
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#02070f"); bg.addColorStop(0.6, "#041526"); bg.addColorStop(1, "#072536");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  for (const m of sc.motes) {                                               /* plankton, brighter without it */
    const a = 0.3 + 0.3 * Math.sin(t * 1.3 + m.ph);
    ctx.fillStyle = "rgba(110,235,255," + a.toFixed(3) + ")"; ctx.beginPath();
    ctx.arc(m.x * w + Math.sin(t * 0.2 + m.ph) * 10, (m.y * h - t * 4 + h) % h, m.s, 0, TAU); ctx.fill();
  }
  for (const j of A.jelly) {                                                 /* jellyfish */
    const x = j.x * w + Math.sin(t * 0.2 + j.ph) * 30, span = h + 160, y = ((j.y * span - t * j.v) % span + span) % span - 80;
    const p = 0.5 + 0.5 * Math.sin(t * 1.6 + j.ph), s = j.s * clamp(w / 1200, 0.7, 1.3);
    ctx.save(); ctx.globalCompositeOperation = "lighter"; glowDot(ctx, x, y, 46 * s, j.rgb, 0.22); ctx.restore();
    ctx.strokeStyle = "rgba(" + j.rgb + ",.35)"; ctx.lineWidth = 1.5;
    for (let k = -2; k <= 2; k++) {
      ctx.beginPath(); ctx.moveTo(x + k * 6 * s, y);
      for (let i = 1; i <= 8; i++) ctx.lineTo(x + k * 6 * s + Math.sin(t * 2 + i * 0.8 + k) * 4 * s, y + i * 6 * s * (1 + 0.15 * p));
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(" + j.rgb + ",.4)"; ctx.beginPath();
    ctx.ellipse(x, y, 19 * s * (1 + 0.08 * p), 15 * s * (1 - 0.12 * p), 0, Math.PI, TAU); ctx.closePath(); ctx.fill();
  }
  const S = Math.min(w, h * 1.4), fy = h * 0.93;
  ctx.fillStyle = "#030e16"; ctx.beginPath(); ctx.moveTo(0, h);              /* the floor */
  for (let x = 0; x <= w + 20; x += 20) ctx.lineTo(x, fy + Math.sin(x * 0.007 + 1) * 12 + Math.sin(x * 0.019) * 6);
  ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
  /* the coil: a flat spiral from the head (outside) in to the tail, breathing slowly */
  const cx = w * 0.7, cy = h * 0.86, br = 1 + Math.sin(t * 0.5) * 0.015, N = 90, C = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, a = 2.9 + u * TAU * 1.55, r = S * (0.19 - 0.145 * u) * br;
    C.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.36]);
  }
  const L = [], R = [];
  C.forEach((p, i) => {
    const q = C[Math.min(N, i + 1)], o = C[Math.max(0, i - 1)], a = Math.atan2(q[1] - o[1], q[0] - o[0]), rr = S * (0.085 - 0.06 * i / N) / 2;
    p.push(a, rr);
    L.push([p[0] - Math.sin(a) * rr, p[1] + Math.cos(a) * rr]); R.push([p[0] + Math.sin(a) * rr, p[1] - Math.cos(a) * rr]);
  });
  ctx.beginPath(); ctx.moveTo(L[0][0], L[0][1]);
  for (const p of L) ctx.lineTo(p[0], p[1]);
  for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
  ctx.closePath();
  const bgr = ctx.createLinearGradient(0, cy - S * 0.15, 0, cy + S * 0.12);
  bgr.addColorStop(0, "#123d48"); bgr.addColorStop(1, "#061820");
  ctx.fillStyle = bgr; ctx.fill(); ctx.strokeStyle = "rgba(160,240,255,.12)"; ctx.lineWidth = 2; ctx.stroke();
  ctx.save(); ctx.globalCompositeOperation = "lighter";                     /* its lights, low and slow */
  for (let i = 4; i < N - 2; i += 6) {
    const [x, y, a, rr] = C[i];
    glowDot(ctx, x + Math.sin(a) * rr * 0.3, y - Math.cos(a) * rr * 0.3, rr * 0.35, "80,235,255", 0.1 + 0.08 * Math.sin(t * 0.5 - i * 0.1));
  }
  ctx.restore();
  /* the head, resting on the floor at the outer end, facing left, eyes shut */
  const [hx, hy] = C[0], k = S * 0.0011;
  ctx.save(); ctx.translate(hx, hy); ctx.rotate(0.06); ctx.scale(k, k);
  ctx.fillStyle = "#0c2e37";
  for (let i = 0; i < 4; i++) {                                             /* frills laid back */
    ctx.save(); ctx.rotate(-0.35 + i * 0.22);
    ctx.beginPath(); ctx.moveTo(10, -10); ctx.quadraticCurveTo(150, -30, 200, 10); ctx.quadraticCurveTo(120, 10, 30, 20); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = "#0a252d";                                                /* jaw, shut */
  ctx.beginPath(); ctx.moveTo(30, 30); ctx.quadraticCurveTo(-120, 52, -232, 22); ctx.lineTo(-220, 8); ctx.quadraticCurveTo(-100, 22, 20, 0); ctx.closePath(); ctx.fill();
  const sk = ctx.createLinearGradient(0, -90, 0, 30);
  sk.addColorStop(0, "#1c5462"); sk.addColorStop(1, "#0b2830");
  ctx.fillStyle = sk;
  ctx.beginPath(); ctx.moveTo(60, 20); ctx.quadraticCurveTo(70, -80, -20, -92); ctx.quadraticCurveTo(-110, -96, -170, -54);
  ctx.quadraticCurveTo(-230, -30, -250, 8); ctx.quadraticCurveTo(-120, 14, 0, 10); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#e7f3f2";                                                /* two fangs over the lip */
  for (const x of [-210, -150]) { ctx.beginPath(); ctx.moveTo(x, 8); ctx.lineTo(x + 10, 8); ctx.lineTo(x + 5, 26); ctx.fill(); }
  ctx.fillStyle = "#0e3640";
  ctx.beginPath(); ctx.moveTo(-40, -86); ctx.quadraticCurveTo(10, -170, 90, -190); ctx.quadraticCurveTo(30, -150, 0, -82); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-150, -58); ctx.quadraticCurveTo(-100, -86, -50, -80); ctx.lineTo(-60, -66); ctx.quadraticCurveTo(-100, -70, -150, -50); ctx.fill();
  ctx.strokeStyle = "rgba(120,230,250,.55)"; ctx.lineWidth = 5; ctx.lineCap = "round";   /* the eye, shut */
  ctx.beginPath(); ctx.moveTo(-118, -56); ctx.quadraticCurveTo(-92, -44, -66, -58); ctx.stroke();
  ctx.restore();
  ctx.font = "700 18px ui-monospace, Consolas, monospace";                    /* z z z, in bubbles */
  for (let i = 0; i < 3; i++) {
    const a = (t * 0.3 + i / 3) % 1, x = hx - 250 * k + Math.sin(a * 5 + i) * 10 - a * 30, y = hy - 20 * k - a * h * 0.22;
    ctx.fillStyle = "rgba(170,240,255," + (0.55 * Math.sin(a * Math.PI)).toFixed(3) + ")";
    ctx.save(); ctx.translate(x, y); ctx.scale(0.7 + a * 0.8, 0.7 + a * 0.8); ctx.fillText("z", -5, 6); ctx.restore();
    ctx.strokeStyle = "rgba(200,240,255," + (0.35 * Math.sin(a * Math.PI)).toFixed(3) + ")"; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(x, y, 14 * (0.7 + a * 0.8), 0, TAU); ctx.stroke();
  }
}

/* Captain Saltbeard: dawn over a calm sea; the ship is gone, his hat floats. */
function pirateAfter(ctx, w, h, t, sc) {
  const A = afterOf(sc, r => ({ gulls: Array.from({ length: 4 }, () => ({ x: r(), y: r(), v: 14 + r() * 12, ph: r() * TAU })),
                                planks: Array.from({ length: 3 }, () => ({ x: 0.15 + r() * 0.25, y: r(), a: r() * 3, l: 30 + r() * 40 })) }));
  const hz = h * 0.74, SS = clamp(w * 0.0005, 0.4, 0.8);
  const sky = ctx.createLinearGradient(0, 0, 0, hz);
  sky.addColorStop(0, "#0a0f2a"); sky.addColorStop(0.45, "#28234c"); sky.addColorStop(0.8, "#5e3550"); sky.addColorStop(1, "#8c4c42");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, hz);
  for (const s of sc.stars) if (s.y < 0.3) {                                 /* the last stars */
    ctx.fillStyle = "rgba(230,235,255," + (0.15 + 0.15 * Math.sin(t * 1.6 + s.ph)).toFixed(3) + ")";
    ctx.fillRect(s.x * w, s.y * hz, s.s, s.s);
  }
  const sx = w * 0.62, sr = clamp(w * 0.045, 36, 72);                        /* the sun, coming up */
  ctx.save(); ctx.globalCompositeOperation = "lighter"; glowDot(ctx, sx, hz, sr * 4.5, "255,150,90", 0.3); ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, hz); ctx.clip();
  const sun = ctx.createLinearGradient(0, hz - sr, 0, hz);
  sun.addColorStop(0, "#ffd08a"); sun.addColorStop(1, "#f0844a");
  ctx.fillStyle = sun; ctx.beginPath(); ctx.arc(sx, hz + sr * 0.25, sr, 0, TAU); ctx.fill();
  ctx.restore();
  for (const c of sc.clouds) {
    const x = ((c.x * (w + 400) + t * c.v * 0.6) % (w + 400)) - 200;
    cloud(ctx, x, c.y * h, c.s, "rgba(120,70,100,.45)");
  }
  ctx.strokeStyle = "rgba(16,14,34,.85)"; ctx.lineWidth = 2; ctx.lineCap = "round";   /* gulls */
  for (const g of A.gulls) {
    const x = ((g.x * (w + 200) + t * g.v) % (w + 200)) - 100, y = h * (0.12 + g.y * 0.25) + Math.sin(t * 0.9 + g.ph) * 10, f = Math.sin(t * 5 + g.ph) * 5;
    ctx.beginPath(); ctx.moveTo(x - 13, y - f); ctx.quadraticCurveTo(x - 6, y - 9 - f * 0.6, x, y);
    ctx.quadraticCurveTo(x + 6, y - 9 - f * 0.6, x + 13, y - f); ctx.stroke();
  }
  const sea = ctx.createLinearGradient(0, hz, 0, h);
  sea.addColorStop(0, "#35284a"); sea.addColorStop(1, "#0a0c1e");
  ctx.fillStyle = sea; ctx.fillRect(0, hz, w, h - hz);
  ctx.fillStyle = "rgba(255,180,120,.22)";                                   /* the sun on the water */
  for (let i = 0; i < 12; i++) ctx.fillRect(sx - sr + Math.sin(t * 1.6 + i) * 12 + i * 3, hz + 5 + i * 10, sr * 2 - i * 6, 2);
  ctx.strokeStyle = "rgba(255,200,170,.14)"; ctx.lineWidth = 1.5;            /* a calm swell */
  for (let row = 0; row < 6; row++) {
    const y = hz + 14 + row * row * 9 + 6, amp = 1 + row * 0.6;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 12) ctx.lineTo(x, y + Math.sin(x * 0.025 + t * (0.5 + row * 0.1) + row) * amp);
    ctx.stroke();
  }
  const wx = w * 0.24, wy = hz + 8;                                          /* where the ship went down */
  for (let i = 0; i < 3; i++) {
    const a = (t * 0.25 + i / 3) % 1;
    ctx.strokeStyle = "rgba(220,225,255," + (0.3 * (1 - a)).toFixed(3) + ")"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(wx, wy, 20 + a * 120 * SS * 2, 3 + a * 14 * SS * 2, 0, 0, TAU); ctx.stroke();
  }
  ctx.fillStyle = "#2e1d12";                                                 /* planks */
  for (const p of A.planks) {
    ctx.save(); ctx.translate(w * p.x + Math.sin(t * 0.2 + p.a) * 20, hz + 16 + p.y * 40 + Math.sin(t * 1.1 + p.a) * 2);
    ctx.rotate(p.a + Math.sin(t * 0.7 + p.a) * 0.05); ctx.fillRect(-p.l * SS, -3, p.l * SS * 2, 6); ctx.restore();
  }
  const hx = w * 0.42 + Math.sin(t * 0.15) * 30, hy = hz + 34 + Math.sin(t * 1.1) * 3;   /* his hat, adrift */
  ctx.save(); ctx.translate(hx, hy); ctx.rotate(Math.sin(t * 0.9) * 0.08); ctx.scale(SS * 0.55, SS * 0.55); ctx.translate(0, 60);
  pirateHat(ctx); ctx.restore();
  ctx.strokeStyle = "rgba(200,190,230,.35)"; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.ellipse(hx, hy + 2, 110 * SS * 0.55, 10 * SS, 0, 0, Math.PI); ctx.stroke();
}

/* DRY_RUN: switched off and slumped, the circuits running water, its ticket closed. */
const HUD_AFTER = ["DRY_RUN v9 // SESSION ENDED", "TICKET: CLOSED BY THE TEAM", "RESOLUTION: WON'T FIX", "SUBJECTS: STILL 60% WATER"];
function aiAfter(ctx, w, h, t, sc) {
  const BLUE = "70,200,240";
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#04070c"); bg.addColorStop(1, "#061019");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.lineWidth = 1.2; ctx.lineJoin = "round";
  for (const tr of sc.traces) {                                             /* water in the circuits now */
    ctx.strokeStyle = "rgba(" + BLUE + ",.09)"; ctx.beginPath();
    tr.pts.forEach(([x, y], i) => i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)); ctx.stroke();
    const u = ((t * tr.v * 0.5 + tr.ph) % 1.6) / 1.6 * (tr.pts.length - 1), i = Math.floor(u), f = u - i;
    if (i < tr.pts.length - 1) {
      const a = tr.pts[i], b = tr.pts[i + 1];
      glowDot(ctx, (a[0] + (b[0] - a[0]) * f) * w, (a[1] + (b[1] - a[1]) * f) * h, 5, BLUE, 0.55);
    }
  }
  for (const r of sc.rain) {                                                /* drips, not data */
    const y = (r.y * h + t * r.v * 0.7) % (h + 40) - 20, x = r.x * w;
    ctx.fillStyle = "rgba(" + BLUE + ",.3)"; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, TAU); ctx.fill();
    ctx.fillRect(x - 0.6, y - 10, 1.2, 9);
  }
  const S = clamp(Math.min(w * 0.42, h * 0.62), 260, 600), cx = w / 2, cy = h * 0.47 + 60 * S / 400 + S * 0.1;
  ctx.fillStyle = "rgba(" + BLUE + ",.1)";                                   /* the puddle it sits in */
  ctx.beginPath(); ctx.ellipse(cx, h - 6, S * 0.55, 14, 0, 0, TAU); ctx.fill();
  const da = (t * 0.55) % 1;
  ctx.strokeStyle = "rgba(" + BLUE + "," + (0.3 * (1 - da)).toFixed(3) + ")"; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.ellipse(cx + 12, h - 8, 6 + da * S * 0.3, 2 + da * 8, 0, 0, TAU); ctx.stroke();
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(0.09); ctx.scale(S / 400, S / 400);
  ctx.strokeStyle = "#15161c"; ctx.lineWidth = 14; ctx.lineCap = "round";   /* slack cables */
  for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo(sx * (120 + i * 18), 150);
    ctx.bezierCurveTo(sx * (140 + i * 20), 320, sx * (160 + i * 40), 480, sx * (190 + i * 60), 760); ctx.stroke();
  }
  const plate = ctx.createLinearGradient(0, -210, 0, 210);
  plate.addColorStop(0, "#272b36"); plate.addColorStop(0.5, "#16181f"); plate.addColorStop(1, "#0a0b0f");
  ctx.fillStyle = plate;
  ctx.beginPath(); ctx.moveTo(-170, -150); ctx.lineTo(-60, -205); ctx.lineTo(60, -205); ctx.lineTo(170, -150); ctx.lineTo(190, -20);
  ctx.lineTo(130, 120); ctx.lineTo(50, 190); ctx.lineTo(-50, 190); ctx.lineTo(-130, 120); ctx.lineTo(-190, -20); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#3f4452"; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.strokeStyle = "rgba(120,128,150,.25)"; ctx.lineWidth = 1.5;
  for (const [a, b, c, e] of [[-170, -150, -120, -40], [170, -150, 120, -40], [-120, -40, -60, 60], [120, -40, 60, 60], [-60, 60, 60, 60], [0, -205, 0, -120]]) {
    ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, e); ctx.stroke();
  }
  ctx.strokeStyle = "rgba(150,160,180,.35)"; ctx.lineWidth = 2;              /* the cracks stay */
  for (let i = 0; i < 5; i++) {
    const x0 = [-140, 120, -40, 80, -100][i], y0 = [-120, -100, 40, 130, 80][i];
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + 22, y0 + 18); ctx.lineTo(x0 + 14, y0 + 40); ctx.lineTo(x0 + 34, y0 + 58); ctx.stroke();
  }
  ctx.fillStyle = "#08080c"; ctx.fillRect(-58, 110, 116, 46);                 /* mouth grille, off */
  ctx.fillStyle = "rgba(255,255,255,.04)";
  for (let i = 0; i < 7; i++) ctx.fillRect(-52 + i * 16, 116, 10, 34);
  ctx.fillStyle = "#07070a"; ctx.beginPath(); ctx.arc(0, -60, 92, 0, TAU); ctx.fill();   /* the lens, dark */
  ctx.strokeStyle = "#3f4452"; ctx.lineWidth = 4; ctx.stroke();
  ctx.strokeStyle = "rgba(120,130,150,.22)";
  for (const [r, n, wd] of [[72, 24, 5], [56, 12, 4], [40, 6, 3]]) {
    ctx.lineWidth = wd;
    for (let i = 0; i < n; i++) { const a = i / n * TAU; ctx.beginPath(); ctx.arc(0, -60, r, a, a + TAU / n * 0.6); ctx.stroke(); }
  }
  const on = t % 2.6 < 0.3;                                                 /* standby light */
  if (on) { ctx.save(); ctx.globalCompositeOperation = "lighter"; glowDot(ctx, 0, -60, 30, BLUE, 0.6); ctx.restore(); }
  ctx.fillStyle = "rgba(" + BLUE + "," + (on ? 0.95 : 0.25) + ")"; ctx.beginPath(); ctx.arc(0, -60, 6, 0, TAU); ctx.fill();
  ctx.strokeStyle = "rgba(" + BLUE + ",.35)"; ctx.lineWidth = 3;             /* water running out of the eye */
  ctx.beginPath(); ctx.moveTo(8, 30); ctx.quadraticCurveTo(16, 90, 10, 186); ctx.stroke();
  const fa = (t * 0.6) % 1;
  ctx.fillStyle = "rgba(" + BLUE + "," + (0.8 * (1 - fa)).toFixed(3) + ")";
  ctx.beginPath(); ctx.arc(10, 192 + fa * fa * 420, 5, 0, TAU); ctx.fill();
  ctx.restore();
  for (const sxn of [-1, 1]) {                                              /* hands, let go */
    const bx = sxn < 0 ? w * 0.06 : w * 0.94, by = h + 20 + S * 0.45;
    ctx.save(); ctx.translate(bx, by); ctx.scale(sxn * S / 400, S / 400);
    ctx.fillStyle = "#16181f"; ctx.strokeStyle = "#3f4452"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-70, 0); ctx.lineTo(-60, -120); ctx.lineTo(60, -130); ctx.lineTo(80, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    for (let f = 0; f < 3; f++) {
      ctx.save(); ctx.translate(-40 + f * 45, -125);
      for (let seg = 0; seg < 3; seg++) {
        ctx.rotate(seg ? 0.06 : -0.2 + f * 0.12);
        ctx.fillStyle = "#1c1e26"; ctx.beginPath(); ctx.roundRect(-11, -58, 22, 58, 8); ctx.fill(); ctx.stroke();
        ctx.translate(0, -56);
      }
      ctx.restore();
    }
    ctx.restore();
  }
  ctx.fillStyle = "rgba(" + BLUE + ",.6)"; ctx.font = "11px ui-monospace, Consolas, monospace";
  HUD_AFTER.forEach((s, i) => ctx.fillText(s, 18, h - 70 + i * 15));
  ctx.textAlign = "right";
  ctx.fillText("INTEGRITY 0%", w - 18, h - 70);
  ctx.fillText("STANDBY" + (Math.floor(t * 2) % 2 ? "_" : ""), w - 18, h - 55);
  ctx.textAlign = "left";
}

/* Scenes as themefx.js wants them (data-holiday "m-<key>"). */
export const MONSTER_THEMES = {
  "m-kraken":    { scene: krakenScene,    draw: fated(drawKraken, krakenAfter), goal: krakenGoal },
  "m-leviathan": { scene: leviathanScene, draw: fated(drawLeviathan, leviathanAfter), goal: leviathanGoal },
  "m-pirate":    { scene: pirateScene,    draw: fated(drawPirate, pirateAfter), goal: pirateGoal },
  "m-ai":        { scene: aiScene,        draw: fated(drawAI, aiAfter), goal: aiGoal }
};

/* Dev only: ?boss=<key>&hp=<0..100> on localhost. */
export function devBoss() {
  if (typeof location === "undefined" || !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return null;
  const q = new URLSearchParams(location.search), key = q.get("boss");
  if (!MONSTERS[key]) return null;
  const hp = q.has("hp") ? clamp(Number(q.get("hp")) / 100, 0, 1) : 0.62;
  return { key, hp };
}
