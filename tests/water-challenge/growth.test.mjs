/* Rev 1.62.0: training slows near the top (counted again from every stored session), every
   species can reach 99, the Float Tank trains Focus alone, and the crew helps in races. Fake people only. */

import { test, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { web, loadWeb, setNow, realNow } from "./lib/bridge.mjs";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/js/");
const race = await import(pathToFileURL(path.join(JS, "race.js")));
const train = await import(pathToFileURL(path.join(JS, "train.js")));
const { C, model } = web;
after(realNow);

const K = 21;
const sess = (id, at, stat, gain) => ({ id, kind: C.TRAIN.kind, at, cost: 0, pet: K, stat, e: C.TRAIN.cost[stat], n: 0, ok: true, hit: false, gain, with: [], mood: 0 });
const legend = (id, at) => ({ id, kind: C.RACE_KIND, at, cost: 0, pet: K, cur: "shell", bet: 12, on: K, type: "purse", won: 0, place: 4, cls: "legend", dist: "mile" });
async function ada(spends) {
  setNow(Date.parse("2026-12-14T16:00:00"));
  const { S } = await loadWeb([]);
  const p = { name: "Ada", color: "#60a5fa", created: "2026-11-01", away: [], pets: { [K]: 1 }, graves: {}, entries: [], spends };
  S.participants = [p]; model.dataChanged();
  return p;
}

test("growBy: full below the first band, then each point is worth less", () => {
  const [[a, ra], [b, rb]] = C.GROWTH.bands;
  assert.equal(race.growBy(40, 5), 45);
  assert.ok(Math.abs(race.growBy(a - 2, 4) - (a + 2 * ra)) < 1e-9, "2 full points, then 2 at the first band's rate");
  assert.ok(Math.abs(race.growBy(b, 10) - (b + 10 * rb)) < 1e-9);
  let v = 50;
  for (let i = 0; i < 400; i++) v = race.growBy(v, 1);
  assert.ok(v > 86 && v < 99, "keeps climbing, slowly: " + v.toFixed(1));
});

test("statsOf re-scores stored sessions in order; a Float Tank session counts its Focus only", async () => {
  const base = race.baseStats(K);
  const big = Array(40).fill(0).map((_, i) => sess("s" + i, "2026-12-05T10:" + String(i).padStart(2, "0") + ":00", 1, [0, 5, 0, 0, 0]));
  const p = await ada(big.concat([sess("f1", "2026-12-06T10:00:00", 4, [0, 3, 0, 0, 4])]));
  const me = race.statsOf(p, K);
  const want = Array(40).fill(5).reduce((v, g) => race.growBy(v, g * race.trainMult(K)), base[1]);
  assert.equal(me.st[1], Math.min(me.cap[1], Math.round(want)), "Speed climbs by the bands, not 200 points");
  assert.ok(me.st[1] < base[1] + 40 && me.st[1] > base[1] + 10);
  assert.deepEqual(me.eff.f1.map(v => Math.round(v * 100) / 100).slice(0, 4), [0, 0, 0, 0], "no side gain to Speed from the Float Tank");
  assert.ok(me.eff.f1[4] > 0);
});

test("every species can reach 99 in every stat; Legend runs take nothing (rev 1.62.0)", async () => {
  const many = Array(400).fill(0).map((_, i) => sess("m" + i, "2026-12-0" + (1 + (i % 9)) + "T" + String(10 + Math.floor(i / 60)).padStart(2, "0") + ":" + String(i % 60).padStart(2, "0") + ":00", i % 4, [0, 0, 0, 0, 0].map((_, j) => j === i % 4 ? 9 : 0)));
  const p = await ada(many);
  const me = race.statsOf(p, K);
  assert.deepEqual(me.cap, [99, 99, 99, 99, 99]);
  assert.ok(me.st.slice(0, 4).every(v => v > 90), "far past the old species + 40: " + me.st);
  const before = race.statsOf(p, K).x.slice();
  for (let i = 0; i < 6; i++) p.spends.push(legend("L" + i, "2026-12-14T12:0" + i + ":00"));
  model.dataChanged();
  assert.deepEqual(race.statsOf(p, K).x, before, "no wear");
});

test("the Float Tank costs a single step, trains Focus alone; the preview shows the real gain", async () => {
  assert.equal(C.TRAIN.cost[4], C.TRAIN.energyStep);
  assert.equal(C.TRAIN.link[4], -1);
  const p = await ada([]);
  p.entries.push({ eid: "e1", ts: "2026-12-14T09:00:00", date: "2026-12-14", oz: 300, by: "test" }); model.dataChanged();
  const pv = train.preview(p, K, 4);
  assert.equal(pv.gain.filter((g, i) => i !== 4 && g).length, 0);
  const st = race.statsOf(p, K), lap = train.preview(p, K, 1);
  assert.ok(Math.abs(lap.gain[1] - (race.growBy(st.x[1], race.trainMult(K) * Math.min(lap.main, st.cap[1] - st.st[1])) - st.x[1])) < 1e-9);
  const out = train.rollSession(p, K, 1, () => 0.5);
  assert.ok(out.eff[1] > 0 && out.eff[1] <= out.gain[1], "eff = what the dice do to the stat now");
});

test("the crew in races: (rating - from) / per each, friends x TRAIN.friend; the lane carries it and the race report shows it", async () => {
  const shop = await import(pathToFileURL(path.join(JS, "shop.js")));
  const p = await ada([]);
  p.pets[3] = 1; p.pets[8] = 1;
  for (let i = 0; i < 40; i++) p.spends.push(Object.assign(sess("c" + i, "2026-12-0" + (1 + (i % 9)) + "T09:" + String(i).padStart(2, "0") + ":00", i % 4, [9, 9, 9, 9, 9].map((v, j) => j === i % 4 ? v : 0)), { pet: 8 }));
  model.dataChanged();
  assert.ok(train.crewHelp(p, 8) > 0, "a trained crew pet helps");
  const help = c => Math.max(0, race.rating(race.statsOf(p, c).st) - C.CREW_RACE.from) / C.CREW_RACE.per;
  const want = Math.round((help(3) + help(8)) * 10) / 10;
  assert.equal(train.crewBoost(p, K), want);
  const ranked = train.crewRanked(p, K).map(x => x.k);
  assert.deepEqual(ranked.slice().sort((a, b) => a - b), [3, 8]);
  assert.ok(train.crewHelp(p, ranked[0]) >= train.crewHelp(p, ranked[1]), "best first");
  {
    const s = shop.raceSetup(p, K, "2026-12-14", "lake", "mile"), lane = s.field[s.mine];
    assert.equal(lane.crew, want);
    assert.deepEqual(lane.st, race.statsOf(p, K).st.map(v => Math.min(99, Math.round((v + want) * 10) / 10)));
    const rep = race.raceReport(s.field, s.mine, 100, 7, race.statsOf(p, K).st, 40);
    assert.ok(rep.parts.some(x => x.what === "crew" && x.crew === want));
  }
});

test("rarer pets train faster: a Common pet gets GROWTH.tier[0] of each point, ??? all of it", () => {
  assert.deepEqual([0, 3, 16, 21, 5].map(k => race.trainMult(k)), C.GROWTH.tier.slice(0, 5));
  const s = { stat: 1, pet: 0, gain: [0, 4, 0, 0, 0] };
  assert.ok(Math.abs(race.sessionGain(s, [40, 40, 40, 40, 40])[1] - 4 * C.GROWTH.tier[0]) < 1e-9);
  assert.ok(Math.abs(race.sessionGain(Object.assign({}, s, { pet: 5 }), [40, 40, 40, 40, 40])[1] - 4) < 1e-9);
});
