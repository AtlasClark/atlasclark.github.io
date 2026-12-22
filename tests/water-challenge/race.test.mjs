/* Pet races (rev 1.46.0): baked stats, the race simulation, odds and payouts, purse races
   by class and distance (rev 1.57.0), house races and 1v1s. Fake people only. */

import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { web, loadWeb } from "./lib/bridge.mjs";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/js/");
const shop = await import(pathToFileURL(path.join(JS, "shop.js")));
const race = await import(pathToFileURL(path.join(JS, "race.js")));
const pets = await import(pathToFileURL(path.join(JS, "pets.js")));
const { C, model } = web;
const R = C.RACE, sum = a => a.reduce((x, y) => x + y, 0);

test("every kind has five baked stats; rarer pets get more points; pinned samples", () => {
  for (let k = 0; k < C.PET_MAX; k++) {
    const st = race.baseStats(k);
    assert.equal(st.length, C.RACE_STATS.length);
    assert.equal(sum(st), R.base[race.raceTier(k)] * 5, "kind " + k + " spends its rarity's points");
    assert.ok(st.every(v => v >= 18 && v <= 85), "kind " + k + " in range");
  }
  assert.equal(race.raceTier(0), 0);
  assert.equal(race.raceTier(21), 3);
  assert.equal(race.raceTier(C.PEN3_FIRST + 5), 4, "the third pen's ??? slot");
  assert.equal(race.raceTier(C.AUTOMATON_KIND), 5);
  assert.equal(race.raceTier(C.MYSTERY_KIND), 6);
  /* changing these changes every pet's racing stats */
  assert.deepEqual([...race.baseStats(0)], [50, 24, 56, 27, 43]);
  assert.deepEqual([...race.baseStats(21)], [67, 63, 31, 54, 50]);
  assert.deepEqual([...race.baseStats(77)], [56, 61, 43, 61, 69]);
});

test("a race is the same on every screen: same field and seed, same result", () => {
  const field = race.makeField({ kind: 3, hue: 10, st: [...race.baseStats(3)] }, "t|1");
  assert.equal(field.length, R.lanes);
  assert.equal(field.filter(f => f.me).length, 1);
  assert.equal(new Set(field.map(f => f.kind)).size, R.lanes, "six different pets");
  assert.deepEqual(race.makeField({ kind: 3, hue: 10, st: [...race.baseStats(3)] }, "t|1"), field, "the field comes from its seed");
  const a = race.runRace(field, 12345, true), b = race.runRace(field, 12345, true);
  assert.deepEqual(a.place, b.place);
  assert.deepEqual(a.time, b.time);
  assert.equal(a.frames.length, b.frames.length);
  assert.deepEqual([...a.place].sort(), [1, 2, 3, 4, 5, 6]);
  assert.ok(a.secs > 12 && a.secs < 30, "about 20 seconds: " + a.secs);
  assert.ok(a.frames.at(-1).x.every(x => x === R.track), "everyone ends on the line");
  assert.notDeepEqual(race.runRace(field, 54321).time, a.time);
});

test("every stat helps, and none decides the race alone (rev 1.58.0: stats count more, luck less)", () => {
  const even = Array.from({ length: 6 }, () => ({ st: [45, 45, 45, 45, 45] }));
  for (let i = 0; i < 5; i++) {
    const f = even.map(a => ({ st: a.st.slice() }));
    f[0].st[i] += 20;
    const w = race.raceOdds(f, 7, 1500).win[0];
    assert.ok(w > 0.185 && w < 0.6, C.RACE_STATS[i] + " +20 wins " + w);
  }
});

test("house race payouts keep the house edge (rev 1.61.0, as before 1.58.0), and one win stays small", () => {
  let inS = 0, outS = 0, inT = 0, outT = 0;
  for (let i = 0; i < 40; i++) {
    const k = (i * 7) % C.PET_MAX, f = race.makeField({ kind: k, hue: 0, st: [...race.baseStats(k)] }, "pay|" + i), od = race.raceOdds(f, "o|" + i);
    for (let lane = 0; lane < R.lanes; lane++) {
      for (const bet of [2, 3, ...C.STAKES, C.STAKE.max]) for (const type of ["win", "top3"]) {
        const ch = (type === "win" ? od.win : od.top3)[lane], pay = race.racePay("shell", type, ch, bet);
        if (!pay) continue;
        assert.ok(pay > bet && pay <= bet * R.maxMult, "more than the stake, under the cap");
        assert.ok(pay * ch <= bet * R.edge + 1e-9, "never past the edge");
        inS += bet; outS += pay * ch;
      }
      const t = race.racePay("token", "win", od.win[lane], 1);
      if (t) { assert.ok(t >= 2 && t <= R.tokenMax); assert.ok(t === Math.min(R.tokenMax, Math.floor(R.tokenEdge / od.win[lane])), "rounded down"); inT++; outT += t * od.win[lane]; }
      assert.equal(race.racePay("token", "top3", od.top3[lane], 1), 0, "tokens only on the winner");
    }
  }
  assert.ok(outS / inS > 0.78 && outS / inS < 0.88, "shells return " + (outS / inS).toFixed(3));
  assert.ok(outT / inT > 0.68 && outT / inT < 0.92, "tokens return " + (outT / inT).toFixed(3));
  assert.equal(race.racePay("shell", "win", 0.9, 10), 0, "a near-sure thing pays nothing more, so it is not offered");
  assert.equal(C.STAKE.max * R.maxMult, 3000, "the most one shell bet can win");
});

test("purse classes: the rivals come from the class, not from the pet; distances weigh the stats differently (rev 1.57.0)", () => {
  const cls = C.RACE_CLASSES[1];
  for (const add of [0, 30]) {
    const me = { kind: 3, hue: 0, st: race.baseStats(3).map(v => v + add) };
    for (let i = 0; i < 20; i++) {
      const f = race.makeClassField(cls, me, "cls|" + i);
      assert.equal(f.length, R.lanes);
      assert.equal(f.filter(x => x.me).length, 1);
      for (const x of f.filter(x => !x.me)) assert.ok(race.rating(x.st) >= cls.lo && race.rating(x.st) <= cls.hi, "rival rated " + race.rating(x.st));
    }
  }
  const at = v => { const f = race.makeClassField(cls, { kind: 3, hue: 0, st: [v, v, v, v, v] }, "same"); return race.raceOdds(f, 5, 1200).win[f.findIndex(x => x.me)]; };
  assert.ok(at(60) > at(50) + 0.12 && at(50) > at(40) + 0.04, "training shows: " + [at(40), at(50), at(60)].map(x => x.toFixed(2)));
  const even = Array.from({ length: 6 }, () => ({ st: [55, 55, 55, 55, 55] }));
  const sprint = race.runRace(even, 3, true, 60), long = race.runRace(even, 3, true, 160);
  assert.equal(sprint.track, 60);
  assert.ok(sprint.frames.at(-1).x.every(x => x === 60), "everyone ends on the line");
  assert.ok(long.secs > sprint.secs * 2, "a long race takes longer");
  const odds = (i, len) => { const f = even.map(a => ({ st: a.st.slice() })); f[0].st[i] += 25; return race.raceOdds(f, 9, 1500, len).win[0]; };
  assert.ok(odds(race.STAMINA, 160) > odds(race.STAMINA, 60) + 0.15, "stamina wins long races");
  assert.ok(odds(race.START, 60) > odds(race.START, 160) + 0.08, "the start wins sprints");
});

test("purse races: other players' pets in the class's band take up to three lanes, one per owner (rev 1.58.1)", () => {
  const cls = C.RACE_CLASSES[2], me = { kind: 3, hue: 0, st: [58, 58, 58, 58, 58] };
  const pet = (owner, kind, v) => ({ owner, kind, hue: 100, st: [v, v, v, v, v], tricks: ["draft"], mood: 1 });
  const others = [pet("Ada", 5, 56), pet("Ada", 6, 57), pet("Ben", 7, 60), pet("Cy", 8, 30), pet("Dee", 9, 99),
    pet("Eve", 3, 58), pet("Fay", 10, 55), pet("Gus", 10, 59), pet("Hal", 25, 58)];
  for (let i = 0; i < 40; i++) {
    const f = race.makeClassField(cls, me, "riv|" + i, others), riv = f.filter(x => x.owner);
    assert.equal(f.length, R.lanes);
    assert.equal(f.filter(x => x.me).length, 1);
    assert.ok(riv.length >= 1 && riv.length <= R.ghosts, "up to three player pets");
    assert.equal(new Set(riv.map(x => x.owner)).size, riv.length, "one pet per owner");
    assert.equal(new Set(f.map(x => x.kind)).size, f.length, "no kind twice");
    for (const g of riv) {
      assert.ok(race.inBand(cls, g.st), g.owner + "'s pet is in the band");
      assert.ok(!["Cy", "Dee", "Eve", "Hal"].includes(g.owner), "out of band, my kind and pen rewards stay home");
      assert.deepEqual(g.tricks, ["draft"]);
      assert.equal(g.mood, 1);
    }
  }
  /* with no one to draw from, the field is the same as before */
  assert.deepEqual(race.makeClassField(cls, me, "same"), race.makeClassField(cls, me, "same", [pet("Cy", 8, 30)]));
});

test("Suggested is the class that pays the pet the most on average (rev 1.58.4)", () => {
  const at = v => shop.topClass([v, v, v, v, v]).key;
  assert.equal(at(42), "puddle", "a fresh pet");
  assert.equal(at(95), "legend", "a pet at the top");
  const order = [42, 55, 65, 75, 85, 95].map(v => C.RACE_CLASSES.findIndex(c => c.key === at(v)));
  assert.deepEqual(order, order.slice().sort((a, b) => a - b), "a stronger pet never gets a lower class: " + order);
});

test("the race report: what happened in that race, and what each trick, the aura and the mood were worth (rev 1.58.0)", () => {
  const cls = C.RACE_CLASSES[2], plain = [58, 58, 58, 58, 58];
  const f = race.makeClassField(cls, { kind: 3, hue: 0, st: plain.map(v => v + 5), tricks: ["draft", "calm"], mood: 2 }, "rep");
  const lane = f.findIndex(x => x.me);
  f[lane].aura = true;
  const r = race.raceReport(f, lane, 100, 777, plain, 120);
  assert.equal(r.res.place[lane], race.runRace(f, 777, false, 100).place[lane], "the same race the page ran");
  assert.deepEqual(r.parts.map(x => x.what + (x.key || "")), ["trickdraft", "trickcalm", "aura", "mood"]);
  for (const x of r.parts) assert.ok(x.without.win >= 0 && x.without.win <= 1 && x.without.top3 >= x.without.win);
  const aura = r.parts.find(x => x.what === "aura"), mood = r.parts.find(x => x.what === "mood");
  assert.ok(r.now.win > aura.without.win, "the aura helps");
  assert.ok(r.now.win > mood.without.win, "a great mood helps");
  assert.ok(r.info.react > 0 && Math.abs(r.info.form) <= R.form / 2 + 1e-9 && r.info.mood === 2);
  assert.ok(r.info.draft >= 0 && r.info.saved >= 0 && r.rivals.st.length === 5);
});

test("ranks and aptitude letters follow the stats", () => {
  assert.deepEqual([30, 36, 43, 50, 57, 64, 71, 78, 86, 99].map(v => race.rankOf(v)), ["G", "F", "E", "D", "C", "B", "A", "S", "SS", "SS"]);
  assert.equal(race.rankOf([50, 50, 50, 50, 50]), "D");
  const stayer = [40, 50, 90, 50, 50];
  assert.ok(race.fitScore(stayer, "long") > race.fitScore(stayer, "sprint"));
  assert.equal(race.aptitude([72, 72, 72, 72, 72], "mile"), "A");
});

test("tricks change a race, and each one helps", () => {
  const field = () => Array.from({ length: 6 }, () => ({ st: [60, 60, 60, 60, 60] }));
  for (const t of C.TRICKS) {
    const best = Math.max(...C.DISTANCES.map(d => { const f = field(); f[0].tricks = [t.key]; return race.raceOdds(f, 11, 1500, d.len).win[0]; }));
    assert.ok(best > 0.19 && best < 0.45, t.name + " at its best distance wins " + best.toFixed(3));
  }
  const plain = field(), same = field();
  assert.deepEqual(race.runRace(plain, 4).place, race.runRace(same, 4).place, "no tricks: the same race as before");
});

test("a purse race: a fee, any class, the first three take a purse, nothing changes the stats (rev 1.58.0)", async () => {
  const { S } = await loadWeb([]);
  const days = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"];
  const p = { name: "Race Test", color: "#60a5fa", created: "2026-11-01", away: [], pets: { 3: 120, 7: 40, 8: 40, 9: 40 }, graves: {}, spends: [],
              entries: days.map((d, i) => ({ eid: "e" + i, ts: d + "T10:00:00", date: d, oz: 20, by: "test" })) };
  S.participants = [p]; model.dataChanged();
  const start = shop.shellBalance(p), base = [...race.baseStats(3)];
  assert.equal(start, 15);
  const top = shop.topClass(base);
  assert.ok(C.RACE_CLASSES.includes(top), "a class");
  assert.equal(shop.topClass(base), top, "the same every time");
  const setup = shop.raceSetup(p, 3, undefined, top.key, "sprint");
  assert.equal(shop.raceSetup(p, 3, undefined, top.key, "sprint"), setup, "the same field until the race is run");
  assert.equal(setup.field[setup.mine].kind, 3);
  assert.equal(setup.dist.len, 60);
  assert.equal(shop.classBlock(p, 9, top.key, "mile"), "", "any pet");
  assert.equal(shop.classBlock(p, 21, top.key, "mile"), "Only a pet you have alive.");
  for (const c of C.RACE_CLASSES) assert.equal(shop.classBlock(p, 3, c.key, "mile"), "", "every class is open: " + c.key);
  assert.equal(shop.classBlock(p, 3, "nope", "mile"), "Pick a class.");
  const big = C.RACE_CLASSES.at(-1);
  assert.equal(shop.classBlock({ ...p, entries: [] }, 3, big.key, "mile"), "Needs " + big.fee + " shells to enter.");

  const a = await shop.classPlay(p, 3, top.key, "sprint", 11);
  assert.ok(a, "saved");
  const sp = p.spends.at(-1);
  assert.deepEqual([sp.kind, sp.cost, sp.cur, sp.bet, sp.cls, sp.dist, sp.type], [C.RACE_KIND, 0, "shell", top.fee, top.key, "sprint", "purse"]);
  assert.equal(sp.won, top.purse[a.place - 1] || 0, "the purse for its place");
  assert.equal(a.place, race.runRace(setup.field, 11, false, 60).place[setup.mine], "the page replays the saved result");
  assert.equal(shop.shellBalance(p), start - top.fee + sp.won, "the fee goes, the purse comes");
  assert.deepEqual(race.statsOf(p, 3).st, base, "racing grows nothing");
  assert.equal(race.statsOf(p, 3).races, 1);
  assert.notEqual(shop.raceSetup(p, 3, undefined, top.key, "sprint").key, setup.key, "a new field for the next race");

  /* rev 1.57.6: no limit per pet; one pet may run all of the player's races */
  for (let i = 1; shop.classLeft(p) && !shop.classBlock(p, 3, top.key, "mile"); i++) assert.ok(await shop.classPlay(p, 3, top.key, "mile", 11 + i));
  assert.equal(shop.classRacesOn(p), R.perPlayer, "the same pet ran all " + R.perPlayer);
  assert.equal(shop.racesLeft(p, 3), 0);
  assert.equal(shop.classBlock(p, 8, "", "mile"), "That's your " + R.perPlayer + " races for today.");
  assert.equal(await shop.classPlay(p, 8, "", "mile", 40), null, R.perPlayer + " a day in all");
  const day = shop.shopDay(p, String(sp.at).slice(0, 10));
  assert.ok(day.races.length >= 3);
  assert.equal(day.spent, 0, "no tokens spent");
});

test("a token bet on a house race costs a token and pays whole tokens", async () => {
  const { S } = await loadWeb([]);
  const p = { name: "Token Test", color: "#60a5fa", created: "2026-11-01", away: [], pets: { 4: 10 }, graves: {}, entries: [],
              spends: [{ id: "s:chest", at: "2026-11-02T10:00:00", kind: "plinko", cost: 0, pet: -1, bin: C.CHEST, chest: { add: 0, won: 3 } }] };
  S.participants = [p]; model.dataChanged();
  assert.equal(shop.balance(p), 3);
  const H = C.RACE_HOUSE, setup = shop.raceSetup(p, H), lane = setup.odds.win.findIndex(w => race.racePay("token", "win", w, 1) > 0);
  assert.ok(lane >= 0, "some lane takes a token");
  const bet = { cur: "token", stake: 1, on: lane, type: "win" };
  assert.equal(shop.raceBlock(p, H, { cur: "token", stake: 1, on: lane, type: "top3" }), "No payout on that one.");
  let lose = -1;
  for (let s = 1; s < 400 && lose < 0; s++) if (race.runRace(setup.field, s).place[lane] !== 1) lose = s;
  const a = await shop.racePlay(p, H, bet, lose);
  assert.equal(a.won, 0);
  assert.equal(p.spends.at(-1).cost, 1, "the stake is the spend's cost");
  assert.equal(shop.balance(p), 2);
  assert.equal(shop.spentTotal(p), 1);
  assert.equal(await shop.racePlay(p, 4, bet, 1), null, "own pets run purse races, not bets");
});

test("a house race: six strangers, a stake, no pet of yours, no experience, no daily limit", async () => {
  const { S } = await loadWeb([]);
  const days = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"];
  const p = { name: "House Test", color: "#60a5fa", created: "2026-11-01", away: [], pets: {}, graves: {}, spends: [],
              entries: days.map((d, i) => ({ eid: "e" + i, ts: d + "T10:00:00", date: d, oz: 20, by: "test" })) };
  S.participants = [p]; model.dataChanged();
  const setup = shop.raceSetup(p, C.RACE_HOUSE);
  assert.equal(setup.field.length, R.lanes);
  assert.ok(setup.field.every(f => !f.me), "none of them yours");
  for (let i = 0; i < 40; i++) {
    const f = race.makeField(i % 2 ? null : { kind: C.PEN3_FIRST + 3, hue: 0, st: [...race.baseStats(C.PEN3_FIRST + 3)] }, "pen3|" + i);
    assert.ok(f.every(a => a.me || a.kind < C.PEN3_FIRST || a.kind >= C.PEN3_FIRST + C.PET_COUNT), "no stranger comes from the third pen");
  }
  assert.equal(setup.mine, -1);
  assert.equal(new Set(setup.field.map(f => f.kind)).size, R.lanes);
  assert.equal(await shop.racePlay(p, C.RACE_HOUSE, null), null, "still needs a stake");
  const start = shop.shellBalance(p);
  let won = 0;
  for (let i = 0; i < 5; i++) {
    const s = shop.raceSetup(p, C.RACE_HOUSE), lane = s.field.findIndex((f, j) => shop.racePayFor(s, { cur: "shell", stake: 2, on: j, type: "win" }) > 0);
    assert.ok(lane >= 0, "some racer has a payout");
    const r = await shop.racePlay(p, C.RACE_HOUSE, { cur: "shell", stake: 2, on: lane, type: "win" }, 100 + i);
    assert.ok(r, "race " + (i + 1) + " ran: no daily limit");
    won += r.won;
    const sp = p.spends.at(-1);
    assert.deepEqual([sp.pet, sp.house, sp.xp, sp.d, sp.place], [C.RACE_HOUSE, true, undefined, undefined, r.places[lane]], "the place kept is the backed racer's");
  }
  assert.equal(shop.shellBalance(p), start - 2 * 5 + won);
});

test("a 1v1 race: a challenge waits in the challenger's file, the accept writes the race, nothing is paid", async () => {
  const { S } = await loadWeb([]);
  const mk = (name, pets) => ({ name, color: "#60a5fa", created: "2026-11-01", away: [], pets, graves: {}, spends: [], entries: [] });
  const a = mk("Ada Test", { 3: 10, 7: 20 }), b = mk("Ben Test", { 12: 30 }), c = mk("Cleo Test", {});
  S.participants = [a, b, c]; model.dataChanged();
  assert.equal(shop.duelAskBlock(a, "Ada Test", 3), "Pick a player.");
  assert.equal(shop.duelAskBlock(a, "Ben Test", 9), "Only a pet you have alive.");
  const ask = await shop.duelAsk(a, "Ben Test", 3);
  assert.ok(ask, "saved");
  assert.deepEqual([ask.kind, ask.cost, ask.role, ask.to, ask.pet], [C.DUEL.kind, 0, "ask", "Ben Test", 3]);
  assert.equal(shop.duelAskBlock(a, "Cleo Test", 7), "One challenge at a time.");
  assert.equal(shop.asksFor("Ben Test").length, 1);
  assert.equal(shop.asksFor("Cleo Test").length, 0);
  assert.equal(shop.asksFor("Ben Test", "2099-01-01").length, 0, "a challenge ends with its day");

  /* taken back, then asked again and declined */
  await shop.duelDrop(a, ask.id);
  assert.equal(shop.asksFor("Ben Test").length, 0);
  const ask2 = await shop.duelAsk(a, "Ben Test", 3);
  await shop.duelPass(b, ask2, a);
  assert.equal(shop.asksBy(a).length, 0, "declined");
  assert.equal(await shop.duelTake(b, a, ask2, 12), null, "a declined challenge can't be raced");

  const ask3 = await shop.duelAsk(a, "Ben Test", 7);
  assert.equal(await shop.duelTake(b, a, ask3, 99), null, "only with a pet you have");
  const take = await shop.duelTake(b, a, ask3, 12, 4242);
  assert.ok(take);
  assert.deepEqual([take.role, take.ask, take.from, take.pet, take.vs, take.cost], ["take", ask3.id, "Ada Test", 12, 7, 0]);
  assert.deepEqual(take.st, [...race.baseStats(12)]);
  assert.deepEqual(take.vst, [...race.baseStats(7)]);
  assert.equal(shop.asksBy(a).length, 0, "answered");
  const field = shop.duelField(take, b), res = race.runRace(field, take.seed);
  assert.deepEqual(field.map(f => [f.kind, f.who]), [[7, "Ada Test"], [12, "Ben Test"]], "the challenger in the first lane");
  assert.equal(take.win, res.place[1] === 1, "every page replays the same winner from the record");
  assert.equal(shop.duelsNow(take.t + 1000).length, 1, "on the track now");
  assert.equal(shop.duelsNow(shop.duelEnds(take) + 1).length, 0, "over");
  const ra = shop.duelRecord("Ada Test", 7), rb = shop.duelRecord("Ben Test", 12);
  assert.deepEqual([ra.won + ra.lost, rb.won + rb.lost, ra.won, rb.lost], [1, 1, take.win ? 0 : 1, take.win ? 0 : 1]);
  for (const p of [a, b]) {
    assert.equal(shop.balance(p), 0); assert.equal(shop.shellBalance(p), 0); assert.equal(shop.spentTotal(p), 0);
  }
  /* rev 1.57.0: a 1v1 grows nothing on either side */
  assert.equal(take.g, undefined);
  assert.deepEqual(race.statsOf(a, 7).st, [...race.baseStats(7)]);
  assert.deepEqual(race.statsOf(b, 12).st, [...race.baseStats(12)]);
  assert.equal(shop.racesLeft(b, 12), R.perPlayer, "a 1v1 leaves the purse races alone");
  assert.deepEqual([shop.duelsLeft(b, 12), shop.duelsLeft(a, 7)], [C.DUEL.perDay - 1, C.DUEL.perDay - 1], "and counts toward each pet's own 1v1 limit");
});

test("1v1 races: their own limit a day per pet; normal races don't use it up (rev 1.56.0)", async () => {
  const { S } = await loadWeb([]);
  const mk = (name, pets) => ({ name, color: "#60a5fa", created: "2026-11-01", away: [], pets, graves: {}, spends: [], entries: [] });
  const a = mk("Ada Test", { 3: 10 }), b = mk("Ben Test", { 12: 30, 13: 30 });
  S.participants = [a, b]; model.dataChanged();
  const util = await import(pathToFileURL(path.join(JS, "util.js")));
  const now = util.localStamp(new Date());
  for (let i = 0; i < R.perPlayer; i++) a.spends.push({ id: "r" + i, kind: C.RACE_KIND, at: now, pet: 3, cur: "shell", bet: 0, won: 0, place: 3, xp: 0, d: [0, 0, 0, 0, 0], cls: "puddle" });
  model.dataChanged();
  assert.equal(shop.racesLeft(a, 3), 0);
  assert.equal(shop.duelAskBlock(a, "Ben Test", 3), "", "out of normal races, still free for a 1v1");
  for (let i = 0; i < C.DUEL.perDay; i++) {
    const ask = await shop.duelAsk(a, "Ben Test", 3);
    assert.ok(ask, "challenge " + (i + 1));
    assert.ok(await shop.duelTake(b, a, ask, 12, 100 + i));
  }
  assert.equal(shop.duelsLeft(a, 3), 0);
  assert.equal(shop.duelAskBlock(a, "Ben Test", 3), "Your " + pets.petLabel(3) + " has run its " + C.DUEL.perDay + " 1v1 races today.");
  assert.equal(shop.duelsLeft(b, 12), 0, "the accepter's pet too");
  assert.equal(shop.duelsLeft(b, 13), C.DUEL.perDay, "per pet");
});

test("old records keep what they gave before training came in; newer ones give nothing (rev 1.57.0)", async () => {
  const { S } = await loadWeb([]);
  const p = { name: "Old Test", color: "#60a5fa", created: "2026-11-01", away: [], pets: { 3: 10 }, graves: {}, spends: [], entries: [] };
  const q = { name: "Duel Test", color: "#60a5fa", created: "2026-11-01", away: [], pets: { 4: 10 }, graves: {}, spends: [], entries: [] };
  S.participants = [p, q]; model.dataChanged();
  const base = [...race.baseStats(3)], before = "2026-11-20T10:00:00", after = C.TRAIN.since + "T10:00:00";
  p.spends.push({ id: "o1", at: before, kind: C.RACE_KIND, pet: 3, place: 1, d: [2, 1, 0, 0, 0] });
  p.spends.push({ id: "o2", at: after, kind: C.RACE_KIND, pet: 3, place: 1, d: [5, 5, 5, 5, 5] });
  q.spends.push({ id: "t1", at: before, kind: C.DUEL.kind, role: "take", from: "Old Test", pet: 4, vs: 3, win: false, g: 4, t: 1 });
  q.spends.push({ id: "t2", at: after, kind: C.DUEL.kind, role: "take", from: "Old Test", pet: 4, vs: 3, win: false, g: 4, t: 2 });
  model.dataChanged();
  assert.deepEqual(race.statsOf(p, 3).st, base.map((v, i) => v + [2, 1, 0, 0, 1][i]));
  assert.equal(race.statsOf(p, 3).races, 2, "both still count as races");
});

test("pen rewards stay out of the races; lookups by kind follow the spends as they grow", async () => {
  const { S } = await loadWeb([]);
  const util = await import(pathToFileURL(path.join(JS, "util.js")));
  const p = { name: "Reward Test", color: "#60a5fa", created: "2026-11-01", away: [], pets: { [C.HOMUNCULUS_KIND]: 210, [C.AUTOMATON_KIND]: 195, 3: 10 }, graves: {}, spends: [], entries: [] };
  const q = { name: "Other Test", color: "#60a5fa", created: "2026-11-01", away: [], pets: { 4: 10 }, graves: {}, spends: [], entries: [] };
  S.participants = [p, q]; model.dataChanged();
  assert.equal(race.canRace(C.HOMUNCULUS_KIND), false);
  assert.equal(race.canRace(C.AUTOMATON_KIND), false);
  assert.equal(race.canRace(C.MYSTERY_KIND), true, "the dragon may race");
  assert.equal(shop.raceBlock(p, C.AUTOMATON_KIND, null), "Pen rewards sit the races out.");
  assert.equal(shop.duelAskBlock(p, "Other Test", C.HOMUNCULUS_KIND), "Pen rewards sit the races out.");
  for (let i = 0; i < 60; i++) assert.ok(race.makeField(i % 2 ? null : { kind: 3, hue: 0, st: [...race.baseStats(3)] }, "rw|" + i).every(f => race.canRace(f.kind)), "never a stranger");
  assert.deepEqual(util.spendsBy(p, C.RACE_KIND), []);
  p.spends.push({ id: "a", at: "2026-11-02T10:00:00", kind: C.RACE_KIND, pet: 3, xp: 30, place: 1, d: [1, 0, 0, 0, 0] });
  assert.equal(util.spendsBy(p, C.RACE_KIND).length, 1, "a new record is seen");
  assert.equal(race.statsOf(p, 3).st[0], race.baseStats(3)[0] + 1);
  p.spends = [];
  assert.equal(race.statsOf(p, 3).st[0], race.baseStats(3)[0], "and a replaced list too");
});

test("casino tallies for the recaps: races, house races, shell drops, 1v1 both ways, money in and back", async () => {
  const { S } = await loadWeb([]);
  const mk = (name, spends) => ({ name, color: "#60a5fa", created: "2026-11-01", away: [], pets: { 3: 10 }, graves: {}, entries: [], spends });
  const a = mk("Ada Test", [
    { id: "r1", at: "2026-11-10T10:00:00", kind: C.RACE_KIND, pet: 3, cur: "shell", bet: 5, won: 17, place: 1, xp: 30, d: [0, 0, 0, 0, 0] },
    { id: "r2", at: "2026-11-10T11:00:00", kind: C.RACE_KIND, pet: 3, cur: "token", bet: 1, won: 0, place: 4, xp: 10, d: [0, 0, 0, 0, 0] },
    { id: "r3", at: "2026-11-10T12:00:00", kind: C.RACE_KIND, pet: -1, house: true, cur: "shell", bet: 2, won: 0, place: 3 },
    { id: "p1", at: "2026-11-10T13:00:00", kind: C.SPLINKO_KIND, cost: 0, bet: 10, won: 40, bin: 3, slot: 1 },
    { id: "r4", at: "2026-11-11T10:00:00", kind: C.RACE_KIND, pet: 3, cur: "shell", bet: 2, won: 0, place: 2, xp: 20, d: [0, 0, 0, 0, 0] }]);
  const b = mk("Ben Test", [
    { id: "d1", at: "2026-11-10T14:00:00", kind: C.DUEL.kind, cost: 0, role: "take", ask: "x", from: "Ada Test", pet: 3, vs: 3, win: false, t: 1 },
    { id: "d2", at: "2026-11-10T15:00:00", kind: C.DUEL.kind, cost: 0, role: "take", ask: "y", from: "Ada Test", pet: 3, vs: 3, win: true, t: 2 }]);
  S.participants = [a, b]; model.dataChanged();
  const day = shop.casinoOn(a, "2026-11-10");
  assert.deepEqual([day.races, day.raceWins, day.house, day.drops, day.duelWins, day.duelLosses], [2, 1, 1, 1, 1, 1]);
  assert.deepEqual([day.shellIn, day.shellBack, day.tokenIn, day.tokenBack], [17, 57, 1, 0]);
  assert.deepEqual(day.bestShell, { won: 40, day: "2026-11-10" });
  assert.equal(day.bestToken, null, "the token race was lost");
  const all = shop.casinoOn(a);
  assert.equal(all.races, 3);
  assert.equal(shop.addCasino(shop.casinoOn(a, "2026-11-10"), shop.casinoOn(a, "2026-11-11")).races, 3);
  const ben = shop.casinoOn(b, "2026-11-10");
  assert.deepEqual([ben.duelWins, ben.duelLosses, ben.any], [1, 1, true]);
  assert.equal(shop.casinoOn(b, "2026-11-11").any, false);
});

test("purse cut (rev 1.65.1): a pet rated well above a class takes less of its purse; the top class never cuts", async () => {
  const { C: K } = web, shop = await import(pathToFileURL(path.join(JS, "shop.js")));
  const sea = K.RACE_CLASSES.find(c => c.key === "sea"), top = K.RACE_CLASSES.at(-1), X = K.RACE_CUT;
  assert.equal(shop.purseShare(sea, sea.hi + X.over), 1, "no cut up to hi + over");
  assert.ok(Math.abs(shop.purseShare(sea, sea.hi + X.over + 5) - (1 - 5 * X.per)) < 1e-9, "per point past that");
  assert.equal(shop.purseShare(sea, 99), X.floor, "never below the floor");
  assert.equal(shop.purseShare(top, 99), 1, "the top class is never cut");
  assert.deepEqual(shop.purseFor(sea, 50), sea.purse);
  assert.deepEqual(shop.purseFor(sea, sea.hi + X.over + 5), sea.purse.map(v => Math.round(v * (1 - 5 * X.per))));
  for (const r of [40, 60, 80, 95]) for (let i = 1; i < K.RACE_CLASSES.length; i++)
    assert.ok(shop.purseFor(K.RACE_CLASSES[i], r)[0] >= shop.purseFor(K.RACE_CLASSES[i - 1], r)[0], "a higher class never pays a smaller 1st: " + r);
});
