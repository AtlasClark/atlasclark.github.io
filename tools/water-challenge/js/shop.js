/* The token shop: reroll today's pet and Plinko; shards (repeats bring in pets); and
   cosmetics (looks for the glass and the worn pet, cosmetics.js).
   Tokens are earned one per goal day (model.tokensEarned) and spent through a log
   of spends in each person's file.
   Every action here saves; callers run them inside store.serial(). */

import * as C from "./config.js";
import { S, tokensEarned, capBonus, dayWinners, findParticipant } from "./model.js";
import { saveParticipant, petKindFor, setSpendCheck, setCompactor } from "./store.js";
import { compact, isSum, plays } from "./compact.js";
import { spin, spinWin, slotPays } from "./slots.js";
import { stakeBlock } from "./stakes.js";
import { has, todayKey, localStamp, shiftKey, parseKey, aAn, spendsBy } from "./util.js";
import { applyRoll, dayRng, grantReward, isGrave, petLabel, petBinIndex, penOf, binsFor, rollPen, pen2Open, pen3Open, pen3Earned, PEN3_CLOSED, hueOf } from "./pets.js";
import { statsOf, racesOn, makeField, makeClassField, raceOdds, runRace, racePay, betHit, rng, canRace, rating, setPeople, setDataVer } from "./race.js";
import { energyOf, rollSession, trainBlock, trickBlock, moodOf, treatsOn, sessionsOn, crewOk, crewBoost } from "./train.js";
import { COSMETICS, SLOTS } from "./cosmetics.js";
import { hats as petHats } from "./petdefs.js";
import { live } from "./prices.js";
import { draw as bjDraw, natural, closeHand } from "./blackjack.js";
import { holdsDragon, hoardTotal } from "./dragon.js";
import { hydrationEarned } from "./hydration.js";
import { monsterEarned } from "./monster.js";
import { isStock, holdings, worth, stockSpent, stockBack, tradeCheck, kickbacksOf, stockOf, listBlock, isListed } from "./market.js";
import { tradeFlow, offerState, findOffer, sentOn, whole } from "./trade.js";
import { undoneIds, undoable } from "./adjust.js";

const isShell = s => C.SHELL_KINDS.includes(s.kind);
const isShard = s => C.SHARD_KINDS.includes(s.kind);
const isSplinko = s => s.kind === C.SPLINKO_KIND;
const isToss = s => s.kind === C.TOSS.kind;
const isBJ = s => s.kind === C.BJ.kind;
const isSlot = s => s.kind === C.SLOT.kind;                           /* rev 1.66.0 */
const isDuelBet = s => s.kind === C.DUEL.betKind;                    /* rev 1.60.0 */
const isSwap = s => s.kind === C.SWAP.kind;
const isTrade = s => s.kind === C.TRADE.kind;                         /* rev 1.64.0 */
/* Training spends (rev 1.57.0) cost 0; a treat or a trick keeps its price in `shells`, so a
   page older than 1.57.0 counts nothing for them. */
const TRAIN_KINDS = [C.TRAIN.kind, C.TRAIN.treatKind, C.TRAIN.crewKind, C.TRICK_KIND];
const isTrainy = s => TRAIN_KINDS.includes(s.kind);
const notTokens = s => isShell(s) || isShard(s) || isSplinko(s) || isToss(s) || isBJ(s) || isSlot(s) || isTrainy(s) || isDuelBet(s) || isSwap(s) || isTrade(s);
const isRace = s => s.kind === C.RACE_KIND;
/* Games staked in shells, whose spend keeps { bet, won } and costs 0. */
const shellGame = s => isSplinko(s) || isToss(s) || isBJ(s) || isSlot(s) || isDuelBet(s) || (isRace(s) && s.cur === "shell");
const raceWon = (p, cur) => spendsBy(p, C.RACE_KIND).reduce((a, s) => a + (s.cur === cur ? Number(s.won) || 0 : 0), 0);
export const spentTotal = p => (p.spends || []).reduce((a, s) => a + (notTokens(s) ? 0 : Number(s.cost) || 0), 0);
export const chestWinnings = p => (p.spends || []).reduce((a, s) => a + (s.chest ? Number(s.chest.won) || 0 : 0), 0);
/* Tokens won on race bets (a token stake is the spend's cost, so spentTotal has it). */
export const raceTokensWon = p => raceWon(p, "token");
/* Balances are kept per player until the data, the day or that player's records change (rev 1.62.1):
   they were worked out again several times in every render. */
const balMemo = new WeakMap();
/* Logs a page may change in place (an undone roll, a drowning, a stamped goal, away days): a short fingerprint. */
function logSig(p) {
  let h = 0;
  for (const log of [p.rollLog, p.graveLog]) if (log && typeof log === "object")
    for (const d in log) { const v = log[d]; h = (h * 31 + d.length + (v && typeof v === "object" ? (v.k | 0) * 7 + (v.n | 0) : Number(v) | 0) + 1) | 0; }
  return h + ":" + (p.dayGoals ? Object.keys(p.dayGoals).length : 0) + ":" + (Array.isArray(p.away) ? p.away.length : 0);
}
function kept(name, fn) {
  return p => {
    if (!p) return fn(p);
    const sp = p.spends, en = p.entries, key = S.dataVer + "|" + todayKey() + "|" + S.participants.length + "|" +
                                               (sp ? sp.length : 0) + "|" + (en ? en.length : 0) + "|" + logSig(p);
    let m = balMemo.get(p);
    if (!m || m.key !== key || m.sp !== sp || m.en !== en) { m = { key, sp, en, v: {} }; balMemo.set(p, m); }
    return name in m.v ? m.v[name] : (m.v[name] = fn(p));
  };
}
export const earnedTotal = kept("tokens", p => tokensEarned(p) + capBonus(p) + chestWinnings(p) + hydrationEarned(p).tokens + monsterEarned(p).tokens + raceTokensWon(p) + hoardTotal(p).tokens + bankOf(p).tokens + swapTokens(p) + tradeFlow(p).tokens);
/* Tokens bought with shells (rev 1.60.0). */
export const swapTokens = p => spendsBy(p, C.SWAP.kind).reduce((a, s) => a + (Number(s.tokens) || 0), 0);

/* The Community Chest holds every token put in by a centre landing, less every win.
   It lives in the spend records, so it merges like everything else. Two wins at the
   same moment on two PCs could both pay out; the chest then refills from below zero. */
export function chestRaw() {
  let t = 0;
  for (const p of S.participants) for (const s of spendsBy(p, "plinko")) if (s.chest) t += (Number(s.chest.add) || 0) - (Number(s.chest.won) || 0);
  return t;
}
export const chestTotal = () => Math.max(0, chestRaw());
export const balance = p => earnedTotal(p) - spentTotal(p);

function spend(p, kind, cost, extra) {
  const s = Object.assign({ id: "s:" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
                            at: localStamp(new Date()), kind, cost, by: S.me || "" }, extra);
  if (!Array.isArray(p.spends)) p.spends = [];
  p.spends.push(s);
  return s;
}

/* A shop save that failed (the file stayed busy) takes its changes back out of memory,
   so a later save can't write a spend or a pet the player was told did not happen. */
const copy = p => structuredClone(p);
async function saveOrUndo(p, before, ...args) {
  if (await saveParticipant(p, ...args)) return true;
  for (const k of Object.keys(p)) delete p[k];
  Object.assign(p, before);
  return false;
}

/* Spends this save adds (not yet on disk) must leave what they are paid from at zero or
   more, counted on the merged record: shards of the tier spent, tokens, shells. A debt
   left by an older page (rev 1.32.0 and before could combine twice from one stale count)
   stays where it is and blocks nothing else. */
setPeople(() => S.participants);
setDataVer(() => S.dataVer);                           /* race.js keeps stats until the data changes (rev 1.62.1) */                       /* race.js reads 1v1 wins kept in other files */

setCompactor((list, fold) => compact(list, { fold, today: todayKey(), tierOf }));
setSpendCheck((m, disk) => {
  const old = new Set(((disk && disk.spends) || []).map(s => s.id));
  const added = (m.spends || []).filter(s => s && !old.has(s.id) && !isSum(s));   /* a total is made of plays already paid */
  if (!added.length) return "";
  const n = shards(m);
  for (const s of added) {
    if ((s.kind === "fuse" || s.kind === "shard") && n[Number(s.tier)] < 0) return "not enough " + (C.PET_BINS[Number(s.tier)] || {}).name + " shards";
  }
  if (added.some(s => !notTokens(s) && Number(s.cost) > 0) && balance(m) < 0) return "not enough tokens";
  if (added.some(s => (isShell(s) && Number(s.cost) > 0) || (shellGame(s) && Number(s.bet) > 0) || (isStock(s) && s.role === "buy") || (isTrainy(s) && Number(s.shells) > 0) || isSwap(s)) && shellBalance(m) < 0) return "not enough shells";
  for (const s of added) {                                         /* training and purse races (rev 1.57.0) */
    const day = String(s.at).slice(0, 10);
    if (s.kind === C.TRAIN.kind && energyOf(m, day).left < 0) return "not enough energy";
    if (s.kind === C.TRAIN.treatKind && treatsOn(m, Number(s.pet), day) > 1) return "one treat a day";
    if (isRace(s) && s.cls && classRacesOn(m, day) > C.RACE.perPlayer) return "no races left today";
  }
  /* an admin may not take a bank below zero (rev 1.65.0: shards too, and an undo of a gift counts as a take) */
  const takes = added.filter(s => s.kind === C.BANK.kind).map(s => ({ t: Number(s.tokens) || 0, sh: Number(s.shells) || 0, sd: Array.isArray(s.shards) ? s.shards.map(Number) : [] }));
  for (const s of added) if (s.kind === C.ADMIN.kind && s.role === "undo") {
    const o = (m.spends || []).find(x => x.id === s.of);
    if (o && o.kind === C.BANK.kind) takes.push({ t: -(Number(o.tokens) || 0), sh: -(Number(o.shells) || 0), sd: Array.isArray(o.shards) ? o.shards.map(v => -(Number(v) || 0)) : [] });
  }
  if (takes.some(x => x.t < 0) && balance(m) < 0) return "not enough tokens";
  if (takes.some(x => x.sh < 0) && shellBalance(m) < 0) return "not enough shells";
  for (const x of takes) for (let i = 0; i < x.sd.length; i++) if (x.sd[i] < 0 && n[i] < 0) return "not enough " + (C.PET_BINS[i] || {}).name + " shards";
  if (added.some(isStock)) { const why = tradeCheck(m); if (why) return why; }
  if (added.some(s => isTrade(s) && s.role !== "decline" && s.role !== "cancel")) {          /* rev 1.64.0 */
    if (balance(m) < 0) return "not enough tokens";
    if (shellBalance(m) < 0) return "not enough shells";
    for (const s of added) if (isTrade(s) && (s.role === "gift" || s.role === "offer") && sentOn(m, String(s.at).slice(0, 10)) > C.TRADE.perDay) return "no trades left today";
  }
  for (const s of added) if (isToss(s) && tossesOn(m, String(s.at).slice(0, 10)) > C.TOSS.perDay) return "no tosses left today";
  for (const s of added) if (isSlot(s) && spinsOn(m, String(s.at).slice(0, 10)) > C.SLOT.perDay) return "no spins left today";
  for (const s of added) if (isDuelBet(s) && spendsBy(m, C.DUEL.betKind).filter(x => x.take === s.take).length > 1) return "one bet a race";
  for (const s of added) if (isBJ(s) && s.role === "deal" && bjHandsOn(m, String(s.at).slice(0, 10)) > C.BJ.perDay) return "no hands left today";
  return "";
});

/* Wear a new pet, unless the dragon is on: it is lost the moment it comes off. */
function wear(p, k) { if (petKindFor(p) !== C.MYSTERY_KIND) p.equippedPet = k; }
const newHue = k => k === C.JOKE_KIND ? 28 : Math.floor(Math.random() * 360);

/* ---- reroll ---------------------------------------------------------------- */
/* "" when allowed, otherwise why not. */
export function rerollBlock(p) {
  const key = todayKey();
  if (holdsDragon(p)) return "The dragon guards the pen. No rerolls while it stays.";
  if (p.petRollDay !== key || !(Number(p.rollKind) >= 0)) return "Reach today's goal first.";
  if (p.rerollDay === key) return "Already rerolled today.";
  /* A new pen species today plus that pen's full-pen reward means today's roll completed
     the pen; taking it back would leave the reward unearned. */
  const rw = C.PEN_REWARDS[penOf(Number(p.rollKind))];
  if (p.rollWasNew && rw && has(p.pets, rw.kind)) {
    return "Today's roll completed the pen.";
  }
  const t = tierOf(Number(p.rollKind));                          /* a repeat: its shard goes back */
  if (!p.rollWasNew && t >= 0 && shards(p)[t] < 1) return "Today's " + C.PET_BINS[t].name + " shard is already spent.";
  if (balance(p) < live.reroll) return "Needs " + live.reroll + " token" + (live.reroll === 1 ? "" : "s") + ".";
  return "";
}

/* Takes back today's roll as an undo would, then rolls again from the day's reroll
   seed with the same odds as any day. Returns { from, res } or null. */
export async function reroll(p) {
  if (rerollBlock(p)) return null;
  const before = copy(p), key = todayKey(), from = Number(p.rollKind), fromFresh = !!p.rollWasNew, drop = [];
  if (p.rollWasNew && has(p.pets, from)) {
    delete p.pets[String(from)];
    drop.push(String(from));
    if (petKindFor(p) === from) p.equippedPet = C.PET_NO_PET;
  }
  p.lastRoll = (p.prevRoll === undefined) ? C.PET_NO_PET : p.prevRoll;
  p.petRollDay = "";
  p.rerollDay = key;
  const res = applyRoll(p, dayRng(p.name, key + "#reroll"), key);
  spend(p, "reroll", live.reroll, { pet: res.kind, from, fromFresh, fresh: !!res.fresh });
  const removed = drop.filter(k => !has(p.pets, k));             /* it may have come up again */
  if (!(await saveOrUndo(p, before, null, removed, null, true))) return null;
  return { from, res };
}

/* ---- Plinko ---------------------------------------------------------------- */
export function plinkoBlock(p) {
  if (balance(p) < C.PLINKO_COST) return "Needs " + C.PLINKO_COST + " token.";
  return "";
}

/* Chance of each slot kind on the board: the binomial share of its slots.
   plinkoOdds() is per rarity; chestOdds() is the centre cup. */
function slotOdds() {
  const n = C.PLINKO_ROWS, odds = new Map();
  let c = 1;                                                   /* C(n, k), built up */
  for (let k = 0; k <= n; k++) {
    odds.set(C.PLINKO_SLOTS[k], (odds.get(C.PLINKO_SLOTS[k]) || 0) + c / Math.pow(2, n));
    c = c * (n - k) / (k + 1);
  }
  return odds;
}
export const plinkoOdds = () => C.PET_BINS.map((_, i) => slotOdds().get(i) || 0);
export const chestOdds = () => slotOdds().get(C.CHEST) || 0;

/* What a rarity can give on Plinko: any of its species. One not alive joins (a buried
   one comes back); one already alive is a repeat and gives a shard. */
export function plinkoPool(bin, p) {
  return binsFor(rollPen(p))[bin].kinds.slice();
}

/* A real drop: a fair 50/50 bounce at every peg, and the slot it ends in decides the
   rarity, then a species from plinkoPool. */
export function plinkoDrop(p, rnd = Math.random) {
  const path = Array.from({ length: C.PLINKO_ROWS }, () => rnd() < 0.5 ? 0 : 1);
  const slot = path.reduce((a, b) => a + b, 0), bin = C.PLINKO_SLOTS[slot];
  if (bin === C.CHEST) return { path, slot, bin, chest: true, kind: C.PET_NO_PET };
  const pool = plinkoPool(bin, p);
  return { path, slot, bin, kind: pool.length ? pool[Math.floor(rnd() * pool.length)] : C.PET_NO_PET };
}

/* Spends a token and awards the pet now; the board only shows it. A landing with
   nothing left to give (every species of that rarity buried) costs nothing. */
export async function plinkoPlay(p) {
  if (plinkoBlock(p)) return null;
  const before = copy(p), d = plinkoDrop(p);
  if (d.chest) return chestPlay(p, d, Math.random, before);
  const empty = d.kind < 0, fresh = !empty && !has(p.pets, d.kind), was = petKindFor(p);
  const revived = fresh && isGrave(p, d.kind);
  const hue = empty ? 0 : has(p.pets, d.kind) ? Number(p.pets[String(d.kind)]) : revived ? Number(p.graves[String(d.kind)]) : newHue(d.kind);
  if (fresh) { give(p, d.kind, hue); wear(p, d.kind); }
  const reward = fresh ? grantReward(p) : null;
  const s = spend(p, "plinko", empty ? 0 : C.PLINKO_COST, { pet: d.kind, bin: d.bin, slot: d.slot, fresh, revived, was });
  if (!(await saveOrUndo(p, before, null, null, revived ? [String(d.kind)] : null))) return null;
  return { id: s.id, at: Date.now(), name: p.name, color: p.color, kind: d.kind, bin: d.bin, hue, fresh, empty, revived,
           reward, was, slot: d.slot, path: d.path };
}

/* ---- shell Plinko: the same drop, paid in shells --------------------------------- */
/* What a cup pays on a stake: the multiplier, rounded up to whole shells. */
export const splinkoPay = (bin, bet) => Math.round(bet * C.splinkoMult(bin) + 1e-9);   /* to the nearest shell (rev 1.56.0; was rounded up) */
export function splinkoBlock(p, bet) {
  if (stakeBlock(bet, C.STAKE)) return stakeBlock(bet, C.STAKE);
  if (shellBalance(p) < bet) return "Needs " + bet + " shells.";
  return "";
}
/* Takes the stake and pays the cup now; the board only shows it. */
export async function splinkoPlay(p, bet, rnd = Math.random) {
  if (splinkoBlock(p, bet)) return null;
  const before = copy(p);
  const path = Array.from({ length: C.PLINKO_ROWS }, () => rnd() < 0.5 ? 0 : 1);
  const slot = path.reduce((a, b) => a + b, 0), bin = C.PLINKO_SLOTS[slot], won = splinkoPay(bin, bet);
  const s = spend(p, C.SPLINKO_KIND, 0, { bet, won, bin, slot });
  if (!(await saveOrUndo(p, before, null))) return null;
  return { id: s.id, at: Date.now(), name: p.name, color: p.color, kind: C.PET_NO_PET, bin, slot, path, shell: { bet, won } };
}

/* ---- shell toss (rev 1.51.0) ------------------------------------------------------- */
/* p's tosses on a day. */
export const tossesOn = (p, day = todayKey()) => spendsBy(p, C.TOSS.kind).reduce((a, s) => a + (String(s.at).slice(0, 10) === day ? 1 : 0), 0);
export function tossBlock(p, bet) {
  if (!Number.isInteger(bet) || bet < 1 || bet > C.TOSS.max) return "Stake 1 to " + C.TOSS.max + " shells.";
  if (tossesOn(p) >= C.TOSS.perDay) return "That's " + C.TOSS.perDay + " tosses today. Back tomorrow.";
  if (shellBalance(p) < bet) return "Needs " + bet + " shells.";
  return "";
}
/* Takes the stake and pays a right call now; the page only shows the toss. */
export async function tossPlay(p, bet, call, rnd = Math.random) {
  if (!C.TOSS.sides.includes(call) || tossBlock(p, bet)) return null;
  const before = copy(p), side = C.TOSS.sides[rnd() < 0.5 ? 0 : 1], won = side === call ? bet * 2 : 0;
  const s = spend(p, C.TOSS.kind, 0, { bet, call, side, won });
  if (!(await saveOrUndo(p, before, null))) return null;
  return { id: s.id, bet, call, side, won };
}
/* ---- blackjack (rev 1.52.0, rules in blackjack.js) --------------------------------- */
/* Hands dealt to p on a day. */
export const bjHandsOn = (p, day = todayKey()) => spendsBy(p, C.BJ.kind).reduce((a, s) => a + (s.role === "deal" && String(s.at).slice(0, 10) === day ? 1 : 0), 0);
export function bjBlock(p, bet) {
  if (stakeBlock(bet, C.BJ_STAKE)) return stakeBlock(bet, C.BJ_STAKE);
  if (bjHandsOn(p) >= C.BJ.perDay) return "That's " + C.BJ.perDay + " hands today. Back tomorrow.";
  if (shellBalance(p) < bet) return "Needs " + bet + " shells.";
  return "";
}
function bjEnd(p, hand, rnd) {
  const r = closeHand(hand, rnd);
  const s = spend(p, C.BJ.kind, 0, { role: "end", hand: hand.id, bet: hand.dbl ? hand.bet : 0, won: r.won, res: r.res, pc: hand.p.slice(), dc: hand.d.slice() });
  hand.end = { id: s.id, res: r.res, won: r.won };
}
/* Deals a hand and takes the stake. A blackjack on either side ends it at once (hand.end). */
export async function bjDeal(p, bet, rnd = Math.random) {
  if (bjBlock(p, bet)) return null;
  const before = copy(p);
  const s = spend(p, C.BJ.kind, 0, { role: "deal", bet });
  const hand = { id: s.id, bet, p: [bjDraw(rnd), bjDraw(rnd)], d: [bjDraw(rnd), bjDraw(rnd)], dbl: false, end: null };
  if (natural(hand.p) || natural(hand.d)) bjEnd(p, hand, rnd);
  if (!(await saveOrUndo(p, before, null))) return null;
  return hand;
}
/* Ends the hand: "stand", "double" (one more card, the stake again) or "bust" (after a hit).
   The result is saved before the dealer's cards are shown. */
export async function bjFinish(p, hand, how, rnd = Math.random) {
  if (hand.end) return hand;
  if (how === "double" && (hand.p.length !== 2 || shellBalance(p) < hand.bet)) return null;
  const before = copy(p), was = { p: hand.p.slice(), d: hand.d.slice(), dbl: hand.dbl };
  if (how === "double") { hand.p.push(bjDraw(rnd)); hand.dbl = true; }
  bjEnd(p, hand, rnd);
  if (await saveOrUndo(p, before, null)) return hand;
  Object.assign(hand, was, { end: null });
  return null;
}
export const bjWon = p => spendsBy(p, C.BJ.kind).reduce((a, s) => a + (Number(s.won) || 0), 0);
export const tossWon = p => spendsBy(p, C.TOSS.kind).reduce((a, s) => a + (Number(s.won) || 0), 0);

/* ---- pet slots (rev 1.66.0, rules in slots.js) ------------------------------------- */
/* p's spins on a day. */
export const spinsOn = (p, day = todayKey()) => spendsBy(p, C.SLOT.kind).reduce((a, s) => a + (String(s.at).slice(0, 10) === day ? plays(s) : 0), 0);
export function slotBlock(p, bet) {
  if (stakeBlock(bet, C.SLOT_STAKE)) return stakeBlock(bet, C.SLOT_STAKE);
  if (spinsOn(p) >= C.SLOT.perDay) return "That's " + C.SLOT.perDay + " spins today. Back tomorrow.";
  if (shellBalance(p) < bet) return "Needs " + bet + " shells.";
  return "";
}
/* Takes the stake and pays the lines now; the reels only show it. */
export async function slotPlay(p, bet, rnd = Math.random) {
  if (slotBlock(p, bet)) return null;
  const before = copy(p), stops = spin(rnd), win = spinWin(stops), won = slotPays(bet, win);
  const s = spend(p, C.SLOT.kind, 0, { bet, won, r: stops });
  if (!(await saveOrUndo(p, before, null))) return null;
  return { id: s.id, bet, won, stops, win };
}
export const slotWon = p => spendsBy(p, C.SLOT.kind).reduce((a, s) => a + (Number(s.won) || 0), 0);

/* ---- player banks (rev 1.58.0, admins only; js/bankui.js) ---------------------------- */
/* What admins have given (or taken, below zero) to p: { tokens, shells, shards: [per rarity] }. An undone record counts nothing. */
export const bankOf = p => {
  const u = undoneIds(p);
  return spendsBy(p, C.BANK.kind).reduce((a, s) => {
    if (u.has(s.id)) return a;
    a.tokens += Math.trunc(Number(s.tokens)) || 0; a.shells += Math.trunc(Number(s.shells)) || 0;
    if (Array.isArray(s.shards)) for (let i = 0; i < a.shards.length; i++) a.shards[i] += Math.trunc(Number(s.shards[i])) || 0;
    return a;
  }, { tokens: 0, shells: 0, shards: C.PET_BINS.map(() => 0) });
};
const cleanNote = note => String(note || "").replace(/[<>\s]+/g, " ").trim().slice(0, C.BANK.note);
/* "" when the change may be made, otherwise why not. shards: change per rarity (rev 1.65.0). */
export function bankBlock(p, tokens, shells, sh = []) {
  if (![tokens, shells, ...sh].every(Number.isInteger)) return "Whole numbers only, minus to take.";
  if (!tokens && !shells && !sh.some(Boolean)) return "Type an amount.";
  if ([tokens, shells, ...sh].some(v => Math.abs(v) > C.BANK.max)) return "At most " + C.BANK.max + " at a time.";
  if (balance(p) + tokens < 0) return p.name + " has only " + balance(p) + " tokens.";
  if (shellBalance(p) + shells < 0) return p.name + " has only " + shellBalance(p) + " shells.";
  const n = shards(p);
  for (let i = 0; i < sh.length; i++) if (sh[i] < 0 && n[i] + sh[i] < 0) return p.name + " has only " + n[i] + " " + C.PET_BINS[i].name + " shards.";
  return "";
}
/* Saves the change in p's file; the note is one plain line. */
export async function bankAdjust(p, tokens, shells, note = "", sh = []) {
  if (bankBlock(p, tokens, shells, sh)) return null;
  const before = copy(p), text = cleanNote(note), extra = { tokens, shells };
  if (sh.some(Boolean)) extra.shards = C.PET_BINS.map((_, i) => sh[i] || 0);
  if (text) extra.note = text;
  spend(p, C.BANK.kind, 0, extra);
  return (await saveOrUndo(p, before, null)) ? true : null;
}

/* ---- admin adjustments (rev 1.65.0; rules js/adjust.js, view js/adminui.js) --------------- */
const ROLES = ["stat", "reset", "mood"];      /* luck removed (rev 1.65.3); old luck records are ignored */
/* "" when an adj record of `role` with fields f may be saved for p, otherwise why not. */
export function adjBlock(p, role, f) {
  if (!ROLES.includes(role)) return "Unknown change.";
  const k = Number(f.pet);
  if (!has(p.pets, k) || !canRace(k)) return "Pick one of " + p.name + "'s racing pets.";
  if (role === "mood") return Number.isInteger(f.m) && f.m >= -2 && f.m <= 2 ? "" : "Pick a mood.";
  if (role === "stat") {
    const d = f.d;
    if (!Array.isArray(d) || d.length !== C.RACE_STATS.length || !d.every(Number.isInteger)) return "Whole numbers only, minus to take.";
    if (!d.some(Boolean)) return "Type an amount.";
    if (d.some(v => Math.abs(v) > C.ADMIN.maxStat)) return "At most " + C.ADMIN.maxStat + " at a time.";
  }
  return "";
}
export async function adminAdjust(p, role, f, note = "") {
  if (adjBlock(p, role, f)) return null;
  const before = copy(p), text = cleanNote(note), extra = { role };
  extra.pet = Number(f.pet);
  if (role === "mood") extra.m = f.m;
  if (role === "stat") extra.d = f.d.slice();
  if (text) extra.note = text;
  spend(p, C.ADMIN.kind, 0, extra);
  return (await saveOrUndo(p, before, null)) ? true : null;
}
/* "" when record id in p's file may be taken back, otherwise why not. */
export function undoBlock(p, id) {
  const s = (p.spends || []).find(x => x.id === id);
  if (!undoable(s)) return "That change can't be undone.";
  if (undoneIds(p).has(id)) return "Already undone.";
  if (s.kind === C.BANK.kind) {
    const neg = v => -(Math.trunc(Number(v)) || 0);
    return bankBlock(p, neg(s.tokens), neg(s.shells), C.PET_BINS.map((_, i) => Array.isArray(s.shards) ? neg(s.shards[i]) : 0)).replace("Type an amount.", "");
  }
  return "";
}
export async function adminUndo(p, id) {
  if (undoBlock(p, id)) return null;
  const before = copy(p);
  spend(p, C.ADMIN.kind, 0, { role: "undo", of: id });
  return (await saveOrUndo(p, before, null)) ? true : null;
}
/* Adds a log line for a direct edit (admin.js saves it with the edit). */
export const adminNote = (p, what) => spend(p, C.ADMIN.kind, 0, { role: "log", what: cleanNote(what) });

/* A dragon's aura on a pet's race stats: +DRAGON.aura each, up to the stat ceiling. */
export const withAura = st => st.map(v => Math.min(C.RACE.statMax, v + C.DRAGON.aura));
/* A pet's race stats: its own, plus the dragon's aura and its crew's boost (rev 1.62.0). */
export const withCrew = (st, n) => n ? st.map(v => Math.min(C.RACE.statMax, Math.round((v + n) * 10) / 10)) : st;
const raceStats = (q, k, st) => withCrew(holdsDragon(q) ? withAura(st) : st, crewBoost(q, k));

/* ---- pet races (rules in race.js) -------------------------------------------------- */
/* Two kinds (rev 1.57.0): a purse race for one of p's pets in a class (C.RACE_CLASSES) at a
   distance (C.DISTANCES): an entry fee in shells, a purse for the first three, no bets; and
   the house race: six strangers and a bet on any of them.
   The field is drawn for this pet, class, distance, day and race number, so a reload shows
   the same one; it does not follow the pet's own stats. */
export const classOf = key => C.RACE_CLASSES.find(c => c.key === key) || C.RACE_CLASSES[0];
export const distOf = key => C.DISTANCES.find(d => d.key === key) || C.DISTANCES[1];
/* The class to suggest for a pet (rev 1.58.4): the one that pays it the most on average, purse
   less fee, at that distance with its tricks (strangers only, no aura or mood). Measured on the
   same fixed seeds every time, so every screen agrees; memo per stats / tricks / distance.
   Every class is open to every pet. */
const suggestMemo = new Map();
/* The share of a class's purse a pet rated r takes (C.RACE_CUT, rev 1.65.1): 1 up to hi + over. */
export function purseShare(cls, r) {
  const X = C.RACE_CUT, past = r - cls.hi - X.over;
  if (cls === C.RACE_CLASSES.at(-1) || past <= 0) return 1;
  return Math.max(X.floor, 1 - X.per * past);
}
/* The purse (1st / 2nd / 3rd) class cls pays a pet rated r. */
export const purseFor = (cls, r) => { const f = purseShare(cls, r); return f === 1 ? cls.purse : cls.purse.map(v => Math.round(v * f)); };
export function topClass(st, tricks = [], dist = "mile") {
  const d = distOf(dist), t = (tricks || []).filter(Boolean), key = st.join(".") + "|" + t.join(".") + "|" + d.key;
  let best = suggestMemo.get(key);
  if (best) return best;
  const r = rating(st), G = C.RACE_SUGGEST, me = { kind: 3, hue: 0, st, tricks: t, mood: 0 };
  const near = C.RACE_CLASSES.filter(c => c.lo <= r + G.above && c.hi >= r - G.below);
  let top = -Infinity;
  for (const c of near.length ? near : [C.RACE_CLASSES[0]]) {
    let net = 0;
    const pay = purseFor(c, r);
    for (let i = 0; i < G.runs; i++) {
      const f = makeClassField(c, me, "suggest|" + c.key + "|" + i), lane = f.findIndex(x => x.me);
      net += (pay[runRace(f, "suggest|" + i, false, d.len).place[lane] - 1] || 0) - c.fee;
    }
    if (net > top) { top = net; best = c; }
  }
  if (suggestMemo.size > 200) suggestMemo.clear();
  suggestMemo.set(key, best);
  return best;
}
/* Other players' pets that may turn up as rivals in p's purse races (rev 1.58.1): living
   racers as they are today, sorted by owner and kind so every screen draws the same.
   Worked out once per data change and day. */
let rivalMemo = { key: "", list: [] };
export function rivalPets(p, day = todayKey()) {
  const key = S.dataVer + "|" + day + "|" + S.participants.length;
  if (rivalMemo.key !== key) {
    const list = [];
    for (const q of S.participants.slice().sort((a, b) => a.name.localeCompare(b.name))) {
      const aura = holdsDragon(q);
      for (const k of Object.keys(q.pets || {}).map(Number).sort((a, b) => a - b)) {
        if (!has(q.pets, k) || isGrave(q, k) || !canRace(k)) continue;
        const me = statsOf(q, k);
        list.push({ owner: q.name, kind: k, hue: hueOf(q, k), st: raceStats(q, k, me.st), own: me.st, tricks: me.tricks, mood: moodOf(q, k, day), aura });
      }
    }
    rivalMemo = { key, list };
  }
  return rivalMemo.list.filter(o => o.owner !== p.name);
}
const setups = new Map();
export function raceSetup(p, k, day = todayKey(), cls = "", dist = "") {
  const house = k === C.RACE_HOUSE, me = house ? null : statsOf(p, k), n = racesOn(p, k, day), hue = house ? 0 : hueOf(p, k);
  const aura = !house && holdsDragon(p), c = house ? null : classOf(cls || topClass(me.st).key), d = distOf(house ? "mile" : dist);
  const mood = house ? 0 : moodOf(p, k, day), crew = house ? 0 : crewBoost(p, k);
  const key = [p.name, k, day, n, house ? "" : me.st.join(".") + "|" + me.tricks.join(".") + "|" + mood + "|" + c.key + "|" + d.key, aura ? "aura" : "", crew].join("|");
  let s = setups.get(key);
  if (s && s.mine >= 0) s.field[s.mine].hue = hue;                  /* a recolour changes the picture, not the race */
  if (!s) {
    const seed = "race|" + p.name + "|" + k + "|" + day + "|" + n + (house ? "" : "|" + c.key + "|" + d.key);
    const field = house ? makeField(null, seed)
      : makeClassField(c, { kind: k, hue, st: withCrew(aura ? withAura(me.st) : me.st, crew), tricks: me.tricks, mood }, seed, rivalPets(p, day));
    if (aura) field.find(x => x.me).aura = true;
    if (crew) field.find(x => x.me).crew = crew;
    if (!house) field.find(x => x.me).own = me.st;                  /* rev 1.65.2: its own stats, for its rank in the table */
    s = { key, field, odds: raceOdds(field, "odds|" + key, C.RACE.oddsRuns, d.len), me, n, cls: c, dist: d, mood, crew, mine: field.findIndex(f => f.me) };
    if (setups.size > 60) setups.clear();
    setups.set(key, s);
  }
  return s;
}
/* What bet = { cur: "shell" | "token", stake, on: lane, type: "win" | "top3" } pays if it comes in (house races). */
export const racePayFor = (s, bet) => racePay(bet.cur, bet.type, ((bet.type === "top3" ? s.odds.top3 : s.odds.win) || [])[bet.on], bet.stake);
/* Purse races left today for p's pet k: the player's own limit, shared by all their pets (rev 1.57.6: no limit per pet). */
export const racesLeft = (p, k, day = todayKey()) => k === C.RACE_HOUSE ? Infinity : classLeft(p, day);
/* p's purse races on a day, all pets. */
export const classRacesOn = (p, day = todayKey()) => spendsBy(p, C.RACE_KIND).filter(s => s.cls && String(s.at).slice(0, 10) === day).length;
export const classLeft = (p, day = todayKey()) => Math.max(0, C.RACE.perPlayer - classRacesOn(p, day));
/* A pet's 1v1 races on a day, either side of them; they have their own limit (rev 1.56.0). */
export function duelsToday(p, k, day = todayKey()) {
  let n = 0;
  for (const q of S.participants) for (const s of duelsOf(q)) {
    if (s.role !== "take" || String(s.at).slice(0, 10) !== day) continue;
    if ((q.name === p.name && Number(s.pet) === k) || (s.from === p.name && Number(s.vs) === k)) n++;
  }
  return n;
}
export const duelsLeft = (p, k, day = todayKey()) => Math.max(0, C.DUEL.perDay - duelsToday(p, k, day));
/* "" when p may run the house race with this bet, otherwise why not. */
export function raceBlock(p, k, bet) {
  if (k !== C.RACE_HOUSE) return classBlock(p, k, "", "");
  if (!bet) return "";
  const token = bet.cur === "token";
  if (token && bet.stake !== C.RACE.tokenBet) return "Pick a stake.";
  if (!token && stakeBlock(bet.stake, C.STAKE)) return stakeBlock(bet.stake, C.STAKE);
  const s = raceSetup(p, k);
  if (!(bet.on >= 0 && bet.on < s.field.length) || !["win", "top3"].includes(bet.type)) return "Pick a racer.";
  if (!racePayFor(s, bet)) return "No payout on that one.";
  if (token) { if (balance(p) < bet.stake) return "Needs " + bet.stake + " token."; }
  else if (shellBalance(p) < bet.stake) return "Needs " + bet.stake + " shells.";
  return "";
}
/* "" when p's pet k may enter class cls at distance dist (cls "" = its own top class). */
export function classBlock(p, k, cls, dist) {
  if (!has(p.pets, k) || isGrave(p, k)) return "Only a pet you have alive.";
  if (!canRace(k)) return "Pen rewards sit the races out.";
  if (!classLeft(p)) return "That's your " + C.RACE.perPlayer + " races for today.";
  if (cls && !C.RACE_CLASSES.some(c => c.key === cls)) return "Pick a class.";
  if (dist && !C.DISTANCES.some(d => d.key === dist)) return "Pick a distance.";
  const c = cls ? classOf(cls) : topClass(statsOf(p, k).st);
  if (shellBalance(p) < c.fee) return "Needs " + c.fee + " shells to enter.";
  return "";
}
/* Takes the house race's stake, runs it and saves what it paid at once; the track only shows it. */
export async function racePlay(p, k, bet, seed = Math.floor(Math.random() * 4294967296)) {
  if (k !== C.RACE_HOUSE || !bet || raceBlock(p, k, bet)) return null;
  const before = copy(p), s = raceSetup(p, k), res = runRace(s.field, seed);
  const pay = racePayFor(s, bet), won = betHit(bet.type, res.place[bet.on]) ? pay : 0;
  const sp = spend(p, C.RACE_KIND, bet.cur === "token" ? bet.stake : 0,
    { pet: k, cur: bet.cur, bet: bet.stake, on: s.field[bet.on].kind, type: bet.type, won, place: res.place[bet.on], house: true });
  if (!(await saveOrUndo(p, before, null))) return null;
  return { id: sp.id, at: Date.now(), name: p.name, color: p.color, kind: k, seed, field: s.field, mine: s.mine, bet: Object.assign({}, bet),
           pay, won, place: 0, places: res.place, secs: res.secs, len: s.dist.len };
}
/* Enters p's pet k in class cls at distance dist: the fee goes, the race is run and the purse
   saved at once. Every class is open to every pet (rev 1.58.0); the fee came back in rev 1.58.3
   (races from 1.58.0-1.58.2 kept bet 0). No stat changes: races pay, training builds. */
export async function classPlay(p, k, cls, dist, seed = Math.floor(Math.random() * 4294967296)) {
  if (classBlock(p, k, cls, dist)) return null;
  const before = copy(p), s = raceSetup(p, k, todayKey(), cls, dist), res = runRace(s.field, seed, false, s.dist.len);
  const share = purseShare(s.cls, rating(s.me.st)), place = res.place[s.mine], won = purseFor(s.cls, rating(s.me.st))[place - 1] || 0;
  const sp = spend(p, C.RACE_KIND, 0, Object.assign({ pet: k, cur: "shell", bet: s.cls.fee, on: k, type: "purse", won, place, cls: s.cls.key, dist: s.dist.key },
    share < 1 ? { share: Math.round(share * 100) } : {}));
  if (!(await saveOrUndo(p, before, null))) return null;
  return { id: sp.id, at: Date.now(), name: p.name, color: p.color, kind: k, seed, field: s.field, mine: s.mine, cls: s.cls, dist: s.dist, plain: s.me.st.slice(),
           bet: { cur: "shell", stake: s.cls.fee, on: s.mine, type: "purse" }, won, place, places: res.place, secs: res.secs, len: s.dist.len,
           };
}

/* ---- training (rules in train.js, rev 1.57.0) ------------------------------------------ */
/* One session for p's pet k at facility f: energy spent, the dice rolled, the points kept
   in the spend. Returns { spend, ok, hit, gain, pv } or null. */
export async function trainPlay(p, k, f, rnd = Math.random) {
  if (trainBlock(p, k, f)) return null;
  const before = copy(p), day = todayKey(), n = sessionsOn(p, day), out = rollSession(p, k, f, rnd, day, n);
  const sp = spend(p, C.TRAIN.kind, 0, { pet: k, stat: f, e: C.TRAIN.cost[f], n, ok: out.ok, hit: out.hit, gain: out.gain,
                                          with: out.pv.crew.slice(), mood: out.pv.mood });
  if (!(await saveOrUndo(p, before, null))) return null;
  return Object.assign({ spend: sp }, out);
}
export function treatBlock(p, k) {
  if (!has(p.pets, k) || isGrave(p, k)) return "Only a pet you have alive.";
  if (treatsOn(p, k)) return "One treat a day.";
  if (moodOf(p, k) >= 2) return "Already in a great mood.";
  if (shellBalance(p) < C.TRAIN.treatCost) return "Needs " + C.TRAIN.treatCost + " shells.";
  return "";
}
export async function treatPlay(p, k) {
  if (treatBlock(p, k)) return null;
  const before = copy(p), sp = spend(p, C.TRAIN.treatKind, 0, { pet: k, shells: C.TRAIN.treatCost });
  return (await saveOrUndo(p, before, null)) ? sp : null;
}
export function learnBlock(p, k, key, slot) {
  const why = trickBlock(p, k, key, slot), t = C.TRICKS.find(x => x.key === key);
  if (why) return why;
  if (shellBalance(p) < t.cost) return "Needs " + t.cost + " shells.";
  return "";
}
export async function learnTrick(p, k, key, slot) {
  if (learnBlock(p, k, key, slot)) return null;
  const t = C.TRICKS.find(x => x.key === key), before = copy(p), sp = spend(p, C.TRICK_KIND, 0, { pet: k, trick: key, slot, shells: t.cost });
  return (await saveOrUndo(p, before, null)) ? sp : null;
}
/* The crew: up to TRAIN.crewMax of p's pets, any order. */
export async function setCrew(p, kinds) {
  const list = [...new Set(kinds.map(Number))].filter(k => crewOk(k) && has(p.pets, k) && !isGrave(p, k)).slice(0, C.TRAIN.crewMax);
  const before = copy(p), sp = spend(p, C.TRAIN.crewKind, 0, { pets: list });
  return (await saveOrUndo(p, before, null)) ? sp : null;
}

/* ---- live 1v1 races (rev 1.49.0; the records are described at C.DUEL) ------------------ */
const isDuel = s => !!s && s.kind === C.DUEL.kind;
const duelsOf = p => spendsBy(p, C.DUEL.kind);
const answeredBy = (q, id) => duelsOf(q).some(s => (s.role === "take" || s.role === "pass") && s.ask === id);
/* p's challenges still open today: not taken back, not answered, the pet still alive. */
export function asksBy(p, day = todayKey()) {
  const sp = duelsOf(p).filter(s => String(s.at).slice(0, 10) === day);
  if (!sp.length) return sp;
  const shut = new Set(sp.filter(s => s.role === "drop").map(s => s.ask));
  return sp.filter(s => {
    if (s.role !== "ask" || String(s.at).slice(0, 10) !== day || shut.has(s.id) || !has(p.pets, s.pet)) return false;
    const q = findParticipant(s.to);
    return !!q && !answeredBy(q, s.id);
  });
}
/* Open challenges made to `name`, oldest first: [{ ask, from }]. */
export function asksFor(name, day = todayKey()) {
  const out = [];
  for (const p of S.participants) if (p.name !== name) for (const ask of asksBy(p, day)) if (ask.to === name) out.push({ ask, from: p });
  return out.sort((a, b) => String(a.ask.at) < String(b.ask.at) ? -1 : 1);
}
export function duelAskBlock(p, to, k) {
  if (!has(p.pets, k)) return "Only a pet you have alive.";
  if (!canRace(k)) return "Pen rewards sit the races out.";
  const q = findParticipant(to);
  if (!q || q.name === p.name) return "Pick a player.";
  if (asksBy(p).length) return "One challenge at a time.";
  if (!duelsLeft(p, k)) return "Your " + petLabel(k) + " has run its " + C.DUEL.perDay + " 1v1 races today.";
  return "";
}
/* "" when p may answer `ask` from `from` with pet k, else why not. */
export function duelTakeBlock(p, from, ask, k) {
  if (!has(p.pets, k) || isGrave(p, k)) return "Only a pet you have alive.";
  if (!canRace(k)) return "Pen rewards sit the races out.";
  if (!duelsLeft(p, k)) return "Your " + petLabel(k) + " has run its " + C.DUEL.perDay + " 1v1 races today.";
  if (!duelsLeft(from, Number(ask.pet))) return "Their " + petLabel(Number(ask.pet)) + " has no 1v1 races left today.";
  return "";
}
async function duelNote(p, extra) {
  const before = copy(p), s = spend(p, C.DUEL.kind, 0, extra);
  return (await saveOrUndo(p, before, null)) ? s : null;
}
export const duelAsk = async (p, to, k) => duelAskBlock(p, to, k) ? null : duelNote(p, { role: "ask", to, pet: k });
export const duelDrop = (p, askId) => duelNote(p, { role: "drop", ask: askId });
export const duelPass = (p, ask, from) => duelNote(p, { role: "pass", ask: ask.id, from: from.name });
/* p accepts `ask` from `from` with pet k: the race is run and kept in p's file, with both
   pets as they are now, so every page replays the same race. Returns the record or null. */
export async function duelTake(p, from, ask, k, seed = Math.floor(Math.random() * 4294967296)) {
  if (duelTakeBlock(p, from, ask, k) || !asksFor(p.name).some(x => x.ask.id === ask.id)) return null;
  const mine = statsOf(p, k), theirs = statsOf(from, Number(ask.pet));                /* each side's dragon and crew (rev 1.62.0) */
  const st = raceStats(p, k, mine.st), vst = raceStats(from, Number(ask.pet), theirs.st), hue = hueOf(p, k), vhue = hueOf(from, Number(ask.pet));
  /* each side's tricks race too (rev 1.57.0); a 1v1 pays nothing and grows nothing */
  const tr = mine.tricks.filter(Boolean), vtr = theirs.tricks.filter(Boolean);
  const res = runRace([{ st: vst, tricks: vtr }, { st, tricks: tr }], seed), win = res.place[1] === 1;
  return duelNote(p, { role: "take", ask: ask.id, from: from.name, pet: k, vs: Number(ask.pet), st, vst, tr, vtr, hue, vhue, seed,
                       win, secs: Math.round(res.secs * 10) / 10, t: Date.now(), lead: C.DUEL.betLead });
}
/* The two lanes of a "take" record written by `taker`: the challenger first. */
export function duelField(take, taker) {
  const from = findParticipant(take.from);
  const tricks = t => Array.isArray(t) ? t.filter(x => C.TRICKS.some(y => y.key === x)) : [];
  return [{ kind: Number(take.vs), hue: Number(take.vhue) || 0, st: (take.vst || []).map(Number), tricks: tricks(take.vtr), who: take.from, tint: from ? from.color : "#888" },
          { kind: Number(take.pet), hue: Number(take.hue) || 0, st: (take.st || []).map(Number), tricks: tricks(take.tr), who: taker.name, tint: taker.color }];
}
const wholeTake = s => isDuel(s) && s.role === "take" && Array.isArray(s.st) && Array.isArray(s.vst) && s.st.length === 5 && s.vst.length === 5 && isFinite(Number(s.t));
/* When a 1v1 race's result may show, in ms. */
export const duelLead = s => Number(s.lead) > 0 ? Number(s.lead) : C.DUEL.lead;   /* rev 1.60.0: a race with a betting window keeps its own */
export const duelEnds = s => Number(s.t) + (duelLead(s) + (Number(s.secs) || 0) / C.RACE.rate) * 1000;
/* ---- 1v1 bets (rev 1.60.0) ---------------------------------------------------------------
   A bet is a "duelbet" spend in the bettor's own file: { take (the race's id), by (the accepter, whose
   file holds the race), on (lane: 0 the challenger, 1 the accepter), of (the backed pet's owner), pet, bet (shells), pay (what a win
   pays), won, ends (ms: when the result may show) }. The result is known when the race is taken, so the
   win is saved with the bet and kept out of sight until the race ends (reveal.js). */
export const betsClose = take => Number(take.t) + (duelLead(take) - C.DUEL.betClose) * 1000;
const oddsMemo = new Map();
/* The booker's odds for a 1v1: each lane's chance to win, from both pets' stats and tricks. */
export function duelOdds(take, taker) {
  let o = oddsMemo.get(take.id);
  if (!o) {
    o = raceOdds(duelField(take, taker), "odds|" + take.id, C.RACE.oddsRuns).win;
    if (oddsMemo.size > 40) oddsMemo.clear();
    oddsMemo.set(take.id, o);
  }
  return o;
}
/* What backing lane `on` with `stake` shells pays if it wins (0 = not offered). */
export const duelPay = (take, taker, on, stake) => racePay("shell", "win", duelOdds(take, taker)[on], stake);
export const duelBetOf = (p, takeId) => spendsBy(p, C.DUEL.betKind).find(s => s.take === takeId) || null;
/* Every bet on a race: [{ p, s }]. */
export function duelBets(takeId) {
  const out = [];
  for (const q of S.participants) for (const s of spendsBy(q, C.DUEL.betKind)) if (s.take === takeId) out.push({ p: q, s });
  return out;
}
export function duelBetBlock(p, take, taker, on, stake, now = Date.now()) {
  if (!take || !wholeTake(take)) return "No race to bet on.";
  if (!(Number(take.lead) > 0) || now >= betsClose(take)) return "Bets are closed.";
  if (duelBetOf(p, take.id)) return "One bet a race.";
  if (on !== 0 && on !== 1) return "Pick a pet.";
  if (!Number.isInteger(stake) || stake < 1 || stake > C.DUEL.betMax) return "Bet 1 to " + C.DUEL.betMax + " shells.";
  if (shellBalance(p) < stake) return "Not enough shells.";
  if (!duelPay(take, taker, on, stake)) return "The booker won't take that one.";
  return "";
}
export async function duelBet(p, take, taker, on, stake) {
  if (duelBetBlock(p, take, taker, on, stake)) return null;
  const pay = duelPay(take, taker, on, stake), winner = take.win ? 1 : 0;
  const before = copy(p), sp = spend(p, C.DUEL.betKind, 0, { take: take.id, by: taker.name, on, of: on ? taker.name : String(take.from), pet: on ? Number(take.pet) : Number(take.vs),
                                                            bet: stake, pay, won: on === winner ? pay : 0, ends: duelEnds(take) });
  return (await saveOrUndo(p, before, null)) ? sp : null;
}

/* ---- the complaints box (rev 1.62.0): who complained, never what ---------------------- */
export const gripesOn = (p, key) => spendsBy(p, C.GRIPE.kind).reduce((a, s) => a + (String(s.at).slice(0, 10) === key ? plays(s) : 0), 0);
/* Complaints per person over days from..to (inclusive): [{ p, n }], most first. */
export function whiners(from, to = from) {
  const out = [];
  for (const p of S.participants) {
    const n = spendsBy(p, C.GRIPE.kind).reduce((a, s) => { const d = String(s.at).slice(0, 10); return a + (d >= from && d <= to ? plays(s) : 0); }, 0);
    if (n) out.push({ p, n });
  }
  return out.sort((a, b) => b.n - a.n || (a.p.name < b.p.name ? -1 : 1));
}
export const gripeBlock = p => !p ? "Pick your glass to make it count." : gripesOn(p, todayKey()) >= C.GRIPE.perDay ? "That's plenty for one day." : "";
export async function fileGripe(p) {
  if (gripeBlock(p)) return null;
  const before = copy(p), sp = spend(p, C.GRIPE.kind, 0);
  return (await saveOrUndo(p, before, null)) ? sp : null;
}

/* ---- shells for a token (rev 1.60.0) ---------------------------------------------------- */
export const swapBlock = p => !p ? "Set your glass first." : shellBalance(p) < C.SWAP.shells ? "Needs " + C.SWAP.shells.toLocaleString() + " shells." : "";
/* ---- trades between players (rev 1.64.0; rules in trade.js) ---- */
/* "" when p may send `to` the amounts `send` {shells, tokens} asking `want` {shells, tokens} back
   (nothing wanted = a gift). */
export function tradeBlock(p, to, send, want) {
  if (!p) return "Pick your glass first.";
  const q = to && findParticipant(to);
  if (!q || q.name === p.name) return "Pick a player.";
  const T = C.TRADE, all = [send.shells, send.tokens, want.shells, want.tokens];
  if (all.some(v => !(Number.isInteger(v) && v >= 0))) return "Whole numbers only.";
  if (!send.shells && !send.tokens) return "Put something in to send.";
  if (send.shells > T.maxShells || want.shells > T.maxShells) return "Up to " + T.maxShells + " shells a side.";
  if (send.tokens > T.maxTokens || want.tokens > T.maxTokens) return "Up to " + T.maxTokens + " tokens a side.";
  if (sentOn(p, todayKey()) >= T.perDay) return "That's " + T.perDay + " trades today. Back tomorrow.";
  if (send.shells > shellBalance(p)) return "Not enough shells.";
  if (send.tokens > balance(p)) return "Not enough tokens.";
  return "";
}
export async function tradeSend(p, to, send, want) {
  if (tradeBlock(p, to, send, want)) return null;
  const offer = want.shells > 0 || want.tokens > 0, before = copy(p);
  const sp = spend(p, C.TRADE.kind, 0, Object.assign({ role: offer ? "offer" : "gift", to, shells: send.shells, tokens: send.tokens },
                                                      offer ? { askShells: want.shells, askTokens: want.tokens } : {}));
  return (await saveOrUndo(p, before, null)) ? sp : null;
}
/* "" when p may accept offer `id`. */
export function acceptBlock(p, id) {
  const o = findOffer(id), st = offerState(id);
  if (!p || !o || o.s.to !== p.name) return "That offer isn't for you.";
  if (!st || st.state !== "open") return st && st.state === "cancelled" ? "They took it back." : "That offer has closed.";
  if (whole(o.s.askShells) > shellBalance(p)) return "Not enough shells.";
  if (whole(o.s.askTokens) > balance(p)) return "Not enough tokens.";
  return "";
}
/* p answers offer `id`: accept or decline. */
export async function tradeReply(p, id, yes) {
  const o = findOffer(id);
  if (!o || (yes ? acceptBlock(p, id) : o.s.to !== p.name || offerState(id).state !== "open")) return null;
  const before = copy(p), sp = spend(p, C.TRADE.kind, 0, { role: yes ? "accept" : "decline", offer: id, from: o.from });
  return (await saveOrUndo(p, before, null)) ? sp : null;
}
/* p takes back its own open offer `id`. */
export async function tradeCancel(p, id) {
  const o = findOffer(id);
  if (!o || o.from !== p.name || offerState(id).state !== "open") return null;
  const before = copy(p), sp = spend(p, C.TRADE.kind, 0, { role: "cancel", offer: id });
  return (await saveOrUndo(p, before, null)) ? sp : null;
}

export async function swapShells(p) {
  if (swapBlock(p)) return null;
  const before = copy(p), sp = spend(p, C.SWAP.kind, 0, { shells: C.SWAP.shells, tokens: 1 });
  return (await saveOrUndo(p, before, null)) ? sp : null;
}
/* 1v1 races not finished yet on the clock: [{ take, p }]. */
export function duelsNow(now = Date.now()) {
  const out = [];
  for (const p of S.participants) for (const s of duelsOf(p)) if (wholeTake(s) && now < duelEnds(s) && now > Number(s.t) - 30000) out.push({ take: s, p });
  return out.sort((a, b) => a.take.t - b.take.t);
}
/* name's pet k in 1v1 races: { won, lost }, from everyone's records. */
export function duelRecord(name, k) {
  let won = 0, lost = 0;
  for (const p of S.participants) for (const s of duelsOf(p)) {
    if (s.role !== "take") continue;
    if (p.name === name && Number(s.pet) === k) { if (s.win) won++; else lost++; }
    else if (s.from === name && Number(s.vs) === k) { if (s.win) lost++; else won++; }
  }
  return { won, lost };
}

/* The chance a centre landing wins a chest holding `pot` (CHEST_RAMP: climbs past `from` tokens). */
export function chestChance(pot) {
  const R = C.CHEST_RAMP;
  return Math.min(R.max, C.CHEST_CHANCE + R.per * Math.max(0, pot - R.from));
}
/* The centre cup: the token goes into the chest; if the chest held anything, a
   chestChance roll wins all of it, this token included. */
async function chestPlay(p, d, rnd = Math.random, prior = copy(p)) {
  const before = chestTotal(), add = C.PLINKO_COST, odds = Math.round(chestChance(before) * 10000) / 10000;
  const won = before > 0 && rnd() < odds ? before + add : 0;
  const s = spend(p, "plinko", C.PLINKO_COST, { pet: C.PET_NO_PET, bin: C.CHEST, slot: d.slot, chest: { add, won, odds } });
  if (!(await saveOrUndo(p, prior, null))) return null;
  return { id: s.id, at: Date.now(), name: p.name, color: p.color, kind: C.PET_NO_PET, bin: C.CHEST, chest: { add, won, odds },
           pot: before + add - won, slot: d.slot, path: d.path };
}

/* Into the collection; a buried one leaves its grave and keeps its colour. */
function give(p, k, hue) {
  if (isGrave(p, k)) delete p.graves[String(k)];
  p.pets[String(k)] = hue;
}

/* ---- shards: repeats bring in pets --------------------------------------------- */
/* A repeat gives a shard of its rarity: a goal roll or reroll whose day log says
   n: 0, or a Plinko win already alive. "fuse" spends turn SHARD_FUSE of a rarity into
   1 of the next; "shard" spends bring in one pet. All of it comes from the day logs
   and spends, so it merges across PCs and an undone or rerolled roll takes its shard
   back. skip (reveal.js): { roll: leave out today's roll, ids: Plinko spends to leave out }. */
export const tierOf = k => penOf(k) > 0 ? petBinIndex(k) : -1;
export function shards(p, skip = {}) {
  const n = C.PET_BINS.map(() => 0), today = todayKey();
  for (const [key, r] of Object.entries(p.rollLog || {})) {
    if (!r || r.n !== 0 || !(Number(r.k) >= 0) || (skip.roll && key === today)) continue;
    const t = tierOf(Number(r.k));
    if (t >= 0) n[t]++;
  }
  for (const s of p.spends || []) {
    const t = Number(s.tier);
    if (isSum(s)) {                                                                       /* repeats and combines of a past day (rev 1.66.0) */
      if (Array.isArray(s.tiers)) s.tiers.forEach((v, i) => { if (s.kind === "plinko") n[i] += v; else if (i + 1 < n.length) { n[i] -= C.SHARD_FUSE * v; n[i + 1] += v; } });
      continue;
    }
    if (s.kind === "plinko" && !s.chest && !s.fresh && Number(s.pet) >= 0 && !(skip.ids && skip.ids.has(s.id))) {
      const u = tierOf(Number(s.pet));
      if (u >= 0) n[u]++;
    } else if (s.kind === "fuse" && t >= 0 && t < n.length - 1) { n[t] -= C.SHARD_FUSE; n[t + 1]++; }
    else if (s.kind === "shard" && t >= 0 && t < n.length) n[t] -= Number(s.cost) || 1;   /* 1 before rev 1.37.0 */
  }
  bankOf(p).shards.forEach((v, i) => { n[i] += v; });                                     /* admin gifts (rev 1.65.0) */
  return n;
}

export function fuseBlock(p, t) {
  if (!(t >= 0 && t < C.PET_BINS.length - 1)) return "Nothing above " + (C.PET_BINS[t] ? C.PET_BINS[t].name : "that") + ".";
  if (shards(p)[t] < C.SHARD_FUSE) return "Needs " + C.SHARD_FUSE + " " + C.PET_BINS[t].name + " shards.";
  return "";
}
/* SHARD_FUSE shards of rarity t become 1 of t + 1. Returns the new rarity or null. */
export async function fuse(p, t) {
  if (fuseBlock(p, t)) return null;
  const before = copy(p);
  spend(p, "fuse", C.SHARD_FUSE, { tier: t });
  return (await saveOrUndo(p, before, null)) ? t + 1 : null;
}

/* Shards of its rarity a pet costs to bring in: more for the later pens. */
export const shardCost = k => C.SHARD_COST[penOf(k)] || 1;
/* "a Rare shard" / "2 Rare shards" */
export const shardsText = (n, tier) => (n === 1 ? aAn(C.PET_BINS[tier].name) + " shard" : n + " " + C.PET_BINS[tier].name + " shards");
export function pickBlock(p, k) {
  if (penOf(k) === 0) return "Not in the pen.";
  if (penOf(k) === 2 && !pen2Open(p)) return "Opens with the second pen.";
  if (penOf(k) === 3 && !pen3Open(p)) return pen3Earned(p) ? PEN3_CLOSED : "Opens with the third pen.";
  if (has(p.pets, k)) return "Already alive.";
  const t = petBinIndex(k);
  if (shards(p)[t] < shardCost(k)) return "Needs " + shardsText(shardCost(k), t) + ".";
  return "";
}
/* shardCost shards of its rarity bring in a pet not alive; a buried one keeps its colour. */
export async function pickPet(p, k) {
  if (pickBlock(p, k)) return null;
  const before = copy(p), revived = isGrave(p, k), hue = revived ? Number(p.graves[String(k)]) : newHue(k);
  give(p, k, hue);
  wear(p, k);
  const reward = grantReward(p);
  spend(p, "shard", shardCost(k), { pet: k, tier: petBinIndex(k), revived });
  if (!(await saveOrUndo(p, before, null, null, revived ? [String(k)] : null))) return null;
  return { kind: k, hue, reward, revived };
}

/* Plinko drops of p this page must not show yet (wins, repeats and their shards, chest
   drops, shell drops): [{ id, pet, fresh, revived, was, chest, shell }].
   The result is saved before the ball falls, so a drop stays hidden until its ball
   lands here (landed ids), or for holdMs after it when this page never shows the ball. */
export function pendingDrops(p, inFlight, landed, now, holdMs) {
  const out = new Map(), cut = localStamp(new Date(now - holdMs - 60000));      /* older than this by its own stamp: not held, no date to parse */
  for (const s of spendsBy(p, "plinko").concat(spendsBy(p, C.SPLINKO_KIND))) {
    const shell = isSplinko(s);
    if (String(s.at) < cut || landed.has(s.id) || !(shell || s.fresh || s.chest || Number(s.pet) >= 0)) continue;
    const age = now - new Date(s.at).getTime();
    if (age > -5000 && age < holdMs) out.set(s.id, shell ? { id: s.id, pet: C.PET_NO_PET, shell: { bet: s.bet, won: s.won } } : s);   /* a few seconds of clock skew between PCs */
  }
  for (const ev of inFlight) {
    if (ev.name !== p.name || !(ev.fresh || ev.chest || ev.kind >= 0 || ev.shell) || landed.has(ev.id)) continue;
    out.set(ev.id, { id: ev.id, pet: ev.kind, fresh: ev.fresh, revived: ev.revived, was: ev.was, chest: ev.chest, shell: ev.shell });
  }
  return [...out.values()];
}

/* Today's and a given day's shop events, for the activity feed and the recap. */
/* One person's shop day in short, for the recap: what Plinko gave and cost (new pets,
   pets back from the grave, repeats, chest), pets bought (old) or brought in with
   shards, shards combined, the rerolls. */
export function shopDay(p, key) {
  const d = { drops: 0, spent: 0, fresh: [], revived: [], repeats: 0, empty: 0, chestIn: 0, chestWon: 0, buys: [], picks: [], fuses: [], rerolls: [], style: [], sDrops: 0, sBet: 0, sWon: 0, races: [] };
  for (const s of spendsOn(p, key)) {
    if (!notTokens(s)) d.spent += Number(s.cost) || 0;
    if (s.kind === "plinko" && isSum(s)) {
      d.drops += plays(s); d.empty += Number(s.empty) || 0; d.chestIn += Number((s.chest || {}).add) || 0;
      d.repeats += (s.tiers || []).reduce((a, v) => a + v, 0);
    } else if (s.kind === "plinko") {
      d.drops++;
      if (s.chest) { d.chestIn += Number(s.chest.add) || 0; d.chestWon += Number(s.chest.won) || 0; }
      else if (!(Number(s.pet) >= 0)) d.empty++;
      else if (s.revived) d.revived.push(Number(s.pet));
      else if (s.fresh) d.fresh.push(Number(s.pet));
      else d.repeats++;
    } else if (isSplinko(s)) { d.sDrops += plays(s); d.sBet += Number(s.bet) || 0; d.sWon += Number(s.won) || 0; }
    else if (isRace(s)) d.races.push(s);
    else if (s.kind === "buy") d.buys.push(s);
    else if (s.kind === "shard") d.picks.push(s);
    else if (s.kind === "fuse") for (let i = plays(s); i > 0; i--) d.fuses.push(s);
    else if (s.kind === "reroll") d.rerolls.push(s);
    else if (s.kind === "cosmetic" || s.kind === "paint") d.style.push(s);
  }
  return d;
}

/* ---- the Wet Street Exchange: the players' pets as stocks (rev 1.56.0; rules in market.js) ---- */
const wholeAmt = n => Number.isInteger(n) && n >= 1 && n <= C.MARKET.maxTrade;
/* List p's pet k, or take it off (shares already held can still be sold). */
export async function listPet(p, k, on = true) {
  if (on ? listBlock(p, k) : !isListed(p, k)) return null;
  const before = copy(p);
  const sp = spend(p, C.MARKET.kind, 0, { role: on ? "list" : "unlist", pet: k });
  return (await saveOrUndo(p, before, null)) ? sp : null;
}
/* "" when p may invest amt shells in the stock `key` now, else why not. */
export function buyBlock(p, key, amt) {
  const st = stockOf(key);
  if (!st) return "No such pet on the exchange.";
  if (st.owner === p.name) return "That's your own pet. You earn its kickbacks instead.";
  if (!st.listed) return "Its owner took it off the exchange. You can still sell.";
  if (!st.alive) return "Drowned. No buying until it's back.";
  if (!wholeAmt(amt)) return "Invest 1 to " + C.MARKET.maxTrade + " shells at a time.";
  if (shellBalance(p) < amt) return "Not enough shells.";
  return "";
}
/* "" when p may sell about amt shells' worth (0 = everything) of `key`, else why not. */
export function sellBlock(p, key, amt) {
  const h = holdings(p)[key];
  if (!h) return "You hold none.";
  const w = worth(h);
  if (amt && !wholeAmt(amt)) return "Sell a whole number of shells.";
  if (amt > w.cash) return "Your shares are worth " + w.cash + " right now.";
  if (!amt && w.cash < 1) return "Worth less than 1 shell right now.";
  return "";
}
const units9 = n => Math.round(n * 1e9) / 1e9;
/* The spend, or null when it was refused or did not save. */
export async function stockBuy(p, key, amt) {
  if (buyBlock(p, key, amt)) return null;
  const st = stockOf(key), before = copy(p), fee = Math.round(amt * C.MARKET.fee * 100) / 100, px = st.now.price;
  const sp = spend(p, C.MARKET.kind, 0, { role: "buy", owner: st.owner, pet: st.k, amt, fee, px, units: units9((amt - fee) / px) });
  return (await saveOrUndo(p, before, null)) ? sp : null;
}
export async function stockSell(p, key, amt = 0) {
  if (sellBlock(p, key, amt)) return null;
  const st = stockOf(key), h = holdings(p)[key], w = worth(h), before = copy(p), px = st.now.price;
  const all = !amt || amt >= w.cash, units = all ? h.units : Math.min(h.units, units9(amt / px));
  const sp = spend(p, C.MARKET.kind, 0, { role: "sell", owner: st.owner, pet: st.k, units, px, got: all ? w.cash : amt });
  return (await saveOrUndo(p, before, null)) ? sp : null;
}

/* ---- pet power ranking, for the recaps (rev 1.56.0) ------------------------------------ */
/* Every living pet that has raced, as it stood at the end of `day` (races after it left
   out): [{ p, k, power (average race stat), wins, races }], strongest first. */
export function petRanking(day) {
  const out = [];
  const laterDuels = [];                                  /* 1v1 wins after the day (they add a stat) */
  for (const q of S.participants) for (const s of spendsBy(q, C.DUEL.kind)) if (s.role === "take" && String(s.at).slice(0, 10) > day) laterDuels.push(s.id);
  for (const p of S.participants) {
    const later = new Set(laterDuels), kinds = new Set();
    for (const s of spendsBy(p, C.RACE_KIND)) {
      if (String(s.at).slice(0, 10) > day) later.add(s.id);
      else if (Number(s.pet) >= 0) kinds.add(Number(s.pet));
    }
    for (const s of spendsBy(p, C.TRAIN.kind)) if (String(s.at).slice(0, 10) > day) later.add(s.id);   /* training after the day */
    for (const k of kinds) {
      if (!has(p.pets, k) || isGrave(p, k) || !canRace(k)) continue;
      const st = statsOf(p, k, later);
      if (st.races) out.push({ p, k, power: rating(st.st), wins: st.wins, races: st.races });
    }
  }
  return out.sort((a, b) => (b.power - a.power) || (b.wins - a.wins) || (b.races - a.races) || (a.p.name < b.p.name ? -1 : 1));
}

/* ---- casino tallies, for the recaps and History (rev 1.50.3) ------------------------- */
/* p's casino on `key` (a day, or "" for every day): races with p's own pets (and how many
   they won), house races, shell Plinko drops, shell tosses (and right calls), blackjack hands (and wins), 1v1 races won and lost (the result lives in
   the accepter's file, so everyone's records are read), shells and tokens staked and paid
   back, and the biggest single payouts: bestShell / bestToken { won, day }. */
export function casinoOn(p, key = "") {
  const on = s => !key || String(s.at).slice(0, 10) === key;
  const c = { races: 0, raceWins: 0, house: 0, drops: 0, tosses: 0, tossWins: 0, hands: 0, handWins: 0, spins: 0, spinWins: 0, duelWins: 0, duelLosses: 0, shellIn: 0, shellBack: 0, tokenIn: 0, tokenBack: 0, bestShell: null, bestToken: null };
  const topOf = (s, cur) => isSum(s) ? top(Number(s.best) || 0, cur, s.bestAt) : top(Number(s.won) || 0, cur, s.at);   /* a past day's total keeps its best (rev 1.66.0) */
  const top = (won, cur, at) => { const k = cur === "token" ? "bestToken" : "bestShell"; if (won > 0 && (!c[k] || won > c[k].won)) c[k] = { won, day: String(at).slice(0, 10) }; };
  for (const s of spendsBy(p, C.RACE_KIND)) {
    if (!on(s)) continue;
    const bet = Number(s.bet) || 0, won = Number(s.won) || 0;
    if (s.house) c.house += plays(s); else { c.races++; if (Number(s.place) === 1) c.raceWins++; }
    if (s.cur === "token") { c.tokenIn += bet; c.tokenBack += won; } else { c.shellIn += bet; c.shellBack += won; }
    topOf(s, s.cur === "token" ? "token" : "shell");
  }
  for (const s of spendsBy(p, C.DUEL.betKind)) {                       /* 1v1 bets (rev 1.60.0) */
    if (!on(s)) continue;
    c.shellIn += Number(s.bet) || 0; c.shellBack += Number(s.won) || 0;
    topOf(s, "shell");
  }
  for (const s of spendsBy(p, C.SPLINKO_KIND)) {
    if (!on(s)) continue;
    c.drops += plays(s); c.shellIn += Number(s.bet) || 0; c.shellBack += Number(s.won) || 0;
    topOf(s, "shell");
  }
  for (const s of spendsBy(p, C.TOSS.kind)) {
    if (!on(s)) continue;
    const won = Number(s.won) || 0;
    c.tosses += plays(s); c.tossWins += isSum(s) ? Number(s.wins) || 0 : won ? 1 : 0;
    c.shellIn += Number(s.bet) || 0; c.shellBack += won;
    topOf(s, "shell");
  }
  for (const s of spendsBy(p, C.BJ.kind)) {
    if (!on(s)) continue;
    const won = Number(s.won) || 0;
    if (isSum(s)) { c.hands += plays(s); c.handWins += Number(s.wins) || 0; }
    else if (s.role === "deal") c.hands++;
    else if (s.res === "bj" || s.res === "win" || s.res === "five") c.handWins++;
    c.shellIn += Number(s.bet) || 0; c.shellBack += won;
    topOf(s, "shell");
  }
  for (const s of spendsBy(p, C.SLOT.kind)) {                           /* pet slots (rev 1.66.0) */
    if (!on(s)) continue;
    c.spins += plays(s); c.spinWins += isSum(s) ? Number(s.wins) || 0 : Number(s.won) > Number(s.bet) ? 1 : 0;
    c.shellIn += Number(s.bet) || 0; c.shellBack += Number(s.won) || 0;
    topOf(s, "shell");
  }
  for (const q of S.participants) for (const s of spendsBy(q, C.DUEL.kind)) {
    if (s.role !== "take" || !on(s)) continue;
    if (q.name === p.name) { if (s.win) c.duelWins++; else c.duelLosses++; }
    else if (s.from === p.name) { if (s.win) c.duelLosses++; else c.duelWins++; }
  }
  c.any = c.races + c.house + c.drops + c.tosses + c.hands + c.spins + c.duelWins + c.duelLosses > 0;
  return c;
}
/* Adds casino tallies b into a. */
export function addCasino(a, b) {
  for (const k of ["races", "raceWins", "house", "drops", "tosses", "tossWins", "hands", "handWins", "spins", "spinWins", "duelWins", "duelLosses", "shellIn", "shellBack", "tokenIn", "tokenBack"]) a[k] += b[k];
  for (const k of ["bestShell", "bestToken"]) if (b[k] && (!a[k] || b[k].won > a[k].won)) a[k] = b[k];
  a.any = a.any || b.any;
  return a;
}

export function spendsOn(p, key) { return (p.spends || []).filter(s => String(s.at).slice(0, 10) === key); }

/* ---- cosmetics --------------------------------------------------------------- */
/* Owned items are "cosmetic" spends, so they merge like every other spend and can
   never be bought twice by two windows at once without both being counted. What is
   worn is p.look ({ slot: key }), kept only while the item is owned. */
export const ownsCosmetic = (p, id) => COSMETICS[id] && COSMETICS[id].dragon ? false             /* the dragon's theme: not a shop item; the page puts it on (rev 1.56.0) */
  : spendsBy(p, "cosmetic").some(s => s.item === id);

export function cosmeticBlock(p, id) {
  const it = COSMETICS[id];
  if (!it) return "Not for sale.";
  if (ownsCosmetic(p, id)) return "Owned.";
  if (it.dragon) return "Not in the shop.";
  if (shellBalance(p) < it.price) return "Needs " + it.price + " shells.";
  return "";
}

/* Bought items go straight on. */
export async function buyCosmetic(p, id) {
  if (cosmeticBlock(p, id)) return null;
  const it = COSMETICS[id], before = copy(p);
  spend(p, "cosmetic", it.price, { item: id });
  p.look = Object.assign({}, p.look, { [it.slot]: it.key });
  if (!(await saveOrUndo(p, before, null))) return null;
  return it;
}

/* Put an owned item on, or take its slot off (on = false). */
export async function wearCosmetic(p, id, on) {
  const it = COSMETICS[id];
  if (!it || (on && !ownsCosmetic(p, id))) return false;
  const before = copy(p), look = Object.assign({}, p.look);
  if (on) look[it.slot] = it.key; else if (look[it.slot] === it.key) delete look[it.slot];
  p.look = look;
  return saveOrUndo(p, before, null);
}

/* The hat p's pets wear when no other hat is on: a personal hat from Settings, else one
   bought in the Hat shop, only when this page can draw it; "" for none. */
export function hatOf(p) {
  if (!p) return "";
  const bought = lookOf(p).hat ? "hat:" + lookOf(p).hat : "";
  return [(S.settings.hats || {})[p.name], bought].find(k => k && petHats[k]) || "";
}

/* What p's glass shows: worn and owned only. */
export function lookOf(p) {
  const out = {}, look = (p && p.look) || {};
  for (const { key } of SLOTS) if (look[key] && ownsCosmetic(p, key + ":" + look[key])) out[key] = look[key];
  return out;
}

/* Recolour: a pet you have alive takes a new hue, for live.paint shells. The latest "paint"
   spend for a kind wins over the hue it was caught with (pets.js hueOf). */
export function paintBlock(p, k) {
  if (!has(p.pets, k)) return "Only a pet you have alive.";
  if (shellBalance(p) < live.paint) return "Needs " + live.paint + " shell" + (live.paint === 1 ? "" : "s") + ".";
  return "";
}
export async function paintPet(p, k, hue) {
  if (paintBlock(p, k)) return null;
  const before = copy(p), h = ((Math.round(Number(hue)) % 360) + 360) % 360;
  spend(p, "paint", live.paint, { pet: k, hue: h });
  if (!(await saveOrUndo(p, before, null))) return null;
  return h;
}

/* ---- shells: earned by pouring ----------------------------------------------- */
/* Each day with a pour (from SHELLS_SINCE) pays the length of the run of pour days in
   a row it ends, up to SHELL_MAX: 1, 2, 3, 4, 5, 5, ... A weekday without one starts the
   run again at 1; weekend days (SHELL_FREE_DAYS) without one are passed over. Taken from
   the entries, so it merges and undoes like the water itself. */
const freeDay = k => C.SHELL_FREE_DAYS.includes(parseKey(k).getDay());
/* Every day after a and before b is a free day, so a run on a carries on to b. */
function joins(a, b) {
  for (let k = shiftKey(a, 1); k < b; k = shiftKey(k, 1)) if (!freeDay(k)) return false;
  return true;
}
export function shellRuns(p) { return runs(p); }
function runs(p) {
  const days = [...new Set((p.entries || []).filter(e => Number(e.oz) > 0 && e.date >= C.SHELLS_SINCE).map(e => e.date))].sort(), out = {};
  let run = 0, prev = "";
  for (const d of days) { run = prev && joins(prev, d) ? run + 1 : 1; out[d] = run; prev = d; }
  return out;
}
export const shellAward = run => Math.min(C.SHELL_MAX, Math.max(1, run));
export const shellsEarned = kept("shells", p => Object.values(runs(p)).reduce((a, r) => a + shellAward(r), 0) + hydrationEarned(p).shells + monsterEarned(p).shells + winShells(p) + splinkoWon(p) + tossWon(p) + bjWon(p) + slotWon(p) + raceWon(p, "shell") + duelBetWon(p) + hoardTotal(p).shells + stockBack(p) + kickbacksOf(p) + bankOf(p).shells + tradeFlow(p).shells);
/* Shells won on 1v1 bets (rev 1.60.0; stakes are in shellsSpent). */
export const duelBetWon = p => spendsBy(p, C.DUEL.betKind).reduce((a, s) => a + (Number(s.won) || 0), 0);
/* Shells won back on shell Plinko (the stakes are in shellsSpent). */
export const splinkoWon = p => spendsBy(p, C.SPLINKO_KIND).reduce((a, s) => a + (Number(s.won) || 0), 0);
/* Day wins pay WIN_SHELLS, split between that day's winners (model.dayWinners). */
export const winShare = n => n ? Math.ceil(C.WIN_SHELLS / n) : 0;
export function winShells(p) {
  const days = new Set((p.entries || []).filter(e => Number(e.oz) > 0 && e.date >= C.SHELLS_SINCE).map(e => e.date));
  let n = 0;
  for (const d of days) { const w = dayWinners(d); if (w.includes(p.name)) n += winShare(w.length); }
  return n;
}
export const shellsSpent = p => (p.spends || []).reduce((a, s) => a + (isShell(s) ? Number(s.cost) || 0 : shellGame(s) ? Number(s.bet) || 0 : isTrainy(s) || isSwap(s) ? Number(s.shells) || 0 : 0), 0) + stockSpent(p);
export const shellBalance = p => shellsEarned(p) - shellsSpent(p);
/* The run of pour days in a row up to today (or the last pour day before it, across
   any weekend days without a pour, before today's first pour). */
export function shellRun(p, key = todayKey()) {
  const r = runs(p);
  let k = shiftKey(key, -1);
  while (!r[k] && freeDay(k)) k = shiftKey(k, -1);
  return r[key] || r[k] || 0;
}
export const pouredOn = (p, key = todayKey()) => (p.entries || []).some(e => e.date === key && Number(e.oz) > 0);
