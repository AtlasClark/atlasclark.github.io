/* Pet rules: the seeded daily roll, drowning past the cap, take-backs on undo,
   equipping, the full-pen reward and the one that is not in the pen.
   The RNG arithmetic must stay plain IEEE doubles, so every machine reaches the
   same pet for the same person on the same day (a test pins sample draws). */

import * as C from "./config.js";
import { S, metGoal, personalGoal, findParticipant, totalOn, pastCap, isActive } from "./model.js";
import { saveParticipant, petKindFor } from "./store.js";
import { todayKey, has, bus, spendsBy } from "./util.js";
import { holdsDragon, dragonArrival, dragonLeaveDay, dragonSafeUntil, dragonStart, hoardOf } from "./dragon.js";

export { petKindFor };

export const isGrave = (p, k) => has(p.graves, k);
export const gravesOf = p => p.graves ? Object.keys(p.graves).length : 0;
export const graveLine = k => C.GRAVE_LINES[k % C.GRAVE_LINES.length];
export const petLabel = k => k === C.JOKE_KIND ? "..." : C.PET_NAMES[k];
export function petName(k) {
  if (k === C.PET_NO_PET || k === undefined || k === null || !(k >= 0)) return "nothing";
  return k === C.JOKE_KIND ? "..." : (C.PET_NAMES[k] || "?");
}

export function hashHue(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h;
}

/* A pet's hue: a recolour bought in the shop (the latest "paint" spend for it) wins
   over the hue it was caught with, alive or buried. */
export function hueOf(p, k) {
  let h = null, at = "";
  for (const s of spendsBy(p, "paint")) if (Number(s.pet) === k && String(s.at) >= at) { h = Number(s.hue); at = String(s.at); }
  if (h !== null && isFinite(h)) return h;
  if (has(p.pets, k)) return Number(p.pets[String(k)]);
  if (has(p.graves, k)) return Number(p.graves[String(k)]);
  return hashHue(p.name + k);
}

/* A goal roll's odds, in %, to one decimal and summing to exactly 100: the dragon's
   draw comes first, then each rarity by its weight among the rest. These are the full
   odds; a rarity with nothing left to give hands its share to the others. */
export function rollOdds() {
  const total = C.PET_BINS.reduce((a, b) => a + b.weight, 0);
  const raw = [...C.PET_BINS.map(b => (1 - C.MYSTERY_CHANCE) * b.weight / total), C.MYSTERY_CHANCE].map(v => v * 1000);
  const out = raw.map(Math.floor);
  let left = 1000 - out.reduce((a, b) => a + b, 0);                    /* largest remainders take the rounding */
  for (const i of raw.map((v, i) => i).sort((a, b) => (raw[b] - out[b]) - (raw[a] - out[a]))) { if (left-- <= 0) break; out[i]++; }
  return { bins: out.slice(0, -1).map(v => v / 10), dragon: out[out.length - 1] / 10 };
}

/* ---- the three pens ---- */
export const penOf = k => { for (let n = 1; n < C.PEN_STARTS.length; n++) if (k >= C.PEN_STARTS[n] && k < C.PEN_STARTS[n] + C.PET_COUNT) return n; return 0; };
export const penKinds = pen => Array.from({ length: C.PET_COUNT }, (_, i) => C.PEN_STARTS[pen] + i);
export const binsFor = pen => pen === 3 ? C.PEN3_BINS : pen === 2 ? C.PEN2_BINS : C.PET_BINS;
/* Open for good once earned. */
export const pen2Open = p => !!(p && p.pen2);
export const PEN3_CLOSED = "The third pen is closed until all " + (2 * C.PET_COUNT) + " pets of the first two pens are alive.";
/* The third pen, once earned (p.pen3 = the day it first opened), is open only while all
   50 pets of the first two pens are alive (rev 1.37.10, user decision): lose one and it
   closes. Its pets stay, out of reach (not worn, not drowned, none rolled or brought in),
   until the 50 are whole again. */
export const pen3Earned = p => !!(p && p.pen2 && p.pen3);
export const pen3Open = p => pen3Earned(p) && penAlive(p, 1) >= C.PET_COUNT && penAlive(p, 2) >= C.PET_COUNT;
/* The pens a person can see, in order. */
export const pensOf = p => pen3Open(p) ? [1, 2, 3] : pen2Open(p) ? [1, 2] : [1];
/* The pen new pets come from: the newest one open. */
export const rollPen = p => pensOf(p).at(-1);
export const penAlive = (p, pen) => penKinds(pen).filter(k => has(p.pets, k)).length;
export const penBuried = (p, pen) => penKinds(pen).filter(k => isGrave(p, k)).length;
const baseKind = k => { const n = penOf(k); return n > 1 ? k - C.PEN_STARTS[n] : k; };

export function petRarityOf(kind) {
  for (const b of C.PET_BINS) if (b.kinds.includes(baseKind(kind))) return b;
  return C.PET_BINS[0];
}
export function petBinIndex(kind) {
  const i = C.PET_BINS.findIndex(b => b.kinds.includes(baseKind(kind)));
  return i < 0 ? 0 : i;
}
export function petGridOrder(pen = 1) {
  const order = [];
  for (const b of binsFor(pen)) order.push(...b.kinds);
  return order;
}

/* Full-pen rewards (C.PEN_REWARDS): the Homunculus needs all 25 first-pen pets alive,
   the Automaton all 25 of the second pen. syncRewards takes one away when a pet of its
   pen is lost and gives it back when the 25 are alive again. */
export const penComplete = (p, pen = 1) => penAlive(p, pen) >= C.PET_COUNT;
export const penFound = (p, pen = 1) => penAlive(p, pen);
/* The pen whose reward kind k is, else 0. */
export const rewardPen = k => Math.max(0, C.PEN_REWARDS.findIndex(r => r && r.kind === k));
export const isReward = k => rewardPen(k) > 0;

/* Gives every reward now earned and not held; returns the newest one's kind, else null. */
export function grantReward(p) {
  let got = null;
  for (let pen = 1; pen < C.PEN_REWARDS.length; pen++) {
    const r = C.PEN_REWARDS[pen];
    if (!penComplete(p, pen) || has(p.pets, r.kind)) continue;
    if (!p.pets) p.pets = {};
    p.pets[String(r.kind)] = r.hue;
    if (petKindFor(p) !== C.MYSTERY_KIND) p.equippedPet = r.kind;
    got = r.kind;
  }
  return got;
}

/* What a bin can give a roll: any species not buried, owned or not (a repeat gives a
   shard, shop.js). */
export function binPool(b, p) {
  return b.kinds.filter(k => !(p && isGrave(p, k)));
}

function dropLast(pool, last) {
  if (last === undefined || last === null || last < 0 || pool.length < 2) return pool;
  const out = pool.filter(k => k !== last);
  return out.length ? out : pool;
}

/* Seeded on person and date: the same pet comes up however often the goal is
   crossed, undone and crossed again, and on every machine. */
export function dayRng(name, key) {
  let h = 5381;
  const str = String(name) + "|" + String(key) + "|pet";
  for (let i = 0; i < str.length; i++) h = (h * 33 + str.charCodeAt(i)) % 2147483647;
  return function () {
    h = (h * 1103515245 + 12345) % 2147483647;
    return h / 2147483647;
  };
}

function rollPetKind(p, rnd) {
  const avail = [];
  let totalW = 0;
  const last = (p && p.lastRoll !== undefined && p.lastRoll !== null) ? Number(p.lastRoll) : C.PET_NO_PET;
  for (const b of binsFor(rollPen(p))) {
    const pool = binPool(b, p);
    if (pool.length) { avail.push({ w: b.weight, pool }); totalW += b.weight; }
  }
  if (!avail.length) return C.PET_NO_PET;
  let r = rnd() * totalW;
  for (const a of avail) {
    if (r < a.w) { const pool = dropLast(a.pool, last); return pool[Math.floor(rnd() * pool.length)]; }
    r -= a.w;
  }
  return dropLast(avail[avail.length - 1].pool, last)[0];
}

/* The day's roll is seeded on the date; once someone pays for a reroll, the
   day's pet is the rerolled one, so a later undo-and-redo gives it back. */
export function rollSeed(p, key) { return p.rerollDay === key ? key + "#reroll" : key; }

/* Read-only preview of today's roll; consumes draws in the same order. */
export function todaysPet(p) {
  const rnd = dayRng(p.name, rollSeed(p, todayKey()));
  if (rnd() < C.MYSTERY_CHANCE) return C.MYSTERY_KIND;
  return rollPetKind(p, rnd);
}

function petsList(p) {
  return Object.keys(p.pets || {}).map(Number).sort((a, b) => a - b);
}
const drownable = (p, k) => penOf(k) > 0 && (penOf(k) < 3 || pen3Open(p));

/* Same victim on every machine: a hash of name and date, not Math.random. Any pen
   pet may go, rarer ones more likely (DROWN_WEIGHTS by rarity); a closed third pen's
   pets are out of reach. */
export function pickVictim(p, day = todayKey()) {
  const list = petsList(p).filter(k => drownable(p, k));
  if (!list.length) return C.PET_NO_PET;
  const w = list.map(k => C.DROWN_WEIGHTS[petBinIndex(k)] || 1), sum = w.reduce((a, b) => a + b, 0);
  let at = dayRng(p.name, day + "|drown")() * sum;
  for (let i = 0; i < list.length; i++) if ((at -= w[i]) < 0) return list[i];
  return list[list.length - 1];
}

/* ---- events (each one saves; callers run inside serial()) --------------- */
async function undoRoll(p) {
  const k = Number(p.rollKind), wasNew = !!p.rollWasNew;
  let drop = null;
  if (p.petRollDay !== todayKey()) return false;
  if (!(k >= 0)) return false;                 /* stamped by an older build: leave alone */
  if (wasNew && has(p.pets, k)) {
    delete p.pets[String(k)];
    drop = [String(k)];
    if (petKindFor(p) === k) p.equippedPet = C.PET_NO_PET;
  }
  p.petRollDay = "";
  p.rollKind = C.PET_NO_PET;
  p.rollWasNew = false;
  p.lastRoll = (p.prevRoll === undefined) ? C.PET_NO_PET : p.prevRoll;
  logDay(p, "rollLog", todayKey(), { k: C.PET_NO_PET, n: 0 });
  if (!(await saveParticipant(p, null, drop, null, true))) return false;
  bus.msg(p.name + " dropped back under the goal. Roll reset.", false);
  return true;
}

async function revivePet(p) {
  const k = Number(p.deadKind);
  if (p.graveDay !== todayKey() || !(k >= 0) || !has(p.graves, k)) return false;
  const hue = Number(p.graves[String(k)]);
  delete p.graves[String(k)];
  if (!p.pets) p.pets = {};
  p.pets[String(k)] = hue;
  p.graveDay = "";
  p.deadKind = C.PET_NO_PET;
  if (petKindFor(p) === k || petKindFor(p) === C.PET_NO_PET) p.equippedPet = k;
  logDay(p, "graveLog", todayKey(), C.PET_NO_PET);
  if (!(await saveParticipant(p, null, null, [String(k)]))) return false;
  bus.msg(p.name + " is back under the cap. The " + petLabel(k) + " made it after all.", true);
  return true;
}

/* Per-day logs. They let the recap name each
   day's roll and drowning after newer days have replaced petRollDay and graveDay. */
export function logDay(p, log, key, value) {
  if (!p[log] || typeof p[log] !== "object") p[log] = {};
  p[log][key] = value;
}

/* One roll, applied to p in memory: the draws, in a fixed order, from rnd. Shared by
   the daily roll and the paid reroll. Returns what happened, for announce(). */
export function applyRoll(p, rnd, key) {
  if (!p.pets) p.pets = {};
  if (rnd() < C.MYSTERY_CHANCE) {
    p.pets[String(C.MYSTERY_KIND)] = 0;
    p.equippedPet = C.MYSTERY_KIND;
    p.prevRoll = (p.lastRoll === undefined) ? C.PET_NO_PET : p.lastRoll;
    p.rollKind = C.MYSTERY_KIND;
    p.rollWasNew = true;
    p.petRollDay = key;
    logDay(p, "rollLog", key, { k: C.MYSTERY_KIND, n: 1 });
    return { kind: C.MYSTERY_KIND, hue: 0, fresh: true, mystery: true };
  }
  const k = rollPetKind(p, rnd);
  if (k === C.PET_NO_PET) { p.petRollDay = key; return { kind: C.PET_NO_PET }; }
  const hue = (k === C.JOKE_KIND) ? 28 : Math.floor(rnd() * 360);
  const dup = has(p.pets, k);
  if (!dup) p.pets[String(k)] = hue;
  if (petKindFor(p) !== C.MYSTERY_KIND) p.equippedPet = k;   /* never throw off a worn dragon */
  p.prevRoll = (p.lastRoll === undefined) ? C.PET_NO_PET : p.lastRoll;
  p.lastRoll = k;
  p.rollKind = k;
  p.rollWasNew = !dup;
  p.petRollDay = key;
  logDay(p, "rollLog", key, { k, n: dup ? 0 : 1 });
  return { kind: k, hue: Number(p.pets[String(k)]), fresh: !dup, reward: grantReward(p) };
}

/* Status line and unlock card for a roll that has been saved. */
export function announce(p, res, how) {
  const k = res.kind, verb = how || "";
  /* msg is shown when the card closes, so the status line can't give the pet away */
  if (k === C.PET_NO_PET) {
    bus.msg(p.name + " has buried every pet there is. There is nothing left to find.", false);
  } else if (res.mystery) {
    const h = hoardOf(p.name, todayKey()), lv = dragonStart(p.name, todayKey()).level;
    bus.unlock({ name: p.name, kind: C.MYSTERY_KIND, hue: 0, fresh: true, equipped: true,
                 msg: "A dragon chose " + p.name + verb + ". It brought its hoard: +" + h.tokens + " token" + (h.tokens === 1 ? "" : "s") +
                      " and +" + h.shells + " shells. Level " + lv + ". It stays a while, then leaves when it likes." });
  } else if (res.reward != null) {
    bus.unlock({ name: p.name, kind: res.reward, hue: C.PEN_REWARDS[rewardPen(res.reward)].hue, fresh: true, rolled: k,
                 equipped: petKindFor(p) === res.reward, msg: rewardMsg(p.name, res.reward) });
  } else {
    bus.unlock({ name: p.name, kind: k, hue: res.hue, fresh: res.fresh, equipped: petKindFor(p) === k,
                 msg: p.name + verb + (res.fresh ? " unlocked the " : " rolled another ") + petLabel(k) +
                      " (" + petRarityOf(k).name + ")" + (res.fresh ? "!" : ": +1 " + petRarityOf(k).name + " shard.") });
  }
}

async function maybeRollPet(p) {
  const key = todayKey();
  if (p.petRollDay === key) return false;
  if (holdsDragon(p)) {                       /* the dragon guards the pen: no roll; the goal's token still counts */
    p.petRollDay = key; p.rollKind = C.PET_NO_PET; p.rollWasNew = false;
    if (await saveParticipant(p, null)) bus.msg("The dragon guards " + p.name + "'s pen. No new pet while it stays.", true);
    return true;
  }
  const res = applyRoll(p, dayRng(p.name, rollSeed(p, key)), key);
  if (await saveParticipant(p, null)) announce(p, res);
  return true;
}

/* One drowning a day: any drowning today blocks the next (graveDay). The full-pen reward is not drowned itself: the water
   takes a pen pet, which breaks the set instead. */
async function killPet(p) {
  if (p.graveDay === todayKey()) return null;
  /* The water picks (pickVictim); the dragon can't drown (rev 1.53.0), worn or not. */
  const k = pickVictim(p), byLot = true;
  if (k < 0 || !has(p.pets, k)) return null;
  const hue = Number(p.pets[String(k)]);
  delete p.pets[String(k)];
  logDay(p, "graveLog", todayKey(), k);
  if (!p.graves) p.graves = {};
  p.graves[String(k)] = hue;
  p.graveDay = todayKey();
  p.deadKind = k;
  if (!(await saveParticipant(p, null, [String(k)]))) return null;
  bus.msg(p.name + " drowned " + (byLot ? "the " : "their ") + petLabel(k) +
          (byLot ? ". Randomly selected." : ". Gone for good."), false);
  return { kind: k, hue };
}

/* "Ada has all 25. The pen made something new." / "... of the second pen. ... built ..." */
export function rewardMsg(name, k) {
  const pen = rewardPen(k);
  return name + " has all " + C.PET_COUNT + (pen > 1 ? " of the " + C.PEN_LABELS[pen].toLowerCase() : "") +
         ". The pen " + C.PEN_REWARDS[pen].verb + " something new.";
}

/* Each full-pen reward follows its pen. Returns true when one changed. */
export async function syncRewards(p) {
  let changed = false;
  for (let pen = 1; pen < C.PEN_REWARDS.length; pen++) {
    const K = C.PEN_REWARDS[pen].kind, H = String(K), holds = has(p.pets, H), whole = penComplete(p, pen);
    if (holds && !whole) {
      delete p.pets[H];
      if (petKindFor(p) === K) p.equippedPet = C.PET_NO_PET;
      if (!(await saveParticipant(p, null, [H]))) continue;
      bus.msg(p.name + " lost the " + C.PET_NAMES[K] + ". It needs all " + C.PET_COUNT +
              (pen > 1 ? " of the " + C.PEN_LABELS[pen].toLowerCase() : "") + " alive.", false);
      changed = true;
    } else if (!holds && whole) {
      const revived = isGrave(p, H) ? [H] : null;            /* an old grave of it, from before this rule */
      if (revived) delete p.graves[H];
      p.pets = p.pets || {};
      p.pets[H] = C.PEN_REWARDS[pen].hue;
      if (petKindFor(p) !== C.MYSTERY_KIND) p.equippedPet = K;
      if (!(await saveParticipant(p, null, null, revived))) continue;
      announce(p, { kind: K, reward: K });
      changed = true;
    }
  }
  return changed;
}

/* The third pen opens the first time all 50 of the first two pens are alive at once
   (p.pen3 keeps that day); after that it is open whenever they are (pen3Open). */
export async function openPen3(p) {
  if (p.pen3 || !p.pen2 || penAlive(p, 1) < C.PET_COUNT || penAlive(p, 2) < C.PET_COUNT) return false;
  p.pen3 = todayKey();
  if (!(await saveParticipant(p, null))) { delete p.pen3; return false; }
  bus.msg(p.name + " opened the third pen: " + C.PET_COUNT + " creatures of legend to find. Rolls and Plinko come from it now.", true);
  return true;
}

/* A closed third pen's pet can't be worn: put it away. Returns true when it changed. */
async function settlePen3(p) {
  const k = petKindFor(p);
  if (!pen3Earned(p) || pen3Open(p) || penOf(k) !== 3) return false;
  p.equippedPet = C.PET_NO_PET;
  if (!(await saveParticipant(p, null))) return false;
  bus.msg("The third pen closed for " + p.name + ": the " + petLabel(k) + " waits there until all " + (2 * C.PET_COUNT) +
          " pets of the first two pens are alive again.", false);
  return true;
}

/* The second pen opens, for good, the first time all 25 are alive at once. */
export async function openPen2(p) {
  if (p.pen2 || !penComplete(p)) return false;
  p.pen2 = todayKey();
  if (!(await saveParticipant(p, null))) { delete p.pen2; return false; }
  bus.msg(p.name + " opened the second pen: " + C.PET_COUNT + " new pets to find. Rolls and Plinko come from it now.", true);
  return true;
}

export async function reconcilePets() {
  if (!C.EGG_ENABLED) return;
  const key = todayKey();
  for (const p of S.participants) if (await syncRewards(p)) bus.petReset(p.name);
  for (const p of S.participants) await openPen2(p);
  for (const p of S.participants) await openPen3(p);
  for (const p of S.participants) if (await settleDragon(p)) bus.petReset(p.name);
  for (const p of S.participants) {
    if (!isActive(p)) continue;
    const total = totalOn(p, key), goal = personalGoal(p, key);
    const met = metGoal(total, goal), danger = pastCap(total, p, key);
    if (met) await maybeRollPet(p);
    if (p.graveDay === key && Number(p.deadKind) >= 0 && !danger) {
      if (await revivePet(p)) bus.petReset(p.name);
    }
    if (p.petRollDay === key && Number(p.rollKind) >= 0 && !metGoal(totalOn(p, key), personalGoal(p, key))) {
      if (await undoRoll(p)) bus.petReset(p.name);
    }
    if (danger && p.graveDay !== key) {
      const dead = await killPet(p);
      if (dead) bus.drown(p.name, dead.kind, dead.hue);
    }
    if (await syncRewards(p)) bus.petReset(p.name);
    await openPen2(p);
    if (await settlePen3(p)) bus.petReset(p.name);
  }
}

/* Click a pet to wear it; click it again to take it off. */
export async function equipPet(name, kind) {
  const p = findParticipant(name);
  if (!p) return;
  const buried = isGrave(p, kind), label = petLabel(kind);
  if (!buried && !has(p.pets, kind)) { bus.msg("That one is still locked for " + p.name + ".", false); return; }
  if (penOf(kind) === 3 && !pen3Open(p)) { bus.msg(PEN3_CLOSED, false); return; }
  if (petKindFor(p) === kind) {
    p.equippedPet = C.PET_NO_PET;
    if (!(await saveParticipant(p, null))) { bus.msg("Could not save the change.", false); return; }
    bus.msg(p.name + " put the " + label + " away.", true);
    return;
  }
  p.equippedPet = kind;                                   /* the dragon stays in the pen when another is worn */
  if (!(await saveParticipant(p, null))) { bus.msg("Could not save the change.", false); return; }
  bus.msg(buried ? p.name + " is carrying the " + label + "'s headstone around. Grim."
                 : p.name + " equipped the " + label + ".", true);
}

/* ---- the dragon (rev 1.53.0, dragon.js) ------------------------------------------- */
/* Off it goes: out of the pen, and off the glass with the pet worn before it (if alive). */
export function letGo(p) {
  delete p.pets[String(C.MYSTERY_KIND)];
  if (petKindFor(p) === C.MYSTERY_KIND) {
    const back = Number(p.lastRoll);
    p.equippedPet = back >= 0 && has(p.pets, back) ? back : C.PET_NO_PET;
  }
  return [String(C.MYSTERY_KIND)];
}
/* On its leave day it goes by itself; the same day on every PC. Returns true when it left. */
async function settleDragon(p) {
  if (!holdsDragon(p) || todayKey() < dragonLeaveDay(p.name, dragonArrival(p))) return false;
  if (!(await saveParticipant(p, null, letGo(p)))) return false;
  bus.msg("The dragon left " + p.name + ". The hoard stays.", true);
  return true;
}
/* Its owner sends it away (own glass only). */
export async function dismissDragon(name) {
  const p = findParticipant(name);
  if (!p || !holdsDragon(p) || name !== S.mine) return false;
  if (!(await saveParticipant(p, null, letGo(p)))) { bus.msg("Could not save the change.", false); return false; }
  bus.msg(p.name + " sent the dragon away. The hoard stays.", true);
  return true;
}
/* For the Pets tab: level, the day it came and its last guaranteed day. */
export function dragonInfo(p) {
  const since = dragonArrival(p);
  return since ? { since, safe: dragonSafeUntil(since) } : null;
}

/* Rarity text for the activity feed. The reward and the one outside the pen have
   no bin (once shown as Common). */
export function rarityLabel(k) {
  if (isReward(k)) return "reward";
  if (k === C.MYSTERY_KIND) return "not in the pen";
  return petRarityOf(k).name;
}

/* What taking one of today's pours away would do to the pets, for the undo
   prompt. Mirrors reconcilePets: a revive when the total drops back under the
   cap, a take-back when it drops under the goal. */
export function undoEffect(p, eid) {
  const key = todayKey(), e = p.entries.find(x => x.eid === eid);
  if (!e || e.date !== key) return "";
  const total = totalOn(p, key), after = total - Number(e.oz), goal = personalGoal(p, key), bits = [];
  if (p.graveDay === key && Number(p.deadKind) >= 0 && pastCap(total, p, key) && !pastCap(after, p, key)) {
    bits.push("the " + petLabel(Number(p.deadKind)) + " comes back to life");
  }
  if (p.petRollDay === key && Number(p.rollKind) >= 0 && metGoal(total, goal) && !metGoal(after, goal)) {
    bits.push(p.rollWasNew ? "the " + petLabel(Number(p.rollKind)) + " goes back" : "today's roll is taken back");
  }
  return bits.join(", and ");
}
