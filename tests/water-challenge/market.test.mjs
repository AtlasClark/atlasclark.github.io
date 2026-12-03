/* The Wet Street Exchange (rev 1.56.0): the players' pets as stocks. The price from form and
   activity, listing, investing (the fee into the pot), selling to the nearest shell, the
   kickback paid per race, the record check; and the recap's pet power ranking. Fake people
   only. */

import { test, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { web, loadWeb, setNow, realNow } from "./lib/bridge.mjs";

const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/");
const shop = await import(pathToFileURL(path.join(TOOL, "js/shop.js")));
const mk = await import(pathToFileURL(path.join(TOOL, "js/market.js")));
const util = await import(pathToFileURL(path.join(TOOL, "js/util.js")));
const { C, model } = web;
const M = C.MARKET;
after(realNow);

const NOW = Date.parse("2026-12-08T16:00:00Z");
const ago = hours => util.localStamp(new Date(NOW - hours * 3600000));
const race = (id, pet, at, place) => ({ id, kind: C.RACE_KIND, at, pet, cur: "shell", bet: 0, won: 0, place, xp: 10, d: [0, 0, 0, 0, 0] });   /* no stake, so balances show only the exchange */

/* Ada owns an Otter (kind 3) and a Duck (kind 0); Ben and Cy have ten pour days each (40 shells). */
async function team() {
  setNow(NOW);
  const { S } = await loadWeb([]);
  const days = Array.from({ length: 10 }, (_, i) => "2026-11-" + String(2 + i).padStart(2, "0"));
  const pours = n => days.map((d, i) => ({ eid: n + i, ts: d + "T10:00:00", date: d, oz: 20, by: n }));
  const mkP = (name, extra = {}) => Object.assign({ name, color: "#60a5fa", created: "2026-11-01", away: [], pets: {}, graves: {}, spends: [], entries: pours(name) }, extra);
  const ada = mkP("Ada", { pets: { 0: 1, 3: 1 } }), ben = mkP("Ben", { pets: { 2: 1 } }), cy = mkP("Cy");
  S.participants = [ada, ben, cy]; model.dataChanged();
  return { S, ada, ben, cy };
}

test("price: an unraced pet starts at 20; form and a busy week move it", () => {
  setNow(NOW);
  assert.deepEqual(mk.priceAt([]).price, (M.base + M.span * M.prior) * M.idleFloor, "no races: the middle, idle");
  const wins = Array.from({ length: 10 }, (_, i) => ({ at: ago(10 - i), place: 1 }));
  const form = (10 + M.priorWeight * M.prior) / (10 + M.priorWeight);
  assert.equal(mk.priceAt(wins).price, Math.round((M.base + M.span * form) * 100) / 100, "ten wins this week: full activity");
  const lasts = wins.map(r => ({ at: r.at, place: 6 }));
  assert.equal(mk.priceAt(lasts).price, Math.round((M.base + M.span * (M.priorWeight * M.prior) / (10 + M.priorWeight)) * 100) / 100, "ten last places sink it (12.50)");
  const old = wins.map(r => ({ at: util.localStamp(new Date(new Date(r.at).getTime() - 10 * 86400000)), place: 1 }));
  assert.equal(mk.priceAt(old).price, Math.round((M.base + M.span * form) * M.idleFloor * 100) / 100, "the same wins, but none this week");
  const p = mk.priceAt(wins.slice(0, 5));
  assert.deepEqual([p.races, p.week, p.avg], [5, 5, 1]);
});

test("listing: only your own living racers; pen rewards and the drowned can't", async () => {
  const { ada } = await team();
  assert.equal(mk.listBlock(ada, 9), "Only a pet you have alive.");
  ada.pets[C.HOMUNCULUS_KIND] = 1;
  assert.equal(mk.listBlock(ada, C.HOMUNCULUS_KIND), "Pen rewards don't race, so they can't be listed.");
  assert.ok(await shop.listPet(ada, 3));
  assert.equal(mk.listBlock(ada, 3), "Already listed.");
  const st = mk.stockOf(mk.stockKey("Ada", 3));
  assert.deepEqual([st.listed, st.alive, st.sym], [true, true, mk.symOf("Ada", 3)]);
  assert.ok(await shop.listPet(ada, 3, false), "taken off");
  assert.equal(mk.stockOf(mk.stockKey("Ada", 3)).listed, false);
});

test("investing: 5% to the pot, shares at the price; a sale pays to the nearest shell", async () => {
  const { ada, ben } = await team();
  await shop.listPet(ada, 3);
  const key = mk.stockKey("Ada", 3);
  assert.equal(shop.buyBlock(ada, key, 5), "That's your own pet. You earn its kickbacks instead.");
  assert.equal(shop.buyBlock(ben, key, 41), "Not enough shells.");
  const b = await shop.stockBuy(ben, key, 20);
  assert.deepEqual([b.role, b.owner, b.pet, b.amt, b.fee, b.px], ["buy", "Ada", 3, 20, 1, 20]);
  assert.equal(b.units, 0.95, "19 shells at 20");
  assert.equal(shop.shellBalance(ben), 20);
  assert.equal(mk.kickback(ada, 3).pot, 1);
  /* Ada's Otter wins three this week: the price climbs */
  ada.spends.push(race("r1", 3, ago(3), 1), race("r2", 3, ago(2), 1), race("r3", 3, ago(1), 1)); model.dataChanged();
  const px = mk.stockOf(key).now.price;
  assert.ok(px > 20, "wins lift it: " + px);
  const w = mk.worth(mk.holdings(ben)[key]);
  assert.equal(w.cash, Math.round(0.95 * px), "rounded to the nearest shell");
  const s = await shop.stockSell(ben, key);
  assert.deepEqual([s.role, s.got], ["sell", w.cash]);
  assert.equal(mk.holdings(ben)[key], undefined);
  assert.equal(shop.shellBalance(ben), 20 + w.cash);
});

test("kickback: the pot fills from investments and each race pays the owner a quarter (at least 1)", async () => {
  const { ada, ben, cy } = await team();
  await shop.listPet(ada, 3);
  const key = mk.stockKey("Ada", 3), before = shop.shellBalance(ada);
  ada.spends.push(race("r0", 3, ago(5), 2)); model.dataChanged();           /* a race before anyone invested pays nothing */
  await shop.stockBuy(ben, key, 40);                                          /* fee 2 */
  await shop.stockBuy(cy, key, 40);                                           /* fee 2: pot 4 */
  let kb = mk.kickback(ada, 3);
  assert.deepEqual([kb.pot, kb.paid, kb.investors, kb.invested], [4, 0, 2, 80]);
  const later = h => util.localStamp(new Date(Date.now() + h * 1000));
  ada.spends.push(race("r1", 3, later(1), 3), race("r2", 3, later(2), 4)); model.dataChanged();
  kb = mk.kickback(ada, 3);
  assert.deepEqual([kb.pot, kb.paid], [2, 2], "4 -> pays 1 -> 3 -> pays 1 -> 2");
  assert.equal(shop.shellBalance(ada), before + 2, "kickbacks count as shells earned");
  assert.equal(mk.kickbacksOf(ada), 2);
});

test("trades: drowned pets can't be bought but can be sold; the record check", async () => {
  const { S, ada, ben } = await team();
  await shop.listPet(ada, 3);
  const key = mk.stockKey("Ada", 3);
  await shop.stockBuy(ben, key, 10);
  ada.graves[3] = 1; model.dataChanged();
  assert.equal(shop.buyBlock(ben, key, 5), "Drowned. No buying until it's back.");
  assert.equal(shop.sellBlock(ben, key, 0), "", "holders can still sell");
  const p = { name: "Ben", spends: [{ id: "x", kind: "stock", role: "buy", owner: "Ben", pet: 2, amt: 5, units: 0.2 }] };
  assert.equal(mk.tradeCheck(p), "you can't invest in your own pet");
  p.spends = [{ id: "a", kind: "stock", role: "buy", owner: "Ada", pet: 3, amt: 5, units: 0.2 }, { id: "b", kind: "stock", role: "sell", owner: "Ada", pet: 3, units: 0.3, got: 6 }];
  assert.equal(mk.tradeCheck(p), "not that many shares");
  void S;
});

test("pet power ranking: strongest racers first, as they stood on the day", async () => {
  const { S } = await loadWeb([]);
  const r = (id, pet, at, d, place = 4) => ({ id, kind: C.RACE_KIND, at, pet, cur: "shell", bet: 2, won: 0, place, xp: 10, d });
  const ada = { name: "Ada", color: "#111111", entries: [], pets: { 0: 1, 1: 1 }, graves: {}, spends: [
    r("a1", 0, "2026-11-20T10:00:00", [5, 5, 5, 5, 5], 1), r("a2", 1, "2026-11-20T11:00:00", [0, 0, 0, 0, 0]),
    r("a3", 1, "2026-11-22T11:00:00", [30, 30, 30, 30, 30]) ] };
  const ben = { name: "Ben", color: "#222222", entries: [], pets: { 2: 1 }, graves: { 2: 1 }, spends: [r("b1", 2, "2026-11-20T10:00:00", [9, 9, 9, 9, 9])] };
  S.participants = [ada, ben]; model.dataChanged();
  const race0 = await import(pathToFileURL(path.join(TOOL, "js/race.js")));
  const pw = (k, d) => race0.rating(race0.baseStats(k).map((b, i) => Math.min(C.RACE.statMax, Math.max(b - C.RACE.drop, Math.min(b + C.RACE.grow, b + d[i])))));
  const on21 = shop.petRanking("2026-11-21");
  const p0 = pw(0, [5, 5, 5, 5, 5]), p1 = pw(1, [0, 0, 0, 0, 0]);
  assert.deepEqual(on21.map(x => x.p.name + x.k + ":" + x.power), (p0 >= p1 ? ["Ada0:" + p0, "Ada1:" + p1] : ["Ada1:" + p1, "Ada0:" + p0]),
                   "the drowned pet is left out; the later race is not counted yet");
  assert.equal(on21.find(x => x.k === 0).wins, 1);
  const on22 = shop.petRanking("2026-11-22");
  assert.equal(on22[0].k, 1, "the big race on the 22nd lifts the second pet to the top");
  assert.equal(on22[0].power, pw(1, [30, 30, 30, 30, 30]));
  assert.deepEqual(shop.petRanking("2026-11-19"), [], "nothing raced yet");
});

test("listing: up to three pets at a time", async () => {
  const { ada } = await team();
  Object.assign(ada.pets, { 1: 1, 2: 1 });
  for (const k of [3, 0, 1]) assert.ok(await shop.listPet(ada, k));
  assert.deepEqual(mk.listedPets(ada).sort(), [0, 1, 3]);
  assert.equal(mk.listBlock(ada, 2), "You have " + M.maxListed + " pets on the exchange. Take one off first.");
  assert.equal(await shop.listPet(ada, 2), null);
  assert.ok(await shop.listPet(ada, 3, false));
  assert.equal(mk.listBlock(ada, 2), "", "a place free again once one is off");
});

test("taking a pet off freezes its price; investors sell at that price", async () => {
  const { ada, ben } = await team();
  await shop.listPet(ada, 3);
  const key = mk.stockKey("Ada", 3);
  await shop.stockBuy(ben, key, 20);
  ada.spends.push(race("w1", 3, ago(2), 1), race("w2", 3, ago(1), 1)); model.dataChanged();
  const before = mk.stockOf(key).now.price;
  await shop.listPet(ada, 3, false);
  const off = mk.stockOf(key);
  assert.equal(off.listed, false);
  assert.ok(off.frozen, "frozen at the moment it came off");
  assert.equal(off.now.price, before, "the price it had then");
  const later = h => util.localStamp(new Date(Date.now() + h * 1000));
  ada.spends.push(race("l1", 3, later(5), 6), race("l2", 3, later(6), 6), race("l3", 3, later(7), 6)); model.dataChanged();
  setNow(NOW + 20 * 86400000);
  assert.equal(mk.stockOf(key).now.price, before, "later races and idle weeks don't move it");
  assert.equal(shop.buyBlock(ben, key, 5), "Its owner took it off the exchange. You can still sell.");
  const w = mk.worth(mk.holdings(ben)[key]);
  assert.equal(w.cash, Math.round(0.95 * before));
  const s = await shop.stockSell(ben, key);
  assert.equal(s.got, w.cash);
  setNow(NOW + 60000);                                                          /* a minute on: those three races are behind us */
  await shop.listPet(ada, 3);
  assert.notEqual(mk.stockOf(key).now.price, before, "listed again: the live price, last places and all");
});

test("a stake's value rounds to cents first: 9.4999999 sells for 10, not 9 (rev 1.57.1)", async () => {
  const { ada, ben } = await team();
  assert.ok(await shop.listPet(ada, 3));
  const key = mk.stockKey("Ada", 3), px = mk.stockOf(key).now.price;
  const h = { owner: "Ada", k: 3, units: Math.round(9.5 / px * 1e9) / 1e9, paid: 10 };
  const w = mk.worth(h);
  assert.equal(w.value, 9.5);
  assert.equal(w.cash, 10);
  void ben;
});
