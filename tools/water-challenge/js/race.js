/* Pet races (rev 1.46.0): the rules, with no page and no saving in them.
   Every pet species has five racing stats baked in (baseStats: a fixed draw per kind,
   more points for rarer pets). A person's pet grows by training (rev 1.57.0): each
   "train" spend keeps the points it gave, so stats are summed from the spends and merge
   across PCs like everything else (statsOf). Races before TRAIN.since keep the points
   they gave then; races now pay purses only.
   A race is a small simulation (runRace): the same field and seed always run the same
   race, on any screen. Odds are that simulation run many times (raceOdds). */

import * as C from "./config.js";
import { spendsBy } from "./util.js";
import { dragonArrival, dragonStart } from "./dragon.js";
import { adjOf, statAdjs } from "./adjust.js";

const R = C.RACE, N_STATS = C.RACE_STATS.length;
export const START = 0, SPEED = 1, STAMINA = 2, BURST = 3, FOCUS = 4;

/* ---- seeded random numbers ---------------------------------------------------- */
export function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function rng(seed) {
  let a = (typeof seed === "string" ? hash(seed) : seed) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const sum = a => a.reduce((x, y) => x + y, 0);

/* ---- stats -------------------------------------------------------------------- */
/* 0-4 = the rarity of a pen pet, 5 = a full-pen reward, 6 = the dragon. */
export function raceTier(k) {
  if (k === C.MYSTERY_KIND) return 6;
  if (C.PEN_REWARDS.some(r => r && r.kind === k)) return 5;
  for (let pen = 1; pen < C.PEN_STARTS.length; pen++) {
    const i = k - C.PEN_STARTS[pen];
    if (i >= 0 && i < C.PET_COUNT) return Math.max(0, C.PET_BINS.findIndex(b => b.kinds.includes(i)));
  }
  return 0;
}

/* A species' own stats: the same on every PC and for every person. The points to share
   out come from its rarity; how they are shared is a fixed draw for that kind. */
const baseCache = new Map();
export function baseStats(k) {
  let st = baseCache.get(k);
  if (st) return st;
  const r = rng("racestat|" + k), total = R.base[raceTier(k)] * N_STATS;
  const raw = Array.from({ length: N_STATS }, () => 0.55 + r() * 0.9), f = total / sum(raw);
  st = raw.map(v => clamp(Math.round(v * f), 18, 85));
  let off = total - sum(st);                                   /* rounding: the points left over go one at a time */
  for (let i = 0; off !== 0 && i < 40; i++) {
    const j = i % N_STATS, d = Math.sign(off);
    if (st[j] + d >= 18 && st[j] + d <= 85) { st[j] += d; off -= d; }
  }
  baseCache.set(k, Object.freeze(st));
  return st;
}

/* How far a stat may move from the species' own value. */
const lowOf = b => b - R.drop, highOf = () => R.statMax;          /* rev 1.62.0: every species can reach 99 (was species + 40) */

/* Slower near the top (rev 1.62.0, user 2026-12-09: S rank in about 3 weeks of daily training).
   A session's points are its dice (stored raw in the spend); each point is worth GROWTH.rates
   for the band the stat is in as it climbs, so 5 points from 69 = 2 full + 3 at the A rate.
   Worked out again from the records every time, so past sessions are counted this way too. */
export function growBy(v, raw) {
  const G = C.GROWTH.bands;
  let x = v, left = raw;
  for (let guard = 0; left > 1e-9 && guard < 12; guard++) {
    let rate = 1, next = Infinity;
    for (const [at, r] of G) { if (x >= at - 1e-9) rate = r; else { next = at; break; } }
    const room = next - x;
    if (left * rate <= room + 1e-9) { x += left * rate; left = 0; }
    else { left -= room / rate; x = next; }
  }
  return x;
}
/* What a training spend did to each stat, from where the stats stood (x, exact): gains climb
   with growBy. A fail takes what one level-1 session there would add now, at most the stored
   loss (rev 1.64.2, older fails too). A Float Tank session (facility 4) trains Focus only
   (rev 1.62.0: its side gain to Speed is no longer counted, older sessions too). */
export function sessionGain(s, x) {
  const f = Number(s.stat), g = Array.isArray(s.gain) ? s.gain : [], m = trainMult(Number(s.pet)), T = C.TRAIN;
  return x.map((v, i) => {
    const raw = Number(g[i]) || 0;
    if (raw < 0) return -Math.min(-raw, growBy(v, T.main[0] * (i === C.GROWTH.focusOnly ? T.focusMain : 1) * m) - v);
    if (raw === 0) return 0;
    if (f === C.GROWTH.focusOnly && i !== f) return 0;
    return growBy(v, raw * m) - v;
  });
}
/* Training points by rarity (rev 1.62.0, user: every pet can reach SS, lower rarity pets take longer):
   GROWTH.tier by raceTier (Common .. ???, pen rewards, dragon). */
export const trainMult = k => { const t = C.GROWTH.tier; return t ? t[raceTier(k)] ?? 1 : 1; };

/* The roster, for 1v1 wins kept in another player's file before training came in (shop.js
   sets it; race.js stays free of page state). */
let people = () => [];
export const setPeople = fn => { people = fn; };

/* Full-pen rewards (the Homunculus, the Automaton) stay out of the races. */
export const canRace = k => !C.PEN_REWARDS.some(r => r && r.kind === k);
const dayOf = s => String(s.at).slice(0, 10);
/* The tricks p's pet k knows: [slot 0, slot 1], "" for an empty slot. The newest learn per slot wins. */
export function tricksOf(p, k, since = "") {
  const out = ["", ""];
  /* learned (trick spends) and forgotten (a Legend run's `forgot` slot, rev 1.60.0), in time order */
  const ev = spendsBy(p, C.TRICK_KIND).filter(s => Number(s.pet) === k)
    .concat(spendsBy(p, C.RACE_KIND).filter(s => Number(s.pet) === k && (s.forgot === 0 || s.forgot === 1)))
    .sort((a, b) => String(a.at) < String(b.at) ? -1 : String(a.at) > String(b.at) ? 1 : 0);
  for (const s of ev) {
    if (since && dayOf(s) < since) continue;
    if (s.kind === C.RACE_KIND) { out[s.forgot] = ""; continue; }
    const slot = Number(s.slot) === 1 ? 1 : 0;
    if (C.TRICKS.some(t => t.key === s.trick)) out[slot] = s.trick;
  }
  return out;
}
/* The day p's pet k last drowned, from TRAIN.drownSince on (rev 1.57.3), or "". A drowning puts
   its stats back to the species' values: nothing it gained up to the end of that day counts.
   graveLog keeps one entry a day; a drowning undone that day (back under the cap) is -1. */
export function resetDay(p, k) {
  let day = "";
  const log = p.graveLog && typeof p.graveLog === "object" ? p.graveLog : {};
  for (const key of Object.keys(log)) if (Number(log[key]) === k && key >= C.TRAIN.drownSince && key > day) day = key;
  return day;
}
/* p's pet k as a racer: stats now, races and wins (purse races and old races alike), and its
   tricks. skip: spend ids left out (a race still running on this page).
   Points come from training; old races (before TRAIN.since) and old 1v1 wins keep theirs.
   A drowning (resetDay) clears every point gained up to that day; races, wins and tricks stay.
   The dragon: each visit starts from its own level (dragonStart), and its race records count from
   the arrival day; its training and tricks stay with it from visit to visit (rev 1.57.3). */
/* upto (rev 1.59.0): a local stamp; records after it are left out (the stats as they stood then). */
/* Kept per player and pet until the data changes (rev 1.62.1): the page sets the data version
   (setDataVer); a call with skip ids or upto always works it out fresh. The result is frozen. */
let dataVer = null;
export function setDataVer(fn) { dataVer = typeof fn === "function" ? fn : null; }
const statsMemo = new WeakMap();
export function statsOf(p, k, skip, upto) {
  if (!dataVer || upto || (skip && skip.size)) return workStats(p, k, skip, upto);
  const sp = p.spends || [];
  let log = 0;                                                       /* drownings and dragon days, which can change in place */
  if (p.graveLog && typeof p.graveLog === "object") for (const d in p.graveLog) log = (log * 31 + (Number(p.graveLog[d]) | 0) + 3) | 0;
  if (p.rollLog && typeof p.rollLog === "object") for (const d in p.rollLog) log = (log * 31 + (p.rollLog[d] && p.rollLog[d].k === C.MYSTERY_KIND ? 5 : 1)) | 0;
  const key = dataVer() + "|" + sp.length + "|" + people().length + "|" + log;
  let m = statsMemo.get(p);
  if (!m || m.sp !== sp || m.key !== key) { m = { sp, key, by: new Map() }; statsMemo.set(p, m); }
  let v = m.by.get(k);
  if (!v) { v = freeze(workStats(p, k)); m.by.set(k, v); }
  return v;
}
const freeze = o => { for (const v of Object.values(o)) if (v && typeof v === "object" && !Object.isFrozen(v)) Object.freeze(v); return Object.freeze(o); };
function workStats(p, k, skip, upto) {
  const base = baseStats(k), d = base.map(() => 0), cut = C.TRAIN.since, reset = resetDay(p, k);
  let races = 0, wins = 0, sessions = 0, since = "";
  if (k === C.MYSTERY_KIND) {
    since = dragonArrival(p);
    if (since) dragonStart(p.name, since).d.forEach((v, i) => { d[i] += v; });
  }
  const left = s => !!(skip && skip.has(s.id)) || (!!upto && String(s.at) > upto);
  const skipped = s => left(s) || (since && dayOf(s) < since);
  let cut2 = "";                                                           /* an admin's training reset (rev 1.65.0) */
  for (const s of adjOf(p, "reset")) if (Number(s.pet) === k && !left(s) && String(s.at) > cut2) cut2 = String(s.at);
  const counts = s => (!reset || dayOf(s) > reset) && (!cut2 || String(s.at) > cut2);   /* points after the last drowning or reset */
  const grows = [];
  for (const s of spendsBy(p, C.RACE_KIND)) {
    if (Number(s.pet) !== k || skipped(s)) continue;
    races++;
    if (Number(s.place) === 1) wins++;
    if (Array.isArray(s.d) && dayOf(s) < cut && counts(s)) for (let i = 0; i < N_STATS; i++) d[i] += Number(s.d[i]) || 0;
  }
  for (const s of spendsBy(p, C.TRAIN.kind)) {
    if (Number(s.pet) !== k || left(s)) continue;                         /* training carries over, the dragon's too */
    sessions++;
    if (Array.isArray(s.gain) && counts(s)) grows.push({ at: String(s.at), s });
  }
  for (const s of statAdjs(p, k)) if (!left(s) && counts(s)) grows.push({ at: String(s.at), s, adj: true });   /* admin stat points, as given */
  grows.sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
  /* 1v1 wins before training (rev 1.56.0): +1 to the stat the race drew (g). */
  for (const q of people()) for (const s of spendsBy(q, C.DUEL.kind)) {
    if (s.role !== "take" || !(Number(s.g) >= 0) || dayOf(s) >= cut || skipped(s) || !counts(s)) continue;
    const won = q.name === p.name ? Number(s.pet) === k && !!s.win : s.from === p.name && Number(s.vs) === k && !s.win;
    if (won) d[Number(s.g)] = (d[Number(s.g)] || 0) + 1;
  }
  const x = base.map((b, i) => clamp(b + d[i], lowOf(b), highOf(b))), eff = {};
  for (const e of grows) {
    const g = e.adj ? x.map((_, i) => Math.trunc(Number(e.s.d[i])) || 0) : sessionGain(e.s, x);
    eff[e.s.id] = g;
    for (let i = 0; i < N_STATS; i++) x[i] = clamp(x[i] + g[i], lowOf(base[i]), highOf(base[i]));
  }
  const st = x.map(v => Math.round(v + 1e-9));
  return { kind: k, base, st, x, cap: base.map(highOf), races, wins, sessions, tricks: tricksOf(p, k), since, reset, eff };
}
export const rating = st => Math.round(sum(st) / N_STATS);
/* kinds best first (rev 1.64.2, user: pet pickers by rank): rating, then the exact stats, then kind. skip as for statsOf. */
export function byRank(p, kinds, skip) {
  const r = new Map(kinds.map(k => { const s = statsOf(p, k, skip); return [k, [rating(s.st), sum(s.x)]]; }));
  return kinds.slice().sort((a, b) => r.get(b)[0] - r.get(a)[0] || r.get(b)[1] - r.get(a)[1] || a - b);
}
/* The rank letter for a rating, and its index in C.RANKS. */
export const rankIndex = v => { let i = 0; while (i + 1 < C.RANKS.length && v >= C.RANKS[i + 1][1]) i++; return i; };
export const rankOf = st => C.RANKS[rankIndex(Array.isArray(st) ? rating(st) : st)][0];
/* How well the stats suit a distance: a weighted rating, as a rank letter. Weights from how
   much each stat moved the win chance at that distance (measured, rev 1.57.0). */
export const DIST_WEIGHTS = { sprint: [0.4, 0.3, 0, 0.22, 0.08], mile: [0.22, 0.31, 0.19, 0.18, 0.1], long: [0.11, 0.25, 0.41, 0.14, 0.09] };
export const fitScore = (st, dist) => (DIST_WEIGHTS[dist] || DIST_WEIGHTS.mile).reduce((a, w, i) => a + w * st[i], 0);
export const aptitude = (st, dist) => C.RANKS[rankIndex(Math.round(fitScore(st, dist)))][0];
export const highCap = (k, i) => highOf(baseStats(k)[i]);
export function racesOn(p, k, day) {
  let n = 0;
  for (const s of spendsBy(p, C.RACE_KIND)) if (Number(s.pet) === k && String(s.at).slice(0, 10) === day) n++;
  return n;
}

/* ---- the field ------------------------------------------------------------------ */
/* Five other pets for me = { kind, hue, st } to race, drawn from seed (so a reload shows
   the same field). Each keeps its species' shape of stats, scaled to a total near mine.
   With no me (a house race) it is six strangers round a total drawn from R.house. */
export function makeField(me, seed) {
  const r = rng(seed), mine = me ? sum(me.st) : R.house[0] + r() * (R.house[1] - R.house[0]), pool = [];
  /* the others never come from the third pen (rev 1.48.0; a person's own third-pen pet may still race) and are never pen rewards */
  for (let k = 0; k < C.PET_MAX; k++) if ((!me || k !== me.kind) && canRace(k) && !(k >= C.PEN3_FIRST && k < C.PEN3_FIRST + C.PET_COUNT)) pool.push(k);
  const out = [];
  for (let i = 0; i < R.lanes - (me ? 1 : 0); i++) {
    const k = pool.splice(Math.floor(r() * pool.length), 1)[0], base = baseStats(k);
    const f = (mine + (r() * 2 - 1) * R.spread) / sum(base);
    out.push({ kind: k, hue: k === C.JOKE_KIND ? 28 : Math.floor(r() * 360),
               st: base.map(b => clamp(Math.round(b * f + (r() - 0.5) * 8), 10, R.statMax)) });
  }
  if (me) out.splice(Math.floor(r() * R.lanes), 0, { kind: me.kind, hue: me.hue, st: me.st.slice(), me: true });
  return out;
}

/* A purse race (rev 1.57.0): five rivals for my pet = { kind, hue, st, tricks } in class
   cls (C.RACE_CLASSES), so the field does not follow my pet's own stats.
   others (rev 1.58.1): other players' pets [{ owner, kind, hue, st, tricks, mood, aura }],
   sorted the same on every screen. Up to R.ghosts of those rated cls.lo..cls.hi take a lane
   (one per owner, no kind twice); they race as they are and carry `owner`.
   The rest are strangers, each with a rating drawn from cls.lo..cls.hi and its species' shape
   of stats; strangers know a trick with the class's chance. With no player pet in range the
   draws are the same as before. */
export const inBand = (cls, st) => rating(st) >= cls.lo && rating(st) <= cls.hi;
export function makeClassField(cls, me, seed, others = []) {
  const r = rng(seed), pool = [], out = [];
  const fit = others.filter(o => o.kind !== me.kind && canRace(o.kind) && inBand(cls, o.st));
  for (let i = 0; i < R.ghosts && fit.length; i++) {
    const g = fit.splice(Math.floor(r() * fit.length), 1)[0];
    out.push({ kind: g.kind, hue: g.hue, st: g.st.slice(), tricks: (g.tricks || []).filter(Boolean), mood: g.mood || 0, owner: g.owner, aura: !!g.aura,
               own: g.own ? g.own.slice() : undefined });
    for (let j = fit.length - 1; j >= 0; j--) if (fit[j].owner === g.owner || fit[j].kind === g.kind) fit.splice(j, 1);
  }
  const taken = new Set(out.map(g => g.kind));
  for (let k = 0; k < C.PET_MAX; k++) if (k !== me.kind && !taken.has(k) && canRace(k) && !(k >= C.PEN3_FIRST && k < C.PEN3_FIRST + C.PET_COUNT)) pool.push(k);
  for (let i = out.length; i < R.lanes - 1; i++) {
    const k = pool.splice(Math.floor(r() * pool.length), 1)[0], base = baseStats(k);
    const want = (cls.lo + r() * (cls.hi - cls.lo)) * N_STATS, f = want / sum(base);
    const st = base.map(b => clamp(Math.round(b * f + (r() - 0.5) * 6), 10, R.statMax));
    let off = Math.round(want) - sum(st);                                    /* keep the drawn rating after the clamps */
    for (let j = 0; off !== 0 && j < 60; j++) {
      const q = j % N_STATS, dd = Math.sign(off);
      if (st[q] + dd >= 10 && st[q] + dd <= R.statMax) { st[q] += dd; off -= dd; }
    }
    const tricks = [];
    if (cls.both) {                                                     /* Legend (rev 1.60.0): two tricks each */
      const a = Math.floor(r() * C.TRICKS.length), b = (a + 1 + Math.floor(r() * (C.TRICKS.length - 1))) % C.TRICKS.length;
      tricks.push(C.TRICKS[a].key, C.TRICKS[b].key);
    } else if (r() < cls.tricks) tricks.push(C.TRICKS[Math.floor(r() * C.TRICKS.length)].key);
    if (!cls.both && cls.tricks > 0.7 && r() < cls.tricks - 0.55) { const t = C.TRICKS[Math.floor(r() * C.TRICKS.length)].key; if (!tricks.includes(t)) tricks.push(t); }
    out.push({ kind: k, hue: k === C.JOKE_KIND ? 28 : Math.floor(r() * 360), st, tricks });
  }
  if (taken.size) for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }   /* player pets in any lane */
  out.splice(Math.floor(r() * R.lanes), 0, { kind: me.kind, hue: me.hue, st: me.st.slice(), tricks: (me.tricks || []).filter(Boolean), mood: me.mood || 0, me: true });
  return out;
}

/* ---- the race ------------------------------------------------------------------- */
const DT = 0.05, FRAME = 2;                    /* seconds per step; steps per recorded frame */
export const FRAME_SECS = DT * FRAME;
/* Runs field ([{ st, tricks? }]) from seed over len (the house race's 100 by default).
   Returns { place: [1-based, by lane], time: [s], order: [lanes, first home first], info:
   [{ early, mid, bursts, stumbles, react, form, mood, draft, lead, wind, kick, saved, time }],
   secs, track: len } and, with rec, frames: [{ x:
   [0..len], f: [0 swim | 1 burst | 2 stumble] }] every FRAME_SECS.
   Stamina's reach is in track units (50 + 0.4 x Stamina): a sprint barely fades, a long
   race fades hard (rev 1.57.0). At 100 with no tricks it runs as before. */
export function runRace(field, seed, rec, len = R.track) {
  const r = rng(seed), n = field.length, D = len;
  const q = field.map(f => {
    const st = f.st, tr = f.tricks || [], has = t => tr.includes(t);
    const fadeAt = Math.min(D, 50 + 0.4 * st[STAMINA]), fadeTo = 0.72 + 0.0026 * st[STAMINA];
    const depth = (1 - fadeTo) * (D > 100 ? Math.sqrt((D - fadeAt) / Math.max(1, 100 - fadeAt)) : 1);
    const form = (r() - 0.5) * R.form;                                       /* how it feels today */
    return { vtop: (5.6 + R.speedK * st[SPEED]) * (1 + form) * (1 + R.moodSpeed * (Number(f.mood) || 0)), form,   /* mood (rev 1.57.0; 0.6% a step from rev 1.62.0) */
             delay: (R.react[0] + r() * R.react[1]) * (1.4 - st[START] / 100) * (has("quick") ? 0.7 : 1), acc: (1.2 + 0.05 * st[START]) * (has("quick") ? 1.1 : 1),
             fadeAt, depth: Math.min(0.6, depth),
             pb: 0.04 + 0.004 * st[BURST], kick: 1.15 + 0.002 * st[BURST],
             ps: Math.max(0.01, 0.14 - 0.0013 * st[FOCUS]) * (has("calm") ? 0.4 : 1), trip: 0.9 - 0.004 * st[FOCUS],
             wf: 0.8 + r() * 1.4, ph: r() * 6.28, tr: tr.length ? tr : null, wind: has("wind"), kickAt: has("kick") ? D * 0.85 : -1,
             x: 0, v: 0, burst: 0, cool: 1.5, stum: 0, done: -1, bursts: 0, stumbles: 0, t20: -1, t70: -1,
             dr: 0, ld: 0, windOn: false, kicked: false, saved: 0, mood: Number(f.mood) || 0 };            /* what happened, for the race report (rev 1.58.0) */
  });
  const tricky = q.some(a => a.tr), frames = rec ? [] : null;
  let t = 0, left = n;
  for (let step = 0; left > 0 && step < 4800; step++) {
    if (frames && step % FRAME === 0) frames.push({ x: q.map(a => Math.min(D, a.x)), f: q.map(a => a.done >= 0 ? 0 : a.stum > 0 ? 2 : a.burst > 0 ? 1 : 0) });
    t += DT;
    const front = tricky ? Math.max(...q.map(a => a.done >= 0 ? -1 : a.x)) : 0;
    for (const a of q) {
      if (a.done >= 0 || t < a.delay) continue;
      let target = a.vtop;
      if (a.wind && a.x >= D * 0.67) { a.depth *= 0.8; a.wind = false; a.windOn = true; }
      if (a.x > a.fadeAt) target *= 1 - a.depth * (a.x - a.fadeAt) / Math.max(1, D - a.fadeAt);
      if (a.tr) {
        const lead = a.x >= front - 0.01, part = a.x / D;
        if (a.tr.includes("draft") && !lead && part > 0.33 && part < 0.8) { target *= 1.04; a.dr += DT; }
        if (a.tr.includes("lead") && lead && part < 0.6) { target *= 1.05; a.ld += DT; }
      }
      const late = a.tr && a.tr.includes("calm") && a.x > D * 0.67;
      if (a.kickAt >= 0 && a.x >= a.kickAt && a.stum <= 0) { a.kickAt = -1; if (a.burst <= 0) { a.burst = 1.2; a.cool = 2; a.bursts++; a.kicked = true; } }
      if (a.stum > 0) { target *= 0.55; a.stum -= DT; }
      else if (a.burst > 0) { target *= a.kick; a.burst -= DT; }
      else {
        a.cool -= DT;
        if (a.cool <= 0 && r() < a.pb * DT) { a.burst = 1.2; a.cool = 2; a.bursts++; }
        else if (a.x > 4 && r() < a.ps * DT) { if (late) a.saved++; else { a.stum = a.trip; a.stumbles++; } }
      }
      target *= 1 + 0.025 * Math.sin(t * a.wf + a.ph);
      a.v += clamp(target - a.v, -a.acc * 2 * DT, a.acc * DT);
      a.x += a.v * DT;
      if (a.t20 < 0 && a.x >= D * 0.2) a.t20 = t;
      if (a.t70 < 0 && a.x >= D * 0.7) a.t70 = t;
      if (a.x >= D) { a.done = t - (a.x - D) / Math.max(0.01, a.v); left--; }
    }
  }
  for (const a of q) if (a.done < 0) a.done = 999;                     /* never happens at these speeds; keeps the order whole */
  if (frames) frames.push({ x: q.map(() => D), f: q.map(() => 0) });
  const rank = key => {
    const o = q.map((a, i) => i).sort((i, j) => (q[i][key] - q[j][key]) || (i - j)), out = [];
    o.forEach((lane, at) => { out[lane] = at + 1; });
    return out;
  };
  const place = rank("done"), early = rank("t20"), mid = rank("t70");
  return { place, time: q.map(a => a.done), order: q.map((a, i) => i).sort((i, j) => place[i] - place[j]),
           info: q.map((a, i) => ({ early: early[i], mid: mid[i], bursts: a.bursts, stumbles: a.stumbles, react: a.delay, form: a.form, mood: a.mood,
                                    draft: a.dr, lead: a.ld, wind: a.windOn, kick: a.kicked, saved: a.saved, time: a.done })),
           secs: Math.max(...q.map(a => a.done)), track: D, frames };
}

/* Each lane's chance to win and to finish in the first three: the race run `runs` times. */
export function raceOdds(field, seed, runs = R.oddsRuns, len = R.track) {
  const n = field.length, win = Array(n).fill(0), top3 = Array(n).fill(0), base = typeof seed === "string" ? hash(seed) : seed >>> 0;
  for (let i = 0; i < runs; i++) {
    const res = runRace(field, (base + Math.imul(i + 1, 2654435761)) >>> 0, false, len);
    for (let lane = 0; lane < n; lane++) { if (res.place[lane] === 1) win[lane]++; if (res.place[lane] <= 3) top3[lane]++; }
  }
  return { win: win.map(c => Math.max(c, 1) / runs), top3: top3.map(c => Math.max(c, 1) / runs) };
}

/* The race report for one lane (rev 1.58.0): what happened in the race seed ran, and how much
   each trick, the dragon's aura and the pet's mood moved its chances (the same field run
   `runs` times with and without each one, on the same seeds). plain: its stats without the
   aura and the crew (lane.crew = the crew's boost, rev 1.62.0). Returns { res, info, now: { win, top3 },
   parts: [{ what: "trick" | "aura" | "crew" | "mood",
   key?, without: { win, top3 } }], rivals: { st: [average per stat], react } }. */
export function raceReport(field, lane, len, seed, plain, runs = 240) {
  const res = runRace(field, seed, false, len), me = field[lane], tag = "report|" + seed;
  const odds = f => { const o = raceOdds(f, tag, runs, len); return { win: o.win[lane], top3: o.top3[lane] }; };
  const swap = patch => field.map((f, i) => i === lane ? Object.assign({}, f, patch) : f);
  const tricks = (me.tricks || []).filter(Boolean), parts = [];
  for (const t of tricks) parts.push({ what: "trick", key: t, without: odds(swap({ tricks: tricks.filter(x => x !== t) })) });
  const add = (st, n) => st.map(v => Math.min(R.statMax, v + n)), crew = Number(me.crew) || 0;
  if (me.aura && plain) parts.push({ what: "aura", without: odds(swap({ st: add(plain, crew) })) });
  if (crew && plain) parts.push({ what: "crew", crew, without: odds(swap({ st: me.aura ? add(plain, C.DRAGON.aura) : plain })) });
  if (Number(me.mood)) parts.push({ what: "mood", mood: Number(me.mood), without: odds(swap({ mood: 0 })) });
  const others = field.map((f, i) => i).filter(i => i !== lane), avg = fn => others.reduce((a, i) => a + fn(i), 0) / others.length;
  return { res, info: res.info[lane], now: odds(field), parts,
           rivals: { st: C.RACE_STATS.map((_, j) => avg(i => field[i].st[j])), react: avg(i => res.info[i].react) } };
}

/* What a stake pays if it comes in, 0 when that bet is not offered (it would pay no more
   than the stake, tokens on a top-three finish, or a long shot the cap pays under R.fair of
   fair, rev 1.58.0). Shells rounded down, tokens to the nearest. */
export function racePay(cur, type, chance, bet) {
  if (!(chance > 0) || !(bet > 0)) return 0;
  if (cur === "token") {
    if (type !== "win") return 0;
    const m = Math.min(R.tokenMax, Math.floor(R.tokenEdge / chance));          /* rounded down again (rev 1.61.0; 1.58.0-1.60.0 to the nearest) */
    return m >= 2 && m * chance >= R.fair ? m * bet : 0;
  }
  const pay = Math.floor(bet * Math.min(R.maxMult, R.edge / chance) + 1e-9);
  return pay > bet && pay * chance >= R.fair * bet ? pay : 0;
}
export const betHit = (type, place) => type === "top3" ? place <= 3 : place === 1;
