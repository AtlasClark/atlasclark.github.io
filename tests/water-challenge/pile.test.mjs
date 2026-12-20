/* The bank pile (rev 1.55.0): which stage a balance shows, that every stage fits its corner, and that the on / off choice is kept in the person's file. Fake people only. */

import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { web, loadWeb } from "./lib/bridge.mjs";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/js/");
const pile = await import(pathToFileURL(path.join(JS, "pile.js")));
const { C, model, store } = web;

test("each balance range has its own stage, in order; none below 1", () => {
  for (const k of ["t", "s"]) {
    const at = C.PILE.at[k];
    assert.equal(pile.stageOf(0, k), -1);
    assert.equal(pile.stageOf(-3, k), -1);
    at.forEach((v, i) => {
      assert.equal(pile.stageOf(v, k), i, k + " from " + v);
      if (i) assert.equal(pile.stageOf(v - 1, k), i - 1, k + " below " + v);
    });
    assert.equal(pile.stageOf(99999, k), at.length - 1, k + ": the last stage has no top");
    assert.equal(pile.STAGES[k].length, at.length, k + ": one stage per range");
  }
  assert.equal(C.PILE.at.t.at(-1), 100, "gold tops out at 100");
  assert.equal(C.PILE.at.s.at(-1), 10000, "shells top out at 10,000 (rev 1.65.1)");
});

test("bigger balances look bigger, and every stage fits its corner at every glass size", () => {
  for (const k of ["t", "s"]) {
    let last = 0;
    pile.STAGES[k].forEach((st, i) => {
      const b = pile.stageBox(st), size = (b.x1 - b.x0) * b.y1;
      assert.ok(size >= last * 0.95, k + " stage " + i + " is not smaller than the one before");
      last = size;
      assert.ok(b.x0 >= 0, k + " stage " + i + " stays off the wall");
    });
  }
  for (const gw of [96, 132, 212]) {
    const W = gw - 8, H = Math.round(gw * 1.86) - 7, rb = 0.212 * gw - 4, f = pile.pileFit(W, H, rb);
    for (const k of ["t", "s"]) for (const st of pile.STAGES[k]) {
      const b = pile.stageBox(st), u = f.d * Math.min(1, f.room / (b.x1 * f.d), f.maxH / (b.y1 * f.d));
      assert.ok(b.x1 * u <= f.room + 1e-9, "on its own half at " + gw + " px");
      assert.ok(b.y1 * u <= f.maxH + 1e-9, "no taller than PILE.height at " + gw + " px");
      assert.ok(u >= f.d * 0.7, "not shrunk past 70% at " + gw + " px: " + (u / f.d).toFixed(2));
    }
  }
});

test("on / off is kept in the person's file and survives another page's save", async () => {
  const { S, mem } = await loadWeb([]);
  const p = { name: "Ada", color: "#60a5fa", created: "2026-11-01", away: [], pets: {}, graves: {}, spends: [], entries: [] };
  S.participants = [p]; model.dataChanged();
  p.pile = false;
  assert.ok(await store.saveParticipant(p, null));
  const file = [...mem._f.keys()].find(n => n.toLowerCase().startsWith("ada"));
  assert.equal(JSON.parse(mem.text(file)).pile, false);
  const stale = { name: "Ada", color: "#60a5fa", created: "2026-11-01", away: [], pets: {}, graves: {}, spends: [],
                  entries: [{ eid: "t:1", ts: "2026-11-02T09:00:00", date: "2026-11-02", oz: 8, by: "webtest" }] };
  assert.ok(await store.saveParticipant(stale, null));             /* a page that never saw the choice */
  assert.equal(JSON.parse(mem.text(file)).pile, false, "the choice stays");
  void C;
});
