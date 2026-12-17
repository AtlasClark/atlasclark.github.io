/* Training (rev 1.57.0): the rules, with no page and no saving in them (shop.js saves).
   Pets grow by training at five facilities, one per race stat. Everything here is worked
   out from the spend records, so it merges across PCs like the rest:
   - energy: today's water as a share of today's goal (C.TRAIN.energyMax at the goal),
     less what today's sessions used;
   - facility levels: every C.TRAIN.facEvery sessions there, by this player, up to facMax;
   - crew: the player's chosen helper pets ("crew" spend, newest wins); all of them help every
     session (rev 1.64.2), more the higher their own stat there; bond grows per day together;
   - mood per pet: replayed from its sessions, treats and wins, settling back to Normal
     one step for every two days with nothing happening. */

import * as C from "./config.js";
import { S, totalOn, personalGoal } from "./model.js";
import { has, todayKey, spendsBy, shiftKey } from "./util.js";
import { statsOf, rating, canRace, baseStats, highCap, growBy, trainMult, sessionGain } from "./race.js";
import { adjOf } from "./adjust.js";

const T = C.TRAIN, N = C.RACE_STATS.length;
const dayOf = s => String(s.at).slice(0, 10);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const trainsOf = p => spendsBy(p, T.kind);
const alive = (p, k) => has(p.pets, k) && !(p.graves && has(p.graves, k));

/* ---- energy ------------------------------------------------------------------ */
/* { earned, used, left, total, goal, share } for p on day. */
export function energyOf(p, day = todayKey()) {
  const total = Number(totalOn(p, day)) || 0, goal = Number(personalGoal(p, day)) || 0;
  const step = T.energyStep || 1, share = goal > 0 ? Math.min(1, total / goal) : 0;
  const earned = Math.floor(T.energyMax * share / step + 1e-9) * step;        /* steps of 10, so it always spends out (rev 1.63.0) */
  let used = 0;
  for (const s of trainsOf(p)) if (dayOf(s) === day) used += Number(s.e) || 0;
  return { earned, used, left: earned - used, total, goal, share };
}
export const sessionsOn = (p, day = todayKey()) => trainsOf(p).filter(s => dayOf(s) === day).length;

/* ---- facilities -------------------------------------------------------------- */
/* [{ level, n, next }] per facility: n sessions there so far, next = sessions to the next level. */
export function facilities(p) {
  const n = Array(N).fill(0);
  for (const s of trainsOf(p)) { const i = Number(s.stat); if (i >= 0 && i < N) n[i]++; }
  return n.map(c => {
    const level = Math.min(T.facMax, 1 + Math.floor(c / T.facEvery));
    return { level, n: c, next: level >= T.facMax ? 0 : level * T.facEvery - c };
  });
}

/* ---- crew and bonds ---------------------------------------------------------- */
export const crewOk = k => k >= 0 && k < C.PET_MAX;
/* The crew p picked (newest "crew" spend), pets still alive; with none picked, the best
   rated of p's pets. Never the trainee. */
const best = new Map();
export function crewOf(p, trainee = -1) {
  const picked = spendsBy(p, T.crewKind).at(-1);
  let kinds = picked && Array.isArray(picked.pets) ? picked.pets.map(Number).filter(k => crewOk(k) && alive(p, k)) : null;
  if (!kinds) {                                                   /* nothing picked: the best rated, worked out once per data change */
    const key = [S.dataVer, p.name, (p.spends || []).length, Object.keys(p.pets || {}).length].join("|");
    kinds = best.get(key);
    if (!kinds) {
      const r = new Map(Object.keys(p.pets || {}).map(Number).filter(k => crewOk(k) && alive(p, k)).map(k => [k, rating(statsOf(p, k).st)]));
      kinds = [...r.keys()].sort((a, b) => r.get(b) - r.get(a) || a - b).slice(0, T.crewMax + 1);
      if (best.size > 40) best.clear();
      best.set(key, kinds);
    }
  }
  return kinds.filter(k => k !== trainee).slice(0, T.crewMax);
}
export const crewPicked = p => !!spendsBy(p, T.crewKind).length;
/* What crew pet c adds to every stat of p's racing pet (rev 1.62.0, C.CREW_RACE): 0 for pen rewards. */
export function crewHelp(p, c) {
  if (!canRace(c) || !alive(p, c)) return 0;
  return Math.max(0, rating(statsOf(p, c).st) - C.CREW_RACE.from) / C.CREW_RACE.per * (bondOf(p, c) >= T.friendAt ? T.friend : 1);
}
/* The crew's race boost for p's pet k: +n to every stat (one decimal). */
export function crewBoost(p, k) {
  let n = 0;
  for (const c of crewOf(p, k)) n += crewHelp(p, c);
  return Math.round(n * 10) / 10;
}
/* p's pets ranked as crew (rev 1.62.0, user: show the best): race help first, then stats at 60+
   (specialists help training more), then rating. [{ k, help, special, rating }] */
export function crewRanked(p, trainee = -1) {
  return Object.keys(p.pets || {}).map(Number).filter(k => crewOk(k) && k !== trainee && alive(p, k)).map(k => {
    const st = canRace(k) ? statsOf(p, k).st : null;
    return { k, help: crewHelp(p, k), special: st ? st.filter(v => v >= T.specialAt).length : 0, rating: st ? rating(st) : 0 };
  }).sort((a, b) => b.help - a.help || b.special - a.special || b.rating - a.rating || a.k - b.k);
}
/* Bond 0..100 with crew pet k: bondDay for each day it helped (rev 1.64.2: the whole crew helps
   every session now, so it counts days, not sessions). */
export function bondOf(p, k) {
  const days = new Set();
  for (const s of trainsOf(p)) if (Array.isArray(s.with) && s.with.map(Number).includes(k)) days.add(dayOf(s));
  return Math.min(100, days.size * T.bondDay);
}
/* What crew pet c adds to a session at facility f (rev 1.64.2): more the higher its own stat
   there; a friend's help x crewFriend. Pen rewards give the base help. */
export function crewLift(p, c, f) {
  const v = canRace(c) && alive(p, c) ? statsOf(p, c).st[f] : 0;
  const share = clamp((v - T.liftFrom) / T.liftSpan, 0, 1);
  return (T.crewBase + T.crewStat * share) * (bondOf(p, c) >= T.friendAt ? T.crewFriend : 1);
}

/* ---- mood -------------------------------------------------------------------- */
const gapDays = (a, b) => Math.round((Date.parse(b + "T12:00:00") - Date.parse(a + "T12:00:00")) / 86400000);
const settle = (m, from, to) => { const steps = Math.floor(gapDays(from, to) / 2); return m > 0 ? Math.max(0, m - steps) : Math.min(0, m + steps); };
/* Pet k's mood (-2 Awful .. 2 Great) on day, from its own records. skip: spend ids left out. */
export function moodOf(p, k, day = todayKey(), skip) {
  const ev = [];
  for (const s of trainsOf(p)) if (Number(s.pet) === k) ev.push([s.at, s.ok === false ? -1 : s.hit ? 1 : 0, s.id]);
  for (const s of spendsBy(p, T.treatKind)) if (Number(s.pet) === k) ev.push([s.at, 1, s.id]);
  for (const s of spendsBy(p, C.RACE_KIND)) if (Number(s.pet) === k && s.cls && Number(s.place) === 1) ev.push([s.at, 1, s.id]);
  for (const s of adjOf(p, "mood")) if (Number(s.pet) === k) ev.push([s.at, { set: Number(s.m) || 0 }, s.id]);   /* an admin sets it (rev 1.65.0) */
  ev.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  let m = 0, last = "";
  for (const [at, d, id] of ev) {
    const dd = String(at).slice(0, 10);
    if (dd > day || (skip && skip.has(id))) continue;
    if (last) m = settle(m, last, dd);
    m = clamp(typeof d === "object" ? d.set : m + d, -2, 2); last = dd;
  }
  return last ? settle(m, last, day) : m;
}
export const moodName = m => C.MOODS[m + 2];
export const treatsOn = (p, k, day = todayKey()) => spendsBy(p, T.treatKind).filter(s => Number(s.pet) === k && dayOf(s) === day).length;

/* ---- a session --------------------------------------------------------------- */
/* Failure chance for a session at facility f with e energy before it (0..1). */
export function failChance(e, f) {
  const c = e >= T.safe ? 0 : (T.safe - e) * T.failStep / 100;
  return clamp(c * (f === 4 ? T.focusFail : 1), 0, 0.95);
}
/* What a session would give, before the dice: { cost, fail, loss, main, side, link, crew, friends,
   lift (the crew's part of main), mult, gain: expected points per stat (capped), blocked }. */
export function preview(p, k, f, day = todayKey()) {
  const me = statsOf(p, k), fac = facilities(p)[f], mood = moodOf(p, k, day), crew = crewOf(p, k);
  const friends = crew.filter(c => bondOf(p, c) >= T.friendAt), lift = crew.reduce((a, c) => a + crewLift(p, c, f), 0);
  let main = T.main[fac.level - 1] * (f === 4 ? T.focusMain : 1) + lift;
  const link = T.link[f];
  let side = link < 0 ? 0 : T.side * (1 + 0.1 * (fac.level - 1)) + crew.length * T.crewSide;
  const mult = T.mood[mood + 2];
  main *= mult; side *= mult;
  /* gain: what the stats would really move by (rev 1.62.0: slower near the top, growBy) */
  const tm = trainMult(k), gain = Array(N).fill(0), up = (i, raw) => growBy(me.x[i], tm * Math.max(0, Math.min(raw, me.cap[i] - me.st[i]))) - me.x[i];
  gain[f] = up(f, main);
  if (link >= 0) gain[link] = up(link, side);
  const e = energyOf(p, day);
  const loss = -sessionGain({ stat: f, pet: k, gain: gain.map((_, i) => i === f ? -failRoom(k, f, me) : 0) }, me.x)[f];
  return { cost: T.cost[f], energy: e.left, fail: failChance(e.left, f), loss, level: fac.level, main, side, link, crew, friends, lift,
           mood, mult, gain, capped: me.st[f] >= me.cap[f] };
}
/* The dice for a session: { ok, hit, gain: whole points per stat } from rnd. Fractions round
   up with their own chance, so the average matches the preview. */
export function rollSession(p, k, f, rnd, day = todayKey()) {
  const pv = preview(p, k, f, day), me = statsOf(p, k), gain = Array(N).fill(0);
  if (rnd() < pv.fail) {
    gain[f] = -failRoom(k, f, me);                                 /* stored as the most it may take; statsOf scales it (rev 1.64.2) */
    return { ok: false, hit: false, gain, eff: sessionGain({ stat: f, pet: k, gain }, me.x), pv };
  }
  const hit = rnd() < T.hit, m = hit ? T.hitMult : 1, whole = v => Math.floor(v) + (rnd() < v - Math.floor(v) ? 1 : 0);
  gain[f] = Math.min(whole(pv.main * m), highCap(k, f) - me.st[f]);
  if (pv.link >= 0) gain[pv.link] += Math.min(whole(pv.side * m), highCap(k, pv.link) - me.st[pv.link] - (pv.link === f ? gain[f] : 0));
  for (let i = 0; i < N; i++) gain[i] = Math.max(0, gain[i]);
  /* gain: the dice, stored raw; eff: what that does to the stats now (rev 1.62.0, statsOf counts it the same way) */
  const eff = sessionGain({ stat: f, pet: k, gain }, me.x);
  return { ok: true, hit, gain, eff, pv };
}
/* The most a fail may take from stat f: failLose, never under the species' floor. */
const failRoom = (k, f, me) => Math.min(T.failLose, Math.max(0, me.st[f] - (baseStats(k)[f] - C.RACE.drop)));
/* "" when p's pet k may train at facility f now, otherwise why not. */
export function trainBlock(p, k, f, day = todayKey()) {
  if (!(f >= 0 && f < N)) return "Pick a facility.";
  if (!alive(p, k)) return "Only a pet you have alive.";
  if (!canRace(k)) return "Pen rewards help out. They do not train.";
  const e = energyOf(p, day);
  if (e.goal <= 0) return "No goal today.";
  if (e.left < T.cost[f]) return e.earned < T.energyMax ? "Needs " + T.cost[f] + " energy. Drink some water." : "Out of energy for today.";
  const me = statsOf(p, k);
  if (me.st[f] >= me.cap[f] && (T.link[f] < 0 || me.st[T.link[f]] >= me.cap[T.link[f]])) return "Maxed out here.";
  return "";
}
/* A trick p's pet k may learn into slot: "" or why not. */
export function trickBlock(p, k, key, slot) {
  if (!alive(p, k)) return "Only a pet you have alive.";
  if (!canRace(k)) return "Pen rewards sit the races out.";
  const t = C.TRICKS.find(x => x.key === key);
  if (!t) return "Pick a trick.";
  if (slot !== 0 && slot !== 1) return "Pick a slot.";
  const me = statsOf(p, k);
  if (slot === 1 && rating(me.st) < C.TRICK_SLOT2) return "The second slot opens at rank B.";
  if (me.tricks.includes(key)) return "Already knows it.";
  return "";
}
