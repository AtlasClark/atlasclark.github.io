/* Player banks (rev 1.58.0): an admin gives or takes tokens and shells. Each change is a
   "bank" spend in the player's own file; it counts in the balances and can't take a bank
   below zero. Fake people only. */

import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { web, loadWeb } from "./lib/bridge.mjs";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/js/");
const shop = await import(pathToFileURL(path.join(JS, "shop.js")));
const { C, model } = web;

async function player() {
  const { S } = await loadWeb([]);
  const days = ["2026-11-02", "2026-11-03", "2026-11-04"];
  const p = { name: "Bank Test", color: "#60a5fa", created: "2026-11-01", away: [], pets: {}, graves: {}, spends: [],
              entries: days.map((d, i) => ({ eid: "e" + i, ts: d + "T10:00:00", date: d, oz: 20, by: "test" })) };
  S.participants = [p]; model.dataChanged();
  return p;
}

test("a bank change counts in the balances and keeps its note", async () => {
  const p = await player(), t0 = shop.balance(p), s0 = shop.shellBalance(p);
  assert.ok(await shop.bankAdjust(p, 3, 25, "Bug <refund>\n for the race"));
  const sp = p.spends.at(-1);
  assert.deepEqual([sp.kind, sp.cost, sp.tokens, sp.shells, sp.note], [C.BANK.kind, 0, 3, 25, "Bug refund for the race"], "one plain line, no < or >");
  assert.equal(shop.balance(p), t0 + 3);
  assert.equal(shop.shellBalance(p), s0 + 25);
  assert.deepEqual(shop.bankOf(p), { tokens: 3, shells: 25, shards: C.PET_BINS.map(() => 0) });
  assert.ok(await shop.bankAdjust(p, 0, -10));
  assert.equal(shop.shellBalance(p), s0 + 15, "a minus takes");
});

test("a bank change can't take a bank below zero, and needs a whole amount", async () => {
  const p = await player(), s = shop.shellBalance(p);
  assert.match(shop.bankBlock(p, 0, -(s + 1)), /has only/);
  assert.equal(await shop.bankAdjust(p, 0, -(s + 1)), null);
  assert.equal(shop.bankBlock(p, 0, 0), "Type an amount.");
  assert.match(shop.bankBlock(p, 1.5, 0), /Whole numbers/);
  assert.match(shop.bankBlock(p, C.BANK.max + 1, 0), /At most/);
  assert.equal(shop.bankBlock(p, 0, -s), "", "down to zero is fine");
});
