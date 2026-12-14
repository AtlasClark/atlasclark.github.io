/* Training (rev 1.57.0): energy from today's water, sessions and their gains, failures,
   facility levels, the crew and bonds, mood, treats, tricks, and the spend check.
   Fake people only. */

import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { web, loadWeb } from "./lib/bridge.mjs";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/js/");
const shop = await import(pathToFileURL(path.join(JS, "shop.js")));
const race = await import(pathToFileURL(path.join(JS, "race.js")));
const train = await import(pathToFileURL(path.join(JS, "train.js")));
const util = await import(pathToFileURL(path.join(JS, "util.js")));
const store = await import(pathToFileURL(path.join(JS, "store.js")));
const { C, model } = web;
/* These tests check the accounting (energy, spends, resets): every rarity at the full share here.
   growth.test.mjs covers GROWTH.tier (rev 1.62.0). Each test file runs in its own process. */
C.GROWTH.tier = C.GROWTH.tier.map(() => 1);
const T = C.TRAIN;

/* A player with today's water at `oz` of a 64 oz goal and some shells from past pours. */
async function player(oz, pets = { 3: 10, 7: 20, 8: 30, 9: 40 }) {
  const { S } = await loadWeb([]);
  const today = util.todayKey(), days = [1, 2, 3, 4, 5, 6].map(n => util.shiftKey(today, -n));
  const p = { name: "Train Test", color: "#60a5fa", created: "2026-10-01", away: [], pets, graves: {}, spends: [],
              entries: days.map((d, i) => ({ eid: "e" + i, ts: d + "T10:00:00", date: d, oz: 64, by: "test" })), dayGoals: {} };
  if (oz) p.entries.push({ eid: "t", ts: today + "T09:00:00", date: today, oz, by: "test" });
  S.participants = [p]; model.dataChanged();
  return p;
}
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

test("energy is today's water as a share of the goal, less what training used", async () => {
  const goal = (await player(0)) && null; void goal;
  const p = await player(32), g = model.personalGoal(p, util.todayKey());
  const e = train.energyOf(p);
  assert.equal(e.earned, Math.floor(T.energyMax * Math.min(1, 32 / g) / T.energyStep + 1e-9) * T.energyStep);
  assert.equal(e.earned % T.energyStep, 0, "energy comes in steps");
  assert.equal(e.used, 0);
  const full = await player(200);
  assert.equal(train.energyOf(full).earned, T.energyMax, "past the goal gives no more");
  const dry = await player(0);
  assert.equal(train.energyOf(dry).earned, 0);
  assert.match(train.trainBlock(dry, 3, 1), /Drink some water/);
});

test("any mix of sessions can spend all the energy (rev 1.63.0)", () => {
  const step = T.energyStep, least = Math.min(...T.cost);
  assert.ok(T.cost.every(c => c % step === 0), "every cost is a whole number of steps");
  assert.equal(least, step, "one facility costs a single step, so any leftover can be spent");
  assert.equal(T.energyMax % step, 0);
  /* walk every order of picks from full energy: nothing is ever stranded */
  const ends = new Set(), walk = left => { const can = T.cost.filter(c => c <= left); if (!can.length) { ends.add(left); return; } for (const c of new Set(can)) walk(left - c); };
  walk(T.energyMax);
  assert.deepEqual([...ends], [0]);
});

test("a session spends energy and keeps its points in the spend; stats are base plus training", async () => {
  const p = await player(200), base = [...race.baseStats(3)];
  const pv = train.preview(p, 3, 1);
  assert.equal(pv.fail, 0, "full energy: no failure");
  assert.ok(pv.gain[1] > 0 && pv.gain[T.link[1]] > 0, "the stat and its link");
  const out = await shop.trainPlay(p, 3, 1, seq(0.9, 0.9, 0.5, 0.5));
  assert.ok(out && out.ok);
  const sp = p.spends.at(-1);
  assert.deepEqual([sp.kind, sp.cost, sp.pet, sp.stat, sp.e, sp.ok], [T.kind, 0, 3, 1, T.cost[1], true]);
  assert.ok(sp.gain[1] >= Math.floor(pv.main) && sp.gain[1] <= Math.ceil(pv.main));
  assert.deepEqual(race.statsOf(p, 3).st, base.map((v, i) => v + sp.gain[i]));
  assert.equal(train.energyOf(p).used, T.cost[1]);
  assert.equal(race.statsOf(p, 3).sessions, 1);
  assert.equal(shop.spentTotal(p), 0, "no tokens spent");
  assert.equal(shop.shellsSpent(p), 0, "no shells");
});

test("low energy can fail: no gain, the stat drops, mood drops; the float tank fails less", async () => {
  const p = await player(200);
  while (train.energyOf(p).left >= T.safe) assert.ok(await shop.trainPlay(p, 7, 0, seq(0.99)));
  const e = train.energyOf(p).left;
  assert.ok(train.failChance(e, 0) > 0);
  assert.equal(train.failChance(e, 4), train.failChance(e, 0) * T.focusFail);
  const was = race.statsOf(p, 7).st[2], mood = train.moodOf(p, 7);
  const out = await shop.trainPlay(p, 7, 2, seq(0));                 /* the dice say fail */
  assert.equal(out.ok, false);
  assert.ok(race.statsOf(p, 7).st[2] <= was && race.statsOf(p, 7).st[2] >= was - T.failLose);
  assert.equal(train.moodOf(p, 7), Math.max(-2, mood - 1));
  while (train.energyOf(p).left >= T.cost[4]) assert.ok(await shop.trainPlay(p, 7, 4, seq(0.99)));
  assert.match(train.trainBlock(p, 7, 1), /Out of energy|Needs/);
  assert.equal(await shop.trainPlay(p, 7, 1), null);
});

test("the spend check refuses training past today's energy (two pages at once)", async () => {
  const p = await player(200);
  const day = util.todayKey(), now = util.localStamp(new Date());
  for (let i = 0; i < 7; i++) p.spends.push({ id: "x" + i, at: now, kind: T.kind, cost: 0, pet: 3, stat: 1, e: 20, ok: true, gain: [0, 1, 0, 0, 0] });
  model.dataChanged();
  assert.ok(train.energyOf(p, day).left < 0);
  await assert.rejects(store.saveParticipant(p, null).then(ok => { if (!ok) throw new Error("refused"); }));
});

test("facilities level up with use; the whole crew helps every session and bonds grow by day (rev 1.64.2)", async () => {
  const p = await player(200);
  assert.deepEqual(train.facilities(p).map(f => f.level), [1, 1, 1, 1, 1]);
  const day = n => util.shiftKey(util.todayKey(), -n) + "T10:00:00";
  for (let i = 0; i < T.facEvery; i++) p.spends.push({ id: "f" + i, at: day(1 + (i % 4)), kind: T.kind, cost: 0, pet: 3, stat: 0, e: 0, ok: true, gain: [0, 0, 0, 0, 0], with: [7] });
  model.dataChanged();
  assert.equal(train.facilities(p)[0].level, 2);
  assert.equal(train.bondOf(p, 7), 4 * T.bondDay, "one step per day together, not per session");
  const crew = train.crewOf(p, 3);
  assert.ok(!crew.includes(3), "the trainee sits out");
  assert.ok(crew.length <= T.crewMax);
  await shop.setCrew(p, [9, 8]);
  assert.deepEqual(train.crewOf(p, 3), [9, 8], "the picked crew");
  assert.ok(train.crewPicked(p));
  /* every facility gets the whole crew, the same on every session */
  for (let f = 0; f < 5; f++) {
    const pv = train.preview(p, 3, f), want = train.crewLift(p, 9, f) + train.crewLift(p, 8, f);
    assert.deepEqual(pv.crew, [9, 8]);
    assert.ok(Math.abs(pv.lift - want) < 1e-9);
    assert.ok(pv.lift >= 2 * T.crewBase);
  }
  /* a crew pet trained in a stat helps more there; a friend helps crewFriend times as much */
  const lo = train.crewLift(p, 9, 1);
  for (let i = 0; i < 6; i++) p.spends.push({ id: "g" + i, at: day(20 + i), kind: T.kind, cost: 0, pet: 9, stat: 1, e: 0, ok: true, gain: [0, 9, 0, 0, 0] });
  model.dataChanged();
  const hi = train.crewLift(p, 9, 1);
  assert.ok(hi > lo, "trained in Speed: more help at the Lap Lane");
  assert.ok(hi <= T.crewBase + T.crewStat + 1e-9);
  for (let i = 0; i < 8; i++) p.spends.push({ id: "b" + i, at: day(40 + i), kind: T.kind, cost: 0, pet: 3, stat: 2, e: 0, ok: true, gain: [0, 0, 0, 0, 0], with: [9] });
  model.dataChanged();
  assert.ok(train.bondOf(p, 9) >= T.friendAt, "a friend after enough days");
  assert.ok(Math.abs(train.crewLift(p, 9, 1) - hi * T.crewFriend) < 1e-9);
});

test("a fail takes back one session's gain, never more than the stored loss (rev 1.64.2, older fails too)", () => {
  const fail = (stat, x) => race.sessionGain({ stat, pet: 5, ok: false, gain: [0, 0, 0, 0, 0].map((_, i) => i === stat ? -T.failLose : 0) }, x)[stat];
  const one = (stat, x) => race.growBy(x, T.main[0] * (stat === 4 ? T.focusMain : 1)) - x;
  assert.equal(fail(1, Array(5).fill(45)), -T.failLose, "low stats: one session is more than the stored 2");
  for (const v of [66, 80, 92]) {
    const x = Array(5).fill(v);
    assert.ok(Math.abs(fail(1, x) + one(1, v)) < 1e-9, "at " + v);
    assert.ok(Math.abs(fail(4, x) + one(4, v)) < 1e-9, "Float Tank at " + v);
    assert.ok(-fail(1, x) < 1, "small at high stats");
  }
  assert.equal(train.failChance(T.safe, 0), 0);
  assert.ok(Math.abs(train.failChance(T.safe - 20, 0) - 20 * T.failStep / 100) < 1e-9);
});

test("mood: wins, treats and great sessions lift it, fails drop it, and it settles back", async () => {
  const p = await player(200), d = util.todayKey(), ago = n => util.shiftKey(d, -n) + "T10:00:00";
  p.spends.push({ id: "m1", at: ago(10), kind: T.treatKind, cost: 0, pet: 3, shells: 4 });
  p.spends.push({ id: "m2", at: ago(10), kind: T.kind, cost: 0, pet: 3, stat: 1, e: 0, ok: true, hit: true, gain: [0, 0, 0, 0, 0] });
  model.dataChanged();
  assert.equal(train.moodOf(p, 3, util.shiftKey(d, -10)), 2, "Great that day");
  assert.equal(train.moodOf(p, 3, util.shiftKey(d, -8)), 1, "one step back after two quiet days");
  assert.equal(train.moodOf(p, 3), 0, "Normal again");
  assert.equal(shop.treatBlock(p, 3), "");
  assert.ok(await shop.treatPlay(p, 3));
  assert.equal(train.moodOf(p, 3), 1);
  assert.equal(shop.treatBlock(p, 3), "One treat a day.");
  assert.equal(shop.shellsSpent(p), T.treatCost + 4, "treats cost shells, kept in the spend");
  assert.equal(train.preview(p, 3, 1).mult, T.mood[3], "a good mood trains better");
});

test("tricks: two slots, the second from rank B, paid in shells; they go into the race", async () => {
  const p = await player(200, { 3: 10, 21: 10 });
  for (let i = 0; i < 20; i++) p.entries.push({ eid: "x" + i, ts: util.shiftKey(util.todayKey(), -10 - i) + "T10:00:00", date: util.shiftKey(util.todayKey(), -10 - i), oz: 64, by: "test" });
  model.dataChanged();
  const shells = shop.shellBalance(p);
  assert.ok(shells >= 30, "shells to spend: " + shells);
  assert.equal(shop.learnBlock(p, 3, "quick", 1), "The second slot opens at rank B.");
  assert.equal(shop.learnBlock(p, 3, "nope", 0), "Pick a trick.");
  assert.ok(await shop.learnTrick(p, 3, "quick", 0));
  assert.deepEqual(race.statsOf(p, 3).tricks, ["quick", ""]);
  assert.equal(shop.shellBalance(p), shells - 30);
  assert.equal(shop.learnBlock(p, 3, "quick", 0), "Already knows it.");
  const s = shop.raceSetup(p, 3, undefined, "", "sprint");
  assert.deepEqual(s.field[s.mine].tricks, ["quick"], "my lane races with it");
  if (race.rating(race.baseStats(21)) >= C.TRICK_SLOT2) assert.equal(shop.learnBlock(p, 21, "wind", 1), "");
});

test("old pages see training as nothing: cost 0, prices kept in shells", () => {
  for (const k of [T.kind, T.treatKind, T.crewKind, C.TRICK_KIND]) assert.ok(!C.SHELL_KINDS.includes(k), k + " is not a cost-in-shells kind");
});

test("drowning (from drownSince) puts a pet's stats back to its species; tricks and record stay (rev 1.57.3)", async () => {
  const p = await player(200, { 3: 10, 7: 20 });
  const base = [...race.baseStats(3)], day = n => util.shiftKey(T.drownSince, n), at = n => day(n) + "T10:00:00";
  p.spends.push({ id: "g1", at: at(2), kind: T.kind, cost: 0, pet: 3, stat: 1, e: 0, ok: true, gain: [0, 6, 0, 0, 0] });
  p.spends.push({ id: "k1", at: at(2), kind: C.TRICK_KIND, cost: 0, pet: 3, trick: "quick", slot: 0, shells: 30 });
  p.spends.push({ id: "r1", at: at(2), kind: C.RACE_KIND, cost: 0, pet: 3, cur: "shell", bet: 2, won: 7, place: 1, type: "purse" });
  p.spends.push({ id: "g0", at: at(4), kind: T.kind, cost: 0, pet: 3, stat: 1, e: 0, ok: true, gain: [0, 2, 0, 0, 0] });   /* same day, also gone */
  p.graveLog = { [day(4)]: 3 };
  model.dataChanged();
  const s = race.statsOf(p, 3);
  assert.deepEqual(s.st, base, "back to the species' values");
  assert.equal(s.reset, day(4));
  assert.deepEqual(s.tricks, ["quick", ""], "tricks stay");
  assert.equal(s.wins, 1, "the record stays");
  assert.equal(s.sessions, 2, "sessions still counted");
  p.spends.push({ id: "g2", at: at(5), kind: T.kind, cost: 0, pet: 3, stat: 1, e: 0, ok: true, gain: [0, 4, 0, 0, 0] });
  model.dataChanged();
  assert.equal(race.statsOf(p, 3).st[1], base[1] + 4, "training after it counts");
  p.graveLog = { [day(4)]: C.PET_NO_PET };                               /* undone that day: no reset */
  model.dataChanged();
  assert.equal(race.statsOf(p, 3).st[1], base[1] + 12);
  p.graveLog = { [day(4)]: 7 };                                          /* another pet drowned: no reset for this one */
  model.dataChanged();
  assert.equal(race.statsOf(p, 3).st[1], base[1] + 12);
});

test("a drowning before drownSince never resets", async () => {
  const p = await player(200, { 3: 10 });
  const base = [...race.baseStats(3)], before = util.shiftKey(T.drownSince, -5);
  p.spends.push({ id: "g1", at: util.shiftKey(T.drownSince, -10) + "T10:00:00", kind: T.kind, cost: 0, pet: 3, stat: 1, e: 0, ok: true, gain: [0, 5, 0, 0, 0] });
  p.graveLog = { [before]: 3 };
  model.dataChanged();
  assert.equal(race.statsOf(p, 3).st[1], base[1] + 5);
  assert.equal(race.resetDay(p, 3), "");
});

test("pet pickers list the best rated first (rev 1.64.2)", async () => {
  const p = await player(200);
  const kinds = Object.keys(p.pets).map(Number), sorted = race.byRank(p, kinds);
  assert.deepEqual(sorted.slice().sort((a, b) => a - b), kinds.slice().sort((a, b) => a - b), "same pets");
  const r = sorted.map(k => race.rating(race.statsOf(p, k).st));
  assert.ok(r.every((v, i) => i === 0 || r[i - 1] >= v), "rating never rises down the list");
  p.spends.push({ id: "up", at: util.shiftKey(util.todayKey(), -1) + "T10:00:00", kind: T.kind, cost: 0, pet: sorted.at(-1), stat: 0, e: 0, ok: true, gain: [40, 40, 40, 40, 40] });
  model.dataChanged();
  assert.equal(race.byRank(p, kinds)[0], sorted.at(-1), "training moves a pet to the front");
});
