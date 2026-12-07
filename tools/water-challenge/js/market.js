/* The Wet Street Exchange (rev 1.56.0): a stock market of the players' own pets. The rules;
   buying, selling and listing (they save) are in shop.js, the page is marketui.js.

   Everything is worked out from the files, so it merges and undoes like the rest:
   - A listing is a "stock" spend in the owner's file: { role: "list" | "unlist", pet }.
   - A pet's price comes from its races in the owner's file (C.MARKET has the formula).
   - An investment is a "stock" spend in the investor's file: { role: "buy", owner, pet, amt,
     fee, px, units } (units = (amt - fee) / px) or { role: "sell", owner, pet, units, px, got }.
   - The kickback pot: every buy into a pet adds its fee; every race the pet runs after that
     pays the owner `payout` of the pot (at least 1 shell while the pot holds 1). Buys and
     races are taken in time order across the files. */

import * as C from "./config.js";
import { S, findParticipant } from "./model.js";
import { spendsBy, has, localStamp, todayKey } from "./util.js";
import { isGrave, petLabel } from "./pets.js";
import { canRace, statsOf, rating } from "./race.js";

const M = C.MARKET, LANES = C.RACE.lanes;
export const isStock = s => !!s && s.kind === M.kind;
export const stockKey = (owner, k) => owner + "|" + k;
const nowStamp = () => localStamp(new Date());

/* ---- prices --------------------------------------------------------------------- */
/* p's races with pet k (house races aside), oldest first: [{ at, place, cls }]. */
export function racesOf(p, k) {
  return spendsBy(p, C.RACE_KIND).filter(s => Number(s.pet) === k && !s.house && Number(s.place) >= 1)
    .map(s => ({ at: String(s.at), place: Number(s.place), cls: String(s.cls || "") })).sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
}
const weekBefore = stamp => localStamp(new Date(new Date(stamp).getTime() - M.week * 86400000));
const CLASS_MID = Object.fromEntries(C.RACE_CLASSES.map(c => [c.key, (c.lo + c.hi) / 2]));
/* How one race moves perf: its result (1st = 1 .. last = 0) against what perf expects in its class
   (a race before the classes was drawn round the pet itself: an even race). */
export const perfMove = (r, perf) => {
  const mid = CLASS_MID[r.cls], want = mid === undefined ? 0.5 : 1 / (1 + Math.exp((mid - perf) / M.spread));
  return M.k * ((LANES - r.place) / (LANES - 1) - want);
};
/* p's pet k's rating as it stood at a stamp (memo per stamp; make one per data version). */
export function rateAtFor(p, k) {
  const memo = new Map();
  return stamp => {
    if (!memo.has(stamp)) memo.set(stamp, rating(statsOf(p, k, null, stamp).st));
    return memo.get(stamp);
  };
}
/* The price as it stood at `upto` (a local stamp), and what made it. rateAt(stamp) = the pet's
   rating then (none given: a plain 50). */
export function priceAt(races, upto = nowStamp(), rateAt = () => 50) {
  const done = races.filter(r => r.at <= upto), recent = done.slice(-M.avgOf), rank = rateAt(upto);
  let perf = done.length ? rateAt(done[0].at) : rank;
  for (const r of done) perf += perfMove(r, perf);
  const value = M.rankW * rank + (1 - M.rankW) * perf;
  const since = weekBefore(upto), week = done.filter(r => r.at > since).length;
  const activity = M.idleFloor + (1 - M.idleFloor) * Math.min(1, week / M.busy);
  const avg = recent.length ? recent.reduce((a, r) => a + r.place, 0) / recent.length : 0;
  return { price: Math.round(M.mid * Math.pow(M.grow, (value - M.at) / 10) * activity * 100) / 100, rank, perf, value, activity, races: done.length, week, avg };
}
/* The price after each race (the chart), the last `n` of them, then now (or, for a pet off the
   exchange, the price it was frozen at). */
export function priceSeries(races, n = 30, upto = "", rateAt) {
  const end = upto || nowStamp(), pts = races.filter(r => r.at <= end).slice(-n).map(r => [r.at, priceAt(races, r.at, rateAt).price]);
  pts.push([end, priceAt(races, end, rateAt).price]);
  return pts;
}

/* ---- listings -------------------------------------------------------------------- */
/* Is p's pet k on the exchange now (its latest list / unlist says so)? */
export function isListed(p, k) {
  let on = false;
  for (const s of spendsBy(p, M.kind)) if (Number(s.pet) === k && (s.role === "list" || s.role === "unlist")) on = s.role === "list";
  return on;
}
/* Every pet ever listed, as a stock: { key, owner (name), p, k, sym, name, listed, alive, now, open (price at
   the start of today), move (percent today), frozen (the stamp it was taken off, or "") }. A pet off the
   exchange keeps the price it had when it was taken off. Kept per data version and minute. */
let memo = { key: "", list: [] };
export function stocks() {
  const mk = S.dataVer + "|" + S.participants.length + "|" + nowStamp().slice(0, 16);
  if (memo.key === mk) return memo.list;
  const out = [], dayStart = todayKey() + "T00:00:00";
  for (const p of S.participants) {
    const kinds = new Set(spendsBy(p, M.kind).filter(s => s.role === "list").map(s => Number(s.pet)));
    for (const k of kinds) {
      const races = racesOf(p, k), frozen = offSince(p, k), rate = rateAtFor(p, k);
      const now = priceAt(races, frozen || undefined, rate), open = frozen ? now : priceAt(races, dayStart, rate);
      out.push({ key: stockKey(p.name, k), owner: p.name, p, k, sym: symOf(p.name, k), name: p.name + "’s " + petLabel(k),
                 listed: !frozen, frozen, alive: has(p.pets, k) && !isGrave(p, k), races, rate, now, open,
                 move: open.price > 0 ? (now.price / open.price - 1) * 100 : 0 });
    }
  }
  out.sort((a, b) => (b.listed - a.listed) || (b.now.price - a.now.price) || (a.key < b.key ? -1 : 1));
  memo = { key: mk, list: out };
  return out;
}
export const stockOf = key => stocks().find(s => s.key === key) || null;
/* A short ticker: the pet's name and its owner's, "OTTER.ADA". */
export function symOf(owner, k) {
  const pet = petLabel(k).toUpperCase().replace(/[^A-Z]/g, "").slice(0, 5) || "PET";
  return pet + "." + (String(owner).toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3) || "X");
}
/* p's pets on the exchange now (up to M.maxListed). */
export function listedPets(p) {
  const kinds = new Set(spendsBy(p, M.kind).filter(s => s.role === "list").map(s => Number(s.pet)));
  return [...kinds].filter(k => isListed(p, k));
}
/* When p last took pet k off the exchange (a stamp), or "" while it is listed. */
function offSince(p, k) {
  let at = "";
  for (const s of spendsBy(p, M.kind)) if (Number(s.pet) === k && (s.role === "list" || s.role === "unlist")) at = s.role === "unlist" ? String(s.at) : "";
  return at;
}
/* Can p list its pet k? "" or why not. */
export function listBlock(p, k) {
  if (!has(p.pets, k) || isGrave(p, k)) return "Only a pet you have alive.";
  if (!canRace(k)) return "Pen rewards don't race, so they can't be listed.";
  if (isListed(p, k)) return "Already listed.";
  if (listedPets(p).length >= M.maxListed) return "You have " + M.maxListed + " pets on the exchange. Take one off first.";
  return "";
}

/* ---- investors ---------------------------------------------------------------- */
/* p's shares: { key: { owner, k, units, paid (what the shares still held cost) } }. */
export function holdings(p) {
  const out = {};
  for (const s of spendsBy(p, M.kind)) {
    if (s.role !== "buy" && s.role !== "sell") continue;
    const key = stockKey(String(s.owner), Number(s.pet)), u = Number(s.units) || 0;
    const h = out[key] || (out[key] = { owner: String(s.owner), k: Number(s.pet), units: 0, paid: 0 });
    if (s.role === "buy") { h.units += u; h.paid += Number(s.amt) || 0; }
    else { h.paid -= h.units > 1e-9 ? h.paid * Math.min(1, u / h.units) : h.paid; h.units -= u; }
    if (h.units <= 1e-7) delete out[key];
  }
  return out;
}
/* Who holds shares in owner's pet k now (rev 1.58.5): [{ name, units, paid }], most shares first. */
export function investorsOf(owner, k) {
  const key = stockKey(owner, k), out = [];
  for (const q of S.participants) {
    const h = q.name !== owner && holdings(q)[key];
    if (h) out.push({ name: q.name, units: h.units, paid: h.paid });
  }
  return out.sort((a, b) => b.units - a.units || a.name.localeCompare(b.name));
}
/* A holding at today's price: value, what selling it all pays (rounded), and the gain. */
export function worth(h) {
  const s = h && stockOf(stockKey(h.owner, h.k));
  const value = s ? h.units * s.now.price : 0;
  const cents = Math.round(value * 100) / 100;      /* 9.4999999 is 9.50: round to cents first (rev 1.57.1) */
  return { value: cents, cash: Math.round(cents), gain: cents - (h ? h.paid : 0) };
}
export const stockSpent = p => spendsBy(p, M.kind).reduce((a, s) => a + (s.role === "buy" ? Number(s.amt) || 0 : 0), 0);
export const stockBack = p => spendsBy(p, M.kind).reduce((a, s) => a + (s.role === "sell" ? Number(s.got) || 0 : 0), 0);

/* ---- kickbacks ------------------------------------------------------------------ */
/* Owner p's pet k: { pot (waiting now), paid (to the owner so far), investors (people holding
   shares now), invested (shells put in, all time) }. */
export function kickback(p, k) {
  const key = stockKey(p.name, k), ev = [];
  let invested = 0;
  const holders = new Set();
  for (const q of S.participants) {
    if (q.name === p.name) continue;
    for (const s of spendsBy(q, M.kind)) {
      if (s.role !== "buy" || stockKey(String(s.owner), Number(s.pet)) !== key) continue;
      ev.push({ at: String(s.at), fee: Number(s.fee) || 0 });
      invested += Number(s.amt) || 0;
    }
    if (holdings(q)[key]) holders.add(q.name);
  }
  for (const r of racesOf(p, k)) ev.push({ at: r.at, race: true });
  ev.sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : (a.race ? 1 : -1));   /* a buy and a race in the same second: the buy first */
  let pot = 0, paid = 0;
  for (const e of ev) {
    if (!e.race) { pot += e.fee; continue; }
    if (pot < 1) continue;
    const pay = Math.min(Math.floor(pot), Math.max(1, Math.floor(pot * M.payout)));
    pot -= pay; paid += pay;
  }
  return { pot, paid, investors: holders.size, invested };
}
/* Every kickback p has been paid, over all their listed pets (counted in shellsEarned). */
let kbMemo = { key: "", map: new Map() };
export function kickbacksOf(p) {
  const mk = S.dataVer + "|" + S.participants.length;
  if (kbMemo.key !== mk) kbMemo = { key: mk, map: new Map() };
  if (kbMemo.map.has(p)) return kbMemo.map.get(p);
  const kinds = new Set(spendsBy(p, M.kind).filter(s => s.role === "list").map(s => Number(s.pet)));
  let n = 0;
  for (const k of kinds) n += kickback(p, k).paid;
  kbMemo.map.set(p, n);
  return n;
}

/* The record check (store's spend check): no investing in your own pet, and no sale of more
   shares than are held. */
export function tradeCheck(p) {
  const held = {};
  for (const s of spendsBy(p, M.kind)) {
    if (s.role === "list" || s.role === "unlist") continue;
    const key = stockKey(String(s.owner), Number(s.pet)), u = Number(s.units) || 0;
    if (String(s.owner) === p.name) return "you can't invest in your own pet";
    if (!(u > 0)) return "a trade with no shares";
    if (s.role === "buy") held[key] = (held[key] || 0) + u;
    else if (s.role === "sell") {
      if (u > (held[key] || 0) + 1e-7) return "not that many shares";
      held[key] -= u;
    } else return "a trade that is neither a buy nor a sale";
  }
  return "";
}
export const findOwner = name => findParticipant(name);
