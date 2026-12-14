/* Trades of shells and tokens between players (rev 1.64.0, user 2026-12-14: offers and gifts).
   Every record is a "trade" spend (cost 0) in its writer's own file, so the cloud's own-glass rule holds:
     gift    { role, to, shells, tokens }                       sender's file: moves at once
     offer   { role, to, shells, tokens, askShells, askTokens } sender's file: what it gives is held while open
     accept  { role, offer, from }                              receiver's file: both sides change hands
     decline { role, offer, from }                              receiver's file: the hold comes back
     cancel  { role, offer }                                    sender's file: the hold comes back
   An offer closes at the end of its day. An accept counts when it is on the offer's day, by the player
   it was made to, and earlier than any decline or take-back (two pages at once: the first stamp wins).
   Nothing here saves; shop.js adds `tradeFlow` to the balances and writes the records. */

import * as C from "./config.js";
import { S } from "./model.js";
import { spendsBy, todayKey } from "./util.js";

const dayOf = s => String(s.at || "").slice(0, 10);
export const whole = v => Math.max(0, Math.floor(Number(v) || 0));
const give = s => ({ shells: whole(s.shells), tokens: whole(s.tokens) });
const ask = s => ({ shells: whole(s.askShells), tokens: whole(s.askTokens) });

/* Every trade record on the team, with `self` (a merged copy, in the save check) in place of its file. */
function indexOf(self) {
  const people = S.participants.map(p => self && p.name === self.name ? self : p);
  if (self && !people.includes(self)) people.push(self);
  const ix = { gifts: [], offers: new Map(), replies: new Map(), cancels: new Map() };
  const add = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
  for (const p of people) for (const s of spendsBy(p, C.TRADE.kind)) {
    if (s.role === "gift") ix.gifts.push({ s, from: p.name });
    else if (s.role === "offer") ix.offers.set(s.id, { s, from: p.name });
    else if (s.role === "accept" || s.role === "decline") add(ix.replies, s.offer, { s, by: p.name });
    else if (s.role === "cancel") add(ix.cancels, s.offer, { s, by: p.name });
  }
  return ix;
}
let memo = null;
function index(self) {
  if (self && !S.participants.includes(self)) return indexOf(self);     /* the save check: never kept */
  const key = S.dataVer + "|" + todayKey() + "|" + S.participants.map(p => p.name + ":" + (p.spends ? p.spends.length : 0)).join(",");
  if (!memo || memo.key !== key) memo = { key, ix: indexOf(null) };
  return memo.ix;
}

/* An offer's state: { state: open | taken | declined | cancelled | expired, at }. */
function stateIn(ix, o, today = todayKey()) {
  const { s, from } = o, day = dayOf(s);
  const stops = [...(ix.cancels.get(s.id) || []).filter(c => c.by === from).map(c => ({ at: String(c.s.at), state: "cancelled" })),
                 ...(ix.replies.get(s.id) || []).filter(r => r.by === s.to && r.s.from === from && (r.s.role === "decline" || dayOf(r.s) === day))
                   .map(r => ({ at: String(r.s.at), state: r.s.role === "accept" ? "taken" : "declined" }))]
    .sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
  if (stops.length) return stops[0];
  return day < today ? { state: "expired", at: day } : { state: "open", at: "" };
}
export function offerState(id) {
  const ix = index(), o = ix.offers.get(id);
  return o ? stateIn(ix, o) : null;
}

/* Shells and tokens that came in less those that went out (or are held in an open offer) for p. */
export function tradeFlow(p) {
  const ix = index(p), name = p.name, out = { shells: 0, tokens: 0 };
  const plus = (a, k) => { out.shells += k * a.shells; out.tokens += k * a.tokens; };
  for (const g of ix.gifts) {
    if (g.from === name) plus(give(g.s), -1);
    else if (g.s.to === name) plus(give(g.s), 1);
  }
  for (const o of ix.offers.values()) {
    if (o.from !== name && o.s.to !== name) continue;
    const st = stateIn(ix, o).state;
    if (o.from === name) {
      if (st === "open" || st === "taken") plus(give(o.s), -1);
      if (st === "taken") plus(ask(o.s), 1);
    } else if (st === "taken") { plus(give(o.s), 1); plus(ask(o.s), -1); }
  }
  return out;
}

/* Open offers made to `name` (newest first) and made by `name`. */
export function offersFor(name) {
  const ix = index();
  return [...ix.offers.values()].filter(o => o.s.to === name && stateIn(ix, o).state === "open").sort((a, b) => a.s.at < b.s.at ? 1 : -1);
}
export function offersBy(name) {
  const ix = index();
  return [...ix.offers.values()].filter(o => o.from === name && stateIn(ix, o).state === "open").sort((a, b) => a.s.at < b.s.at ? 1 : -1);
}
export const findOffer = id => index().offers.get(id) || null;
/* Gifts and offers p sent on `day` (the daily limit). */
export const sentOn = (p, day) => spendsBy(p, C.TRADE.kind).filter(s => (s.role === "gift" || s.role === "offer") && dayOf(s) === day).length;
/* What an offer or gift moves, in words: "20 shells and 1 token". */
export function amountText(a) {
  const bits = [];
  if (a.shells) bits.push(a.shells.toLocaleString() + " shell" + (a.shells === 1 ? "" : "s"));
  if (a.tokens) bits.push(a.tokens + " token" + (a.tokens === 1 ? "" : "s"));
  return bits.join(" and ") || "nothing";
}
export const gives = give, asks = ask;
