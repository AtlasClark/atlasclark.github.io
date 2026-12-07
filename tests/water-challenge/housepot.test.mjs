/* The house pot (rev 1.59.0): every lost stake, shells and tokens apart, summed over all
   history; wins never take from it. Fake people only. */

import { test, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { web, loadWeb, setNow, realNow } from "./lib/bridge.mjs";

const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/");
const hp = await import(pathToFileURL(path.join(TOOL, "js/housepot.js")));
const { C, model } = web;
after(realNow);

const NOW = Date.parse("2026-12-08T16:00:00");
const mkP = (name, spends) => ({ name, color: "#60a5fa", created: "2026-11-01", away: [], pets: {}, graves: {}, entries: [], spends });
const race = (id, at, extra) => Object.assign({ id, kind: C.RACE_KIND, at, pet: 3, cur: "shell" }, extra);

async function team() {
  setNow(NOW);
  const { S } = await loadWeb([]);
  const ada = mkP("Ada", [
    race("r1", "2026-11-12T10:00:00", { bet: 5, won: 0 }),                       /* lost 5 */
    race("r2", "2026-11-12T10:05:00", { bet: 5, won: 20 }),                      /* a win: nothing in, nothing out */
    race("r3", "2026-12-08T09:00:00", { bet: 4, won: 3, cls: "pond" }),          /* a purse under the fee: 1 */
    race("r4", "2026-12-08T09:10:00", { cur: "token", cost: 1, won: 0, house: true }),   /* a token: the token pot */
    { id: "s1", kind: C.SPLINKO_KIND, at: "2026-11-20T12:00:00", bet: 10, won: 4 }      /* 6 */
  ]);
  const ben = mkP("Ben", [
    { id: "d1", kind: C.BJ.kind, at: "2026-12-01T11:00:00", role: "deal", bet: 5 },
    { id: "e1", kind: C.BJ.kind, at: "2026-12-01T11:00:20", role: "end", hand: "d1", bet: 5, won: 0 },    /* a lost double: 10 */
    { id: "d2", kind: C.BJ.kind, at: "2026-12-01T11:02:00", role: "deal", bet: 2 },
    { id: "e2", kind: C.BJ.kind, at: "2026-12-01T11:02:20", role: "end", hand: "d2", bet: 0, won: 4 },    /* a win: 0 */
    { id: "d3", kind: C.BJ.kind, at: "2026-12-02T11:00:00", role: "deal", bet: 10 },                      /* left unfinished: 10 */
    { id: "p1", kind: "plinko", at: "2026-12-02T12:00:00", cost: 1, pet: 4 },                               /* token Plinko buys a pet: not counted */
    { id: "c1", kind: "cosmetic", at: "2026-12-02T12:00:00", cost: 50, item: "hat:beanie" }                /* the shop: not counted */
  ]);
  S.participants = [ada, ben]; model.dataChanged();
  return { S, ada, ben };
}

test("the pot: every lost stake, wins never take out, tokens apart, all history", async () => {
  await team();
  const pot = hp.housePot(null, "2026-12-08");
  assert.deepEqual([pot.shell, pot.token], [5 + 1 + 6 + 10 + 10, 1]);
  assert.deepEqual(pot.today, { shell: 1, token: 1 });
  assert.deepEqual(pot.by, { Ada: { shell: 12, token: 1 }, Ben: { shell: 20, token: 0 } });
});

test("the pot: results still hidden on this page stay out; a hand in play is not lost yet", async () => {
  const { ben } = await team();
  assert.equal(hp.housePot(new Set(["r1", "s1"]), "2026-12-08").shell, 32 - 5 - 6);
  ben.spends.push({ id: "d4", kind: C.BJ.kind, at: "2026-12-08T15:59:00", role: "deal", bet: 10 }); model.dataChanged();
  assert.equal(hp.housePot(null, "2026-12-08").shell, 32, "a minute-old deal is still being played");
});
