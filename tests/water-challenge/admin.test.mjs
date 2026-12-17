/* Admin view rules (rev 1.65.0): bank shards, stat / mood / luck / reset records, undo, and the
   direct edits (pours on past days re-count the streak, day goals, away days, pets). Fake people only. */

import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { web, loadWeb } from "./lib/bridge.mjs";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/js/");
const imp = f => import(pathToFileURL(path.join(JS, f)));
const shop = await imp("shop.js"), race = await imp("race.js"), train = await imp("train.js"), luck = await imp("luck.js");
const util = await imp("util.js"), admin = await imp("admin.js"), adjust = await imp("adjust.js"), model = await imp("model.js");
const { C } = web;

async function ada() {
  const { S } = await loadWeb([]);
  S.me = "admin";
  const today = util.todayKey(), days = [3, 4, 5, 6].map(n => util.shiftKey(today, -n));
  const p = { name: "Ada", color: "#60a5fa", created: "2026-10-01", away: [], pets: { 3: 10, 7: 20 }, graves: { 9: 40 }, spends: [], dayGoals: {},
              entries: days.map((d, i) => ({ eid: "e" + i, ts: d + "T10:00:00", date: d, oz: 64, by: "test" })) };
  S.participants = [p]; web.model.dataChanged();
  return p;
}
const find = () => model.S.participants.find(p => p.name === "Ada");

test("bank records carry shards, and an undo takes a gift back (never below zero)", async () => {
  const p = await ada(), n0 = shop.shards(p).slice();
  assert.ok(await shop.bankAdjust(p, 2, 3, "test", [0, 0, 4, 0, 0]));
  assert.equal(shop.shards(p)[2], n0[2] + 4);
  assert.match(shop.bankBlock(p, 0, 0, [0, 0, -(n0[2] + 5), 0, 0]), /only/);
  const gift = p.spends.at(-1);
  assert.ok(adjust.undoable(gift));
  assert.equal(shop.undoBlock(p, gift.id), "");
  assert.ok(await shop.adminUndo(p, gift.id));
  assert.deepEqual(shop.shards(p), n0, "the gift's shards are gone");
  assert.equal(shop.bankOf(p).tokens, 0);
  assert.equal(shop.undoBlock(p, gift.id), "Already undone.");
  assert.ok(await shop.bankAdjust(p, 0, 0, "", [1, 0, 0, 0, 0]));
  const one = p.spends.at(-1);
  assert.ok(await shop.bankAdjust(p, 0, 0, "", [-(shop.shards(p)[0]), 0, 0, 0, 0]));
  assert.match(shop.undoBlock(p, one.id), /only/, "undoing a gift already taken back would go below zero");
});

test("stat points, mood, luck and a training reset; undo brings training back", async () => {
  const p = await ada(), base = race.statsOf(p, 3).st.slice();
  const t = util.shiftKey(util.todayKey(), -2) + "T09:00:00";
  p.spends.push({ id: "tr1", at: t, kind: C.TRAIN.kind, cost: 0, pet: 3, stat: 1, e: 0, ok: true, gain: [0, 4, 0, 0, 0] });
  web.model.dataChanged();
  const trained = race.statsOf(p, 3).st.slice();
  assert.ok(trained[1] > base[1]);
  assert.match(shop.adjBlock(p, "stat", { pet: 3, d: [0, 0, 0, 0, 0] }), /amount/);
  assert.ok(await shop.adminAdjust(p, "stat", { pet: 3, d: [0, 0, 5, 0, -2] }, "fix"));
  const up = race.statsOf(p, 3).st;
  assert.equal(up[2], trained[2] + 5); assert.equal(up[4], trained[4] - 2);
  assert.ok(await shop.adminAdjust(p, "mood", { pet: 3, m: 2 }));
  assert.equal(train.moodOf(p, 3), 2);
  assert.ok(await shop.adminAdjust(p, "luck", { pts: 40 }));
  assert.equal(luck.luckOf(p).pts, 40);
  assert.match(shop.adjBlock(p, "luck", { pts: 500 }), /0 to/);
  assert.ok(await shop.adminAdjust(p, "reset", { pet: 3 }));
  assert.deepEqual(race.statsOf(p, 3).st, base, "training and older admin points stop counting");
  const reset = p.spends.at(-1);
  assert.ok(await shop.adminUndo(p, reset.id));
  assert.deepEqual(race.statsOf(p, 3).st, up, "undo brings it all back");
  assert.match(shop.adjBlock(p, "stat", { pet: 9, d: [1, 0, 0, 0, 0] }), /racing pets/, "a buried pet is not picked");
});

test("pours on a past day re-count the streak; pours, goals and away days can be edited", async () => {
  await ada();
  const today = util.todayKey(), gap = util.shiftKey(today, -2), before = shop.shellRuns(find());
  assert.equal(before[gap], undefined);
  assert.equal(await admin.addPour("Ada", gap, "09:30", 20), "");
  assert.equal(model.totalOn(find(), gap), 20);
  const runs = shop.shellRuns(find());
  assert.ok(runs[gap] > 1, "the day joins the streak");
  assert.equal(await admin.addPour("Ada", util.shiftKey(today, 1), "09:00", 10), "Not a future day.");
  const e = find().entries.find(x => x.date === gap);
  assert.equal(await admin.editPour("Ada", e.eid, 30), "");
  assert.equal(model.totalOn(find(), gap), 30);
  assert.equal(await admin.deletePour("Ada", e.eid), "");
  assert.equal(model.totalOn(find(), gap), 0);
  const past = util.shiftKey(today, -4);
  assert.equal(await admin.setDayGoal("Ada", past, 55), "");
  assert.equal(model.personalGoal(find(), past), 55);
  assert.match(await admin.setDayGoal("Ada", today, 55), /past day/);
  assert.equal(await admin.addAway("Ada", util.shiftKey(today, -10), util.shiftKey(today, -8)), "");
  assert.equal(find().away.length, 1);
  assert.equal(await admin.removeAway("Ada", util.shiftKey(today, -10)), "");
  assert.equal(find().away.length, 0, "removed for good, the disk copy does not bring it back");
  const logs = adjust.adjOf(find(), "log");
  assert.ok(logs.length >= 6 && logs.every(s => s.what && s.by === "admin"), "every direct edit is logged");
});

test("pets: give, wear, bury, bring back and take away", async () => {
  await ada();
  assert.equal(await admin.givePet("Ada", 5, 120), "");
  assert.equal(find().pets["5"], 120);
  assert.equal(await admin.wearPet("Ada", 5), "");
  assert.equal(Number(find().equippedPet), 5);
  assert.equal(await admin.buryPet("Ada", 5), "");
  assert.ok(!("5" in find().pets) && find().graves["5"] === 120);
  assert.notEqual(Number(find().equippedPet), 5, "a buried pet leaves the glass");
  assert.equal(await admin.revivePet("Ada", 5), "");
  assert.equal(find().pets["5"], 120);
  assert.equal(await admin.takePet("Ada", 9), "", "a buried pet can be taken away");
  assert.ok(!("9" in find().graves));
  assert.equal(await admin.givePet("Ada", 3, 0), "Already alive.");
  assert.equal(await admin.setColor("Ada", "#123456"), "");
  assert.equal(find().color, "#123456");
});
