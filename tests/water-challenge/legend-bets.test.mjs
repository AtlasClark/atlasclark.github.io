/* Rev 1.60.0: Legend rivals know two tricks and a Legend run can make a pet forget one; 1v1 bets
   at the booker's odds in a window before the start; 1,000 shells for a token. Fake people only. */

import { test, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { web, loadWeb, setNow, realNow } from "./lib/bridge.mjs";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/js/");
const shop = await import(pathToFileURL(path.join(JS, "shop.js")));
const race = await import(pathToFileURL(path.join(JS, "race.js")));
const hp = await import(pathToFileURL(path.join(JS, "housepot.js")));
const util = await import(pathToFileURL(path.join(JS, "util.js")));
const { C, model } = web;
after(realNow);

const NOW = Date.parse("2026-12-08T16:00:00");
const stamp = ms => util.localStamp(new Date(ms));
const bank = (id, shells) => ({ id, kind: C.BANK.kind, at: "2026-12-01T09:00:00", cost: 0, tokens: 0, shells, note: "test", by: "Ada" });
const mkP = (name, spends, pets = {}) => ({ name, color: "#60a5fa", created: "2026-11-01", away: [], pets, graves: {}, entries: [], spends });
async function team() {
  setNow(NOW);
  const { S } = await loadWeb([]);
  const ada = mkP("Ada", [bank("b1", 2000)], { 3: 1 }), ben = mkP("Ben", [bank("b2", 100)], { 2: 1 }), cy = mkP("Cy", [bank("b3", 100)]);
  S.participants = [ada, ben, cy]; model.dataChanged();
  return { S, ada, ben, cy };
}

test("Legend rivals all know two different tricks; other classes keep their odds", () => {
  const leg = C.RACE_CLASSES.find(c => c.key === "legend"), me = { kind: 3, hue: 0, st: [80, 80, 80, 80, 80], tricks: [] };
  for (let i = 0; i < 20; i++) for (const f of race.makeClassField(leg, me, "t|" + i)) {
    if (f.me) continue;
    assert.equal(f.tricks.length, 2);
    assert.notEqual(f.tricks[0], f.tricks[1]);
  }
  const pond = C.RACE_CLASSES.find(c => c.key === "pond");
  assert.ok(race.makeClassField(pond, me, "t|1").every(f => f.tricks.length === 0), "the pond has none");
});

test("a Legend run can make a pet forget a trick for good; it can be taught again", async () => {
  const { ada } = await team();
  ada.spends.push({ id: "k1", kind: C.TRICK_KIND, at: "2026-12-05T09:00:00", cost: 0, pet: 3, trick: "draft", slot: 0, shells: 30 });
  model.dataChanged();
  assert.deepEqual(race.tricksOf(ada, 3), ["draft", ""]);
  let seed = 0;
  while (race.rng("forget|" + seed)() >= C.TRICK_FORGET.chance) seed++;       /* a run where it forgets */
  const out = await shop.classPlay(ada, 3, "legend", "mile", seed);
  assert.equal(out.forgot, "draft");
  assert.equal(ada.spends.at(-1).forgot, 0);
  assert.deepEqual(race.tricksOf(ada, 3), ["", ""], "gone");
  let calm = 0;
  while (race.rng("forget|" + calm)() < C.TRICK_FORGET.chance) calm++;
  ada.spends.push({ id: "k2", kind: C.TRICK_KIND, at: stamp(NOW + 60000), cost: 0, pet: 3, trick: "draft", slot: 0, shells: 30 });
  model.dataChanged();
  assert.deepEqual(race.tricksOf(ada, 3), ["draft", ""], "taught again");
  const pond = await shop.classPlay(ada, 3, "pond", "mile", seed);
  assert.equal(pond.forgot, "", "only Legend runs");
});

test("1v1 bets: the booker's odds, one bet a race, closed after the window, won held to the end", async () => {
  const { ada, ben, cy } = await team();
  const take = { id: "tk1", kind: C.DUEL.kind, at: stamp(NOW), cost: 0, role: "take", ask: "a1", from: "Ada", pet: 2, vs: 3,
                 st: [60, 60, 60, 60, 60], vst: [64, 64, 64, 64, 64], tr: [], vtr: [], hue: 0, vhue: 0, seed: 7, win: false, secs: 16, t: NOW, lead: C.DUEL.betLead };
  ben.spends.push(take); model.dataChanged();
  const odds = shop.duelOdds(take, ben);
  assert.ok(odds[0] > 0.55 && Math.abs(odds[0] + odds[1] - 1) < 1e-9, "the stronger pet is the favourite: " + odds);
  assert.equal(shop.duelBetBlock(cy, take, ben, 1, 51), "Bet 1 to " + C.DUEL.betMax + " shells.");
  assert.equal(shop.duelBetBlock(cy, take, ben, 1, 0), "Bet 1 to " + C.DUEL.betMax + " shells.");
  const pay = shop.duelPay(take, ben, 1, 10);
  assert.ok(pay > 20, "the outsider pays more than double: " + pay);
  const b = await shop.duelBet(cy, take, ben, 1, 10);
  assert.deepEqual([b.take, b.on, b.of, b.pet, b.bet, b.pay, b.won], ["tk1", 1, "Ben", 2, 10, pay, 0], "the outsider lost");
  assert.equal(shop.duelBetBlock(cy, take, ben, 0, 5), "One bet a race.");
  assert.equal(shop.shellBalance(cy), 90);
  assert.equal(hp.housePot(null, "2026-12-08").shell, 10, "a lost bet goes in the pot");
  const fav = await shop.duelBet(ada, take, ben, 0, 10);
  assert.equal(fav.won, fav.pay);
  setNow(NOW + (C.DUEL.betLead - C.DUEL.betClose) * 1000);
  assert.equal(shop.duelBetBlock(ben, take, ben, 0, 5), "Bets are closed.");
  const old = Object.assign({}, take, { id: "tk0", lead: undefined });
  setNow(NOW);
  assert.equal(shop.duelBetBlock(ben, old, ben, 0, 5), "Bets are closed.", "a race from before the window takes no bets");
});

test("1,000 shells for a token, only with the shells", async () => {
  const { ada, ben } = await team();
  const tokens = shop.balance(ada), shells = shop.shellBalance(ada);
  assert.equal(shop.swapBlock(ben), "Needs 1,000 shells.");
  assert.ok(await shop.swapShells(ada));
  assert.deepEqual([shop.balance(ada), shop.shellBalance(ada)], [tokens + 1, shells - C.SWAP.shells]);
  assert.equal(await shop.swapShells(ben), null);
});
