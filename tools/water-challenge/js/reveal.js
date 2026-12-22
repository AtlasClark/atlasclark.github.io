/* Plinko results are drawn and saved when the token drops (so a closed tab can't
   lose them); the board only shows the fall. Until a ball lands on this page, its
   result stays hidden everywhere: the shard counts and pet grid, the glass, the Pets
   tab, the activity list, balances and the Community Chest. A drop seen only in the data
   (made on another PC) is hidden until its live replay lands here, or for HOLD_MS. */

import * as C from "./config.js";
import { S, petEventTimes } from "./model.js";
import { todayKey, localStamp, spendsBy } from "./util.js";
import { petKindFor } from "./store.js";
import { pendingDrops, balance, chestRaw, shards, shellBalance, duelEnds } from "./shop.js";
import { hoardOf } from "./dragon.js";

export const HOLD_MS = C.LIVE_SHOW_MS + 3000;
/* Races work the same way: saved when they start, shown when they finish. A race is held
   until its finish on this page (raceDone), or for RACE_HOLD_MS on a page not showing it. */
export const RACE_HOLD_MS = 26000;
export const raceDone = new Set();               /* race and toss ids shown to the end on this page */
/* A shell toss (rev 1.51.0) is held the same way, until it lands here or for TOSS_HOLD_MS. */
export const TOSS_HOLD_MS = 6000;
/* A blackjack hand's end (rev 1.52.0) waits for the dealer's cards to be shown here. */
export const BJ_HOLD_MS = 12000;
/* A slots spin (rev 1.66.0) waits for its reels. */
export const SLOT_HOLD_MS = 5000;
export function racesHeld(p, now = Date.now()) {
  const cut = localStamp(new Date(now - RACE_HOLD_MS - 60000)), out = [];     /* stamps before this are past any hold: no date to parse */
  for (const [kind, hold] of [[C.RACE_KIND, RACE_HOLD_MS], [C.TOSS.kind, TOSS_HOLD_MS], [C.BJ.kind, BJ_HOLD_MS], [C.SLOT.kind, SLOT_HOLD_MS]]) {
    const list = spendsBy(p, kind);
    for (let i = list.length - 1; i >= 0; i--) {                               /* newest first; stop at the first old one */
      const s = list[i];
      if (String(s.at) < cut) break;
      if (raceDone.has(s.id) || (s.kind === C.BJ.kind && s.role === "deal")) continue;   /* a deal's stake shows at once */
      const age = now - new Date(s.at).getTime();
      if (age > -5000 && age < hold) out.push(s);
    }
  }
  /* 1v1 bets (rev 1.60.0): held until their race ends (`ends`), or it finished on this page (raceDone has the race) */
  const bets = spendsBy(p, C.DUEL.betKind), bcut = localStamp(new Date(now - (C.DUEL.betLead + 120) * 1000));
  for (let i = bets.length - 1; i >= 0; i--) {
    const s = bets[i];
    if (String(s.at) < bcut) break;
    if (!raceDone.has(s.take) && now < Number(s.ends)) out.push(s);
  }
  return out;
}
const heldWon = (p, cur) => racesHeld(p).reduce((a, s) => a + ((s.cur || "shell") === cur ? Number(s.won) || 0 : 0), 0);   /* a toss has no cur: shells */
export const landed = new Set();                  /* drop ids whose ball landed on this page */
let flying = () => [];                            /* set by shopui: events still falling on the board */
export function setFlying(fn) { flying = fn; }

export function pending(p) { return pendingDrops(p, flying(), landed, Date.now(), HOLD_MS); }
export const anyPending = () => S.participants.some(p => pending(p).length);

/* Goal rolls work the same way: the roll is saved when the pour crosses the goal, and
   the unlock card reveals it. Until that card closes on this page, the roll stays out
   of the activity list (with the reroll line), the status line, the shop's reroll box
   and the Pets tab. A roll seen only in the data
   (rolled on another PC) waits for its card from the live channel, or HOLD_MS after
   the pour that made it. */
const rollCards = new Map();                      /* name|day -> "waiting" | "shown" */
const rollKey = name => name + "|" + todayKey();
export function rollCardQueued(name) { rollCards.set(rollKey(name), "waiting"); }     /* a reroll hides it again */
export function rollCardDone(name) { rollCards.set(rollKey(name), "shown"); }

/* ms the roll stays hidden: 0 = shown, Infinity = until its card closes. */
export function rollHoldLeft(p, now = Date.now()) {
  const key = todayKey();
  if (p.petRollDay !== key || !(Number(p.rollKind) >= 0)) return 0;
  const st = rollCards.get(rollKey(p.name));
  if (st) return st === "waiting" ? Infinity : 0;
  const at = new Date(petEventTimes(p, key).roll || 0).getTime();
  return at > 0 ? Math.max(0, at + HOLD_MS - now) : 0;
}

/* Pen pets won but not yet shown: kind -> was it buried. */
export function hiddenPets(p) {
  const m = new Map();
  for (const d of pending(p)) if (d.fresh && d.pet >= 0) m.set(d.pet, !!d.revived);
  if (p.rollWasNew && rollHoldLeft(p)) m.set(Number(p.rollKind), false);
  return m;
}

/* The pet worn before the first hidden win. */
export function shownKind(p) {
  const d = pending(p).find(x => x.fresh && x.was !== undefined && x.was !== null);
  return d ? Number(d.was) : petKindFor(p);
}

/* A dragon's hoard (rev 1.53.0) waits with its card, like the roll that brought it. */
function heldHoard(p) {
  const key = todayKey();
  if (p.petRollDay !== key || Number(p.rollKind) !== C.MYSTERY_KIND || key < C.DRAGON.since || !rollHoldLeft(p)) return { tokens: 0, shells: 0 };
  return hoardOf(p.name, key);
}

export function shownBalance(p) {
  return balance(p) - pending(p).reduce((a, d) => a + (d.chest ? Number(d.chest.won) || 0 : 0), 0) - heldWon(p, "token") - heldHoard(p).tokens;
}

/* Shells as this page may show them: a shell drop's stake is gone at once, its win waits for the ball. */
export function shownShells(p) {
  return shellBalance(p) - pending(p).reduce((a, d) => a + (d.shell ? Number(d.shell.won) || 0 : 0), 0) - heldWon(p, "shell") - heldHoard(p).shells;
}

/* Shards as this page may show them: no repeat still falling or still on its card. */
export function shownShards(p) {
  return shards(p, { roll: rollHoldLeft(p) > 0, ids: new Set(pending(p).map(d => d.id)) });
}

export function shownChest() {
  let t = chestRaw();
  for (const p of S.participants) for (const d of pending(p)) if (d.chest) t += (Number(d.chest.won) || 0) - (Number(d.chest.add) || 0);
  return Math.max(0, t);
}

/* A 1v1 race is kept back until its finish on the clock. */
const duelsHeld = p => spendsBy(p, C.DUEL.kind).filter(s => s.role === "take" && Date.now() < duelEnds(s));
/* Something on this page is waiting for its moment (a ball, a card, a race, a spin): the
   page must be drawn again when it comes. */
export const anyHeld = () => S.participants.some(p => pending(p).length || racesHeld(p).length || duelsHeld(p).length || rollHoldLeft(p) > 0);
export const hiddenIds = p => new Set(pending(p).map(d => d.id).concat(racesHeld(p).map(s => s.id), duelsHeld(p).map(s => s.id)));
