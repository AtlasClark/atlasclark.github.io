/* Pet slots (rev 1.66.0): the reels, what the five lines pay, the return, and the records.
   Fake people only. */

import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { web, loadWeb } from "./lib/bridge.mjs";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/js/");
const shop = await import(pathToFileURL(path.join(JS, "shop.js")));
const slots = await import(pathToFileURL(path.join(JS, "slots.js")));
const hp = await import(pathToFileURL(path.join(JS, "housepot.js")));
const { C, model } = web, W = slots.WILD;

test("every reel holds each picture as often as the config says, never twice in a row", () => {
  for (let r = 0; r < 3; r++) {
    const all = Array.from({ length: slots.STOPS }, (_, s) => slots.symbolAt(r, s));
    C.SLOT.reel.forEach((x, i) => assert.equal(all.filter(s => s === i).length, x.stops));
    all.forEach((s, i) => assert.notEqual(s, all[(i + 1) % all.length], "stop " + i));
  }
  assert.deepEqual(slots.spin(() => 0.9999999999), [21, 21, 21]);
});

test("a line: three of a kind, wilds stand in; five lines are the rows and the diagonals", () => {
  const m = (...l) => slots.lineWin(l);
  assert.equal(m(0, 0, 0), 0); assert.equal(m(W, W, W), W); assert.equal(m(3, W, 3), 3); assert.equal(m(W, 2, W), 2);
  assert.equal(m(0, 0, 3), -1); assert.equal(m(1, W, 2), -1); assert.equal(m(W, W, 4), 4);
  assert.equal(new Set(C.SLOT.lines.map(String)).size, 5);
  for (let i = 0; i < 400; i++) {                                       /* against the 3 x 3 picture on screen */
    const st = slots.spin(), g = [-1, 0, 1].map(r => st.map((s, k) => slots.symbolAt(k, s + r)));
    const all = [g[1], g[0], g[2], [g[0][0], g[1][1], g[2][2]], [g[2][0], g[1][1], g[0][2]]];
    const pay = all.map(l => slots.lineWin(l)).filter(s => s >= 0).reduce((a, s) => a + C.SLOT.reel[s].pay, 0);
    assert.equal(slots.spinWin(st).mult, pay);
  }
});

test("the house keeps an edge: 92.6% comes back over every possible spin; pays are whole shells", () => {
  const o = slots.slotOdds();
  assert.ok(o.back > 0.915 && o.back < 0.935, (o.back * 100).toFixed(2) + "%");
  assert.ok(o.hit > 0.4 && o.hit < 0.47 && o.ahead > 0.27 && o.ahead < 0.31);
  assert.equal(o.top, 95);
  assert.equal(C.SLOT_STAKE.step % C.SLOT.lines.length, 0);
});

test("a spin takes the stake and pays the line; the limits hold; the pot takes what is lost", async () => {
  const { S } = await loadWeb([]);
  const p = { name: "Ada", color: "#60a5fa", created: "2026-11-01", away: [], pets: {}, graves: {}, spends: [],
              entries: ["02", "03", "04", "05", "06"].map((d, i) => ({ eid: "e" + i, ts: "2026-11-" + d + "T10:00:00", date: "2026-11-" + d, oz: 20, by: "test" })) };
  S.participants = [p]; model.dataChanged();
  assert.equal(shop.shellBalance(p), 15);
  assert.equal(shop.slotBlock(p, 7), "Stake 5 to 250 shells, in 5s.");
  const find = want => { for (let a = 0; a < 22; a++) for (let b = 0; b < 22; b++) for (let c = 0; c < 22; c++) if (slots.spinWin([a, b, c]).mult === want) return [a, b, c]; };
  const rnd = st => { let i = 0; return () => (st[i++] + 0.5) / slots.STOPS; };
  const none = find(0), ten = find(10);
  const lose = await shop.slotPlay(p, 5, rnd(none));
  assert.deepEqual([lose.won, shop.shellBalance(p)], [0, 10]);
  assert.equal(hp.housePot(null).shell, 5);
  const win = await shop.slotPlay(p, 10, rnd(ten));
  assert.deepEqual([win.won, shop.shellBalance(p)], [20, 20]);
  assert.deepEqual([p.spends.at(-1).kind, p.spends.at(-1).cost, p.spends.at(-1).r], ["slot", 0, ten]);
  assert.equal(shop.balance(p), 0, "tokens untouched");
  const c = shop.casinoOn(p);
  assert.deepEqual([c.spins, c.spinWins, c.shellIn, c.shellBack, c.bestShell.won], [2, 1, 15, 20, 20]);
  for (let i = shop.spinsOn(p); i < C.SLOT.perDay; i++) p.spends.push({ id: "x" + i, at: p.spends[0].at, kind: "slot", bet: 0, won: 0, r: [1, 2, 3] });
  model.dataChanged();
  assert.match(shop.slotBlock(p, 5), /50 spins today/);
  assert.equal(await shop.slotPlay(p, 5), null);
});
