/* Old game records become totals (rev 1.66.0, js/compact.js): nothing a player owns or is
   shown may change, no play counts twice, and a page that loaded before the fold can't undo it.
   Fake people, then the local data copy when there is one. */

import { test, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { web, loadWeb, setToday, realNow, readDataFiles, available, skipReason, clone } from "./lib/bridge.mjs";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/js/");
const load = f => import(pathToFileURL(path.join(JS, f)));
const shop = await load("shop.js"), hp = await load("housepot.js"), race = await load("race.js"), market = await load("market.js"), train = await load("train.js");
const { compact, isSum } = await load("compact.js");
const { C, model, store } = web;
after(realNow);

let n = 0;
const rec = (at, kind, x) => Object.assign({ id: "r" + (++n), at, kind, cost: 0, by: "ada" }, x);
/* Two busy days, an early month, and today. */
function plays() {
  const l = [rec("2026-10-19T10:00:00", "bank", { tokens: 200, shells: 200 })];
  for (const d of ["2026-10-20", "2026-10-21", "2026-12-07", "2026-12-08", "2026-12-20"]) {
    const t = i => d + "T10:" + String(i).padStart(2, "0") + ":00";
    l.push(rec(t(1), "splinko", { bet: 5, won: 2, bin: 0, slot: 4 }), rec(t(2), "splinko", { bet: 5, won: 30, bin: 3, slot: 1 }),
      rec(t(3), "slot", { bet: 2, won: 0, r: [1, 2, 3] }), rec(t(4), "slot", { bet: 2, won: 6, r: [0, 0, 0] }),
      rec(t(5), "race", { pet: -1, house: true, cur: "shell", bet: 5, won: 0, place: 4 }), rec(t(6), "race", { pet: -1, house: true, cur: "shell", bet: 5, won: 11, place: 1 }),
      rec(t(7), "race", { pet: -1, house: true, cur: "token", cost: 1, bet: 1, won: 0, place: 4 }), rec(t(8), "race", { pet: -1, house: true, cur: "token", cost: 1, bet: 1, won: 3, place: 1 }),
      rec(t(9), "race", { pet: 3, cur: "shell", bet: 2, on: 3, type: "purse", won: 7, place: 1, cls: "puddle", dist: "mile" }),
      rec(t(10), "plinko", { cost: 1, pet: 2, bin: 0, slot: 4, fresh: false, revived: false, was: 3 }), rec(t(11), "plinko", { cost: 1, pet: 16, bin: 2, slot: 2, fresh: false, revived: false, was: 3 }),
      rec(t(12), "plinko", { cost: 1, pet: -1, bin: -1, slot: 5, chest: { add: 1, won: 0 } }), rec(t(13), "plinko", { cost: 1, pet: 4, bin: 1, slot: 3, fresh: true, revived: false, was: 3 }),
      rec(t(14), "plinko", { cost: 1, pet: 2, bin: 0, slot: 4, fresh: false, revived: false, was: 3 }), rec(t(15), "plinko", { cost: 1, pet: 2, bin: 0, slot: 4, fresh: false, revived: false, was: 3 }),
      rec(t(16), "fuse", { cost: 3, tier: 0 }), rec(t(17), "gripe", {}), rec(t(18), "gripe", {}), rec(t(19), "duel", { role: "ask", to: "Ben", pet: 3 }),
      rec(t(20), "crew", { pets: [2] }), rec(t(21), "treat", { pet: 3, shells: 4 }));
    if (d === "2026-10-21") {                                           /* a hand over midnight */
      const c = rec(d + "T23:59:50", "bj", { role: "deal", bet: 10 });
      l.push(c, rec("2026-10-22T00:00:20", "bj", { role: "end", hand: c.id, bet: 0, won: 20, res: "win", pc: [9, 10], dc: [3, 4] }));
    }
    const a = rec(t(30), "bj", { role: "deal", bet: 5 }), b = rec(t(31), "bj", { role: "deal", bet: 2 });
    l.push(a, rec(t(30), "bj", { role: "end", hand: a.id, bet: 5, won: 0, res: "lose", pc: [1, 2], dc: [3, 4] }), b);           /* b: left unfinished */
  }
  return l;
}
const player = (name, spends) => ({ name, color: "#60a5fa", created: "2026-10-01", away: [], pets: { 2: 10, 3: 40, 4: 80 }, graves: {}, entries: Array.from({ length: 20 }, (_, i) => {
  const d = web.util.shiftKey("2026-11-02", i); return { eid: "e" + i, ts: d + "T09:00:00", date: d, oz: 60, by: "ada" }; }), spends, rollLog: {}, graveLog: {} });

/* Everything a page works out from the records. */
function picture(S, days) {
  model.dataChanged();
  const pot = hp.housePot(null), out = { pot: [pot.shell, pot.token, pot.by], chest: shop.chestRaw() };
  for (const p of S.participants) {
    const dayOf = d => { const c = shop.casinoOn(p, d); if (d) return c; for (const k of ["bestShell", "bestToken"]) if (c[k]) c[k] = c[k].won; return c; };
    const strip = d => { const o = shop.shopDay(p, d); return Object.assign(o, { fuses: o.fuses.length, races: o.races.filter(s => !s.house).length, picks: o.picks.length, buys: o.buys.length, rerolls: o.rerolls.length, style: o.style.length }); };
    out[p.name] = { tokens: shop.balance(p), shells: shop.shellBalance(p), shards: shop.shards(p), all: dayOf(""), gripes: days.map(d => shop.gripesOn(p, d)),
      days: days.map(d => [dayOf(d), strip(d)]), crew: train.crewOf(p),
      pets: Object.keys(p.pets).map(Number).filter(race.canRace).map(k => { const s = race.statsOf(p, k); return [k, s.x, s.races, s.wins, s.sessions, s.tricks, shop.duelRecord(p.name, k), train.moodOf(p, k)]; }) };
  }
  out.stocks = market.stocks().map(s => [s.key, s.now.price, s.listed]);
  return clone(out);
}
const saved = async (S, p) => assert.ok(await store.saveParticipant(p, null), store.diag.lastError);

test("a save folds old plays into totals; balances, shards, pots and every day's recap stay the same", async () => {
  setToday("2026-12-20");
  const { S } = await loadWeb([]);
  const p = player("Ada", plays()); S.participants = [p];
  const recent = ["2026-12-07", "2026-12-08", "2026-12-20"], before = picture(S, recent), size = JSON.stringify(p.spends).length;
  await saved(S, p);
  assert.deepEqual(picture(S, recent), before);
  assert.ok(JSON.stringify(p.spends).length < size * 0.62, "smaller");
  const ids = p.spends.filter(isSum).map(s => s.id);
  assert.ok(ids.includes("sum:splinko:2026-12-07") && ids.includes("sum:splinko:2026-10") && !ids.some(i => i.includes("2026-12-20") || i.includes("2026-10-20")), ids.join(" "));
  const bj = p.spends.find(s => s.id === "sum:bj:2026-10");
  assert.deepEqual([bj.sum, bj.bet, bj.won, bj.lost, bj.wins, bj.best], [5, 34, 20, 24, 1, 20], "a hand over midnight counts whole");
  assert.equal(p.spends.filter(s => s.kind === "splinko" && !isSum(s)).length, 2, "today's plays stay one by one");
  assert.equal(p.spends.filter(s => s.kind === "plinko" && s.fresh).length, 5, "a new pet keeps its record");
  /* again, and read back from the file: nothing moves */
  const text = JSON.stringify(p.spends);
  await saved(S, p);
  assert.equal(JSON.stringify(p.spends), text);
  S.participants = await store.loadAll();
  assert.equal(JSON.stringify(S.participants[0].spends), text);
});

test("a page that loaded before the fold can't bring the plays back", async () => {
  setToday("2026-12-20");
  const { S } = await loadWeb([]);
  const raw = plays(), p = player("Ada", raw.slice()); S.participants = [p];
  const recent = ["2026-12-07", "2026-12-20"], before = picture(S, recent), stale = clone(p);
  await saved(S, p);
  const folded = JSON.stringify(p.spends);
  S.participants = [stale];
  await saved(S, stale);                                                /* this version, old copy in memory */
  assert.equal(JSON.stringify(stale.spends), folded);
  /* someone else's page (it may not add records to this file): nothing it sends is new to the disk */
  const disk = JSON.parse(folded), ids = new Set(disk.map(s => s.id)), union = [...raw.filter(s => !ids.has(s.id)), ...disk];
  assert.ok(compact(union, { today: "2026-12-20", tierOf: shop.tierOf }).every(s => ids.has(s.id)));
  const mixed = raw.concat(p.spends.filter(isSum));                      /* what a page from before this rev would write */
  assert.equal(JSON.stringify(compact(mixed, { today: "2026-12-20", tierOf: shop.tierOf }).filter(isSum)), JSON.stringify(p.spends.filter(isSum)));
  stale.spends = compact(mixed, { today: "2026-12-20", tierOf: shop.tierOf });
  assert.deepEqual(picture(S, recent), before);
});

test("day totals join their month once it is well past", async () => {
  const { S } = await loadWeb([]);
  setToday("2026-12-12");
  const p = player("Ada", plays().filter(s => s.at < "2026-12-10")); S.participants = [p];
  await saved(S, p);
  const all = q => { const x = picture(S, [])[q.name]; return [x.tokens, x.shells, x.shards, x.all]; }, before = all(p), pot = hp.housePot(null).shell;
  assert.ok(p.spends.some(s => s.id === "sum:slot:2026-12-08"));
  setToday("2027-02-10");
  const old = clone(p);
  await saved(S, p);
  assert.ok(p.spends.some(s => s.id === "sum:slot:2026-12") && !p.spends.some(s => /^sum:.*-\d\d-\d\d$/.test(s.id)));
  assert.deepEqual([all(p), hp.housePot(null).shell], [before, pot]);
  const text = JSON.stringify(p.spends);
  S.participants = [old]; await saved(S, old);
  assert.equal(JSON.stringify(old.spends), text, "stale day totals drop out too");
});

test("old debts don't block a fold", async () => {
  setToday("2026-12-20");
  const { S } = await loadWeb([]);
  const p = player("Ada", [1, 2].map(i => rec("2026-12-07T10:0" + i + ":00", "splinko", { bet: 900, won: 0 }))); S.participants = [p]; model.dataChanged();
  assert.ok(shop.shellBalance(p) < 0);
  await saved(S, p);
  assert.equal(p.spends.length, 1);
});

test("the real records: every number the same after the fold", { skip: skipReason }, async () => {
  const files = readDataFiles();
  const { S } = await loadWeb(files);
  const last = S.participants.flatMap(p => p.spends.map(s => String(s.at).slice(0, 10))).sort().pop();
  setToday(web.util.shiftKey(last, 5));
  const days = Array.from({ length: 14 }, (_, i) => web.util.shiftKey(last, -i));
  const before = picture(S, days), size = S.participants.reduce((a, p) => a + JSON.stringify(p.spends).length, 0);
  for (const p of S.participants) await saved(S, p);
  assert.deepEqual(picture(S, days), before);
  const now = S.participants.reduce((a, p) => a + JSON.stringify(p.spends).length, 0);
  console.log("game records: " + size + " -> " + now + " characters");
  assert.ok(now < size * 0.7);
});
