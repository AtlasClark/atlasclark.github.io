/* Rev 1.61.0: luck. Shells lost on house races, shell Plinko and 1v1 bets fill it, goal days add to it,
   a win of 3x the stake or more empties it. Full luck lifts payouts only. Fake people only. */

import { test, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { web, loadWeb, setNow, realNow } from "./lib/bridge.mjs";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/js/");
const luck = await import(pathToFileURL(path.join(JS, "luck.js")));
const shop = await import(pathToFileURL(path.join(JS, "shop.js")));
const { C, model } = web;
const L = C.LUCK;
after(realNow);

const drop = (id, at, bet, won) => ({ id, kind: C.SPLINKO_KIND, at, cost: 0, bet, won, bin: 0, slot: 0, by: "Ada" });
const house = (id, at, bet, won, cur = "shell") => ({ id, kind: C.RACE_KIND, at, cost: cur === "token" ? bet : 0, pet: -1, house: true, cur, bet, on: 1, type: "win", won, place: 2, by: "Ada" });
const bank = { id: "bk", kind: C.BANK.kind, at: "2026-12-07T08:00:00", cost: 0, tokens: 0, shells: 500, note: "test", by: "Ada" };
const pour = (d, oz) => ({ eid: "e" + d, ts: d + "T10:00:00", date: d, oz, by: "test" });
async function ada(spends, entries = [], goals = {}) {
  setNow(Date.parse("2026-12-11T16:00:00"));
  const { S } = await loadWeb([]);
  const p = { name: "Ada", color: "#60a5fa", created: "2026-11-01", away: [], pets: {}, graves: {}, entries, dayGoals: goals, spends: [bank, ...spends] };
  S.participants = [p]; model.dataChanged();
  return p;
}

test("lost shells fill luck; a 3x win empties it; old records and token races don't count", async () => {
  const p = await ada([
    drop("d0", "2026-12-06T10:00:00", 10, 0),                        /* before LUCK.since */
    house("r0", "2026-12-07T10:00:00", 5, 0, "token"),               /* tokens: not luck */
    drop("d1", "2026-12-07T10:01:00", 10, 4),
    house("r1", "2026-12-07T10:02:00", 10, 0),
  ]);
  assert.equal(luck.luckOf(p).lost, 6 + 10);
  assert.equal(luck.luckOf(p).pts, 16 * L.perShell);
  p.spends.push(drop("d2", "2026-12-08T10:00:00", 5, 15)); model.dataChanged();
  assert.equal(luck.luckOf(p).pts, 0, "x3 resets");
  assert.equal(luck.luckOf(p).from, "2026-12-08");
  p.spends.push(drop("d3", "2026-12-08T10:01:00", 10, 0), drop("d4", "2026-12-08T10:02:00", 5, 10)); model.dataChanged();
  assert.equal(luck.luckOf(p).pts, 5, "a x2 win takes off its profit and resets nothing");
  p.spends.push(drop("d5", "2026-12-08T10:03:00", 10, 20)); model.dataChanged();
  assert.equal(luck.luckOf(p).pts, 0, "never under 0");
  p.spends.push(drop("d6", "2026-12-08T10:04:00", 10, 0)); model.dataChanged();
  assert.equal(luck.luckOf(p).pts, 10, "nothing banked under 0 either");
});

test("at full luck, small wins wear it down", async () => {
  const lots = Array.from({ length: 12 }, (_, i) => drop("d" + i, "2026-12-07T10:" + String(i).padStart(2, "0") + ":00", 10, 0));
  const p = await ada(lots.concat([drop("w1", "2026-12-07T11:00:00", 10, 25)]));
  assert.equal(luck.luckOf(p).pts, L.full - 15, "capped at full, then the x2.5 win takes 15 off");
});

test("goal days since the last big win add luck; today and missed days don't", async () => {
  const days = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  const goals = Object.fromEntries(days.map(d => [d, 20]));
  const p = await ada([], [pour(days[0], 20), pour(days[1], 10), pour(days[2], 24), pour(days[4], 30)], goals);
  assert.equal(luck.luckOf(p).goals, 2, "the 7th and 9th; the 8th missed, the 11th is today");
  assert.equal(luck.luckOf(p).pts, 2 * L.perGoal);
  p.spends.push(drop("d1", "2026-12-08T10:00:00", 5, 30)); model.dataChanged();
  assert.equal(luck.luckOf(p).goals, 1, "only goal days after the big win");
});

test("luck caps at full and lifts payouts by the game's boost; nothing is paid on a loss", async () => {
  const lots = Array.from({ length: 30 }, (_, i) => drop("d" + i, "2026-12-07T10:" + String(i).padStart(2, "0") + ":00", 10, 0));
  const p = await ada(lots);
  assert.equal(luck.luckOf(p).pts, L.full);
  assert.equal(luck.luckPct(p), 100);
  assert.equal(luck.luckPay(p, 100, "race"), Math.round(100 * (1 + L.boost.race)));
  assert.equal(luck.luckPay(p, 100, "splinko"), Math.round(100 * (1 + L.boost.splinko)));
  assert.equal(luck.luckPay(p, 0, "race"), 0);
  assert.equal(luck.luckPay(p, 100, "bj"), 100, "blackjack has no luck");
});

test("a shell drop keeps the luck it was paid with", async () => {
  const lots = Array.from({ length: 30 }, (_, i) => drop("d" + i, "2026-12-07T10:" + String(i).padStart(2, "0") + ":00", 10, 0));
  const p = await ada(lots);
  const right = () => 0.9;                                              /* ten rights: a ??? cup */
  const r = await shop.splinkoPlay(p, 5, right);
  assert.equal(r.shell.won, Math.round(5 * C.SPLINKO_MULT[4] * (1 + L.boost.splinko)));
  const s = p.spends[p.spends.length - 1];
  assert.equal(s.luck, 100);
  assert.equal(luck.luckOf(p).pts, 0, "that win was x3 or more");
});
