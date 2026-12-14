/* Trades between players (rev 1.64.0): gifts move at once; an offer holds what it gives until it is
   accepted (both sides move), declined, taken back or left till the day ends. Fake people only. */

import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { web, loadWeb } from "./lib/bridge.mjs";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/js/");
const shop = await import(pathToFileURL(path.join(JS, "shop.js")));
const trade = await import(pathToFileURL(path.join(JS, "trade.js")));
const util = await import(pathToFileURL(path.join(JS, "util.js")));
const { C, model } = web;

async function team() {
  const { S } = await loadWeb([]);
  const mk = name => ({ name, color: "#60a5fa", created: "2026-11-01", away: [], pets: {}, graves: {}, spends: [], entries: [] });
  const a = mk("Ada Test"), b = mk("Ben Test");
  S.participants = [a, b]; model.dataChanged();
  assert.ok(await shop.bankAdjust(a, 10, 200));
  assert.ok(await shop.bankAdjust(b, 10, 200));
  model.dataChanged();
  return { S, a, b };
}
const bal = p => [shop.balance(p), shop.shellBalance(p)];
const send = (shells, tokens) => ({ shells, tokens });

test("a gift moves at once", async () => {
  const { a, b } = await team();
  assert.ok(await shop.tradeSend(a, b.name, send(30, 2), send(0, 0)));
  model.dataChanged();
  assert.equal(a.spends.at(-1).role, "gift");
  assert.deepEqual(bal(a), [8, 170]);
  assert.deepEqual(bal(b), [12, 230]);
});

test("an offer holds what it gives; declined or taken back, it comes back", async () => {
  const { a, b } = await team();
  const o = await shop.tradeSend(a, b.name, send(50, 0), send(0, 3));
  model.dataChanged();
  assert.equal(o.role, "offer");
  assert.deepEqual(bal(a), [10, 150], "held while open");
  assert.deepEqual(bal(b), [10, 200], "nothing moves to Ben yet");
  assert.equal(trade.offersFor(b.name).length, 1);
  assert.ok(await shop.tradeReply(b, o.id, false));
  model.dataChanged();
  assert.deepEqual(bal(a), [10, 200], "declined: back");
  assert.equal(trade.offersFor(b.name).length, 0);
  const o2 = await shop.tradeSend(a, b.name, send(50, 0), send(0, 3));
  assert.ok(await shop.tradeCancel(a, o2.id));
  model.dataChanged();
  assert.deepEqual(bal(a), [10, 200], "taken back");
  assert.match(shop.acceptBlock(b, o2.id), /took it back/);
});

test("an accepted offer moves both sides", async () => {
  const { a, b } = await team();
  const o = await shop.tradeSend(a, b.name, send(50, 1), send(10, 3));
  model.dataChanged();
  assert.equal(shop.acceptBlock(b, o.id), "");
  assert.ok(await shop.tradeReply(b, o.id, true));
  model.dataChanged();
  assert.deepEqual(bal(a), [10 - 1 + 3, 200 - 50 + 10]);
  assert.deepEqual(bal(b), [10 + 1 - 3, 200 + 50 - 10]);
  assert.equal(trade.offerState(o.id).state, "taken");
  assert.equal(await shop.tradeCancel(a, o.id), null, "too late to take back");
});

test("the first stamp wins when an accept and a take-back cross; an offer closes at the end of its day", async () => {
  const { a, b } = await team();
  const o = await shop.tradeSend(a, b.name, send(40, 0), send(5, 0));
  /* two pages at once: Ben's accept stamped a second after Ada's take-back */
  a.spends.push({ id: "s:c", at: "2099-01-01T10:00:00", kind: C.TRADE.kind, cost: 0, role: "cancel", offer: o.id });
  b.spends.push({ id: "s:y", at: "2099-01-01T10:00:01", kind: C.TRADE.kind, cost: 0, role: "accept", offer: o.id, from: a.name });
  o.at = "2099-01-01T09:00:00";
  model.dataChanged();
  assert.equal(trade.offerState(o.id).state, "cancelled");
  assert.deepEqual(bal(a), [10, 200]);
  assert.deepEqual(bal(b), [10, 200]);
  b.spends.at(-1).at = "2099-01-01T09:59:59";                         /* now the accept came first */
  model.dataChanged();
  assert.equal(trade.offerState(o.id).state, "taken");
  assert.deepEqual(bal(a), [10, 165]);

  const old = await shop.tradeSend(a, b.name, send(20, 0), send(0, 1));
  old.at = util.shiftKey(util.todayKey(), -1) + "T09:00:00";
  model.dataChanged();
  assert.equal(trade.offerState(old.id).state, "expired");
  assert.match(shop.acceptBlock(b, old.id), /closed/);
  assert.deepEqual(bal(a), [10, 165], "the hold came back");
});

test("limits: whole amounts, caps, balances, the daily count", async () => {
  const { a, b } = await team();
  assert.match(shop.tradeBlock(a, a.name, send(1, 0), send(0, 0)), /Pick a player/);
  assert.match(shop.tradeBlock(a, b.name, send(0, 0), send(5, 0)), /something/);
  assert.match(shop.tradeBlock(a, b.name, send(1.5, 0), send(0, 0)), /Whole/);
  assert.match(shop.tradeBlock(a, b.name, send(C.TRADE.maxShells + 1, 0), send(0, 0)), /Up to/);
  assert.match(shop.tradeBlock(a, b.name, send(0, 11), send(0, 0)), /tokens/);
  const o = await shop.tradeSend(a, b.name, send(1, 0), send(201, 0));
  model.dataChanged();
  assert.match(shop.acceptBlock(b, o.id), /Not enough shells/);
  for (let i = 1; i < C.TRADE.perDay; i++) assert.ok(await shop.tradeSend(a, b.name, send(1, 0), send(0, 0)));
  assert.match(shop.tradeBlock(a, b.name, send(1, 0), send(0, 0)), /trades today/);
});
