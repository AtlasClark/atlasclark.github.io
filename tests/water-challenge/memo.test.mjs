/* Stored balances and race stats (rev 1.62.1) match a full recount on the real data,
   follow a record added in place, and can't be changed by a caller. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
import { readDataFiles, backupDay, dayKeys, setToday, loadWeb, web } from "./lib/bridge.mjs";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/js/");
const shop = await import(pathToFileURL(path.join(JS, "shop.js")));
const race = await import(pathToFileURL(path.join(JS, "race.js")));
const util = await import(pathToFileURL(path.join(JS, "util.js")));

async function fresh() {
  const files = readDataFiles(), day = dayKeys(backupDay(files), "2099-01-01")[1];
  setToday(day);
  return { ...(await loadWeb(files)), day };
}
const plain = o => JSON.parse(JSON.stringify(o));

test("stored race stats equal a fresh count for every pet, and are frozen", async () => {
  const w = await fresh(), none = new Set(["no-such-id"]);          /* a skip set always counts fresh */
  let n = 0;
  for (const p of w.S.participants) for (const k of Object.keys(p.pets || {}).map(Number).filter(race.canRace)) {
    const kept = race.statsOf(p, k);
    assert.equal(race.statsOf(p, k), kept, "the same object while nothing changed");
    assert.deepEqual(plain(kept), plain(race.statsOf(p, k, none)), p.name + " pet " + k);
    n++;
  }
  assert.ok(n > 20, "checked " + n + " pets");
  const p = w.S.participants.find(q => Object.keys(q.pets || {}).map(Number).some(race.canRace));
  const k = Object.keys(p.pets).map(Number).find(race.canRace), st = race.statsOf(p, k);
  assert.throws(() => { st.st[0] = 1; }, "frozen");
});

test("stored stats follow a training record added in place", async () => {
  const w = await fresh(), C = web.C;
  const p = w.S.participants.find(q => Object.keys(q.pets || {}).map(Number).some(race.canRace));
  const k = Object.keys(p.pets).map(Number).find(race.canRace), before = race.statsOf(p, k).sessions;
  p.spends.push({ id: "memo-train", at: w.day + "T09:00:00", kind: C.TRAIN.kind, cost: 0, pet: k, stat: 1, gain: [0, 3, 0, 0, 0] });
  try { assert.equal(race.statsOf(p, k).sessions, before + 1); }
  finally { p.spends.pop(); }
  assert.equal(race.statsOf(p, k).sessions, before, "and back when it goes");
});

test("stored balances equal a fresh count and follow records added in place", async () => {
  const w = await fresh(), C = web.C;
  for (const p of w.S.participants) {
    const t = shop.earnedTotal(p), s = shop.shellsEarned(p);
    web.model.dataChanged();
    assert.equal(shop.earnedTotal(p), t, p.name + " tokens");
    assert.equal(shop.shellsEarned(p), s, p.name + " shells");
  }
  const p = w.S.participants[0], s0 = shop.shellsEarned(p), t0 = shop.earnedTotal(p);
  p.spends.push({ id: "memo-bank", at: w.day + "T09:00:00", kind: C.BANK.kind, cost: 0, by: "admin", shells: 7, tokens: 2, note: "" });
  try {
    assert.equal(shop.shellsEarned(p), s0 + 7);
    assert.equal(shop.earnedTotal(p), t0 + 2);
  } finally { p.spends.pop(); }
  assert.equal(shop.shellsEarned(p), s0);
  assert.equal(util.shiftKey("2026-03-01", -1), "2026-02-28");
  assert.equal(util.shiftKey("2026-03-01", -1), "2026-02-28", "stored");
  assert.equal(util.shiftKey("2026-12-31", 1), "2027-01-01");
});
