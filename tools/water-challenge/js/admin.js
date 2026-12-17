/* Admin direct edits (rev 1.65.0, Admin view js/adminui.js): pours, pets, day goals, away days,
   glass colour and message. Each edit is made on the player's record, a "log" adj record is added
   (shop.js adminNote) and both are saved in one write; a failed save puts the record back.
   Balances, stats, mood and luck are adj / bank records instead (shop.js). */

import * as C from "./config.js";
import { S, findParticipant } from "./model.js";
import * as store from "./store.js";
import { has, todayKey, localStamp } from "./util.js";
import { petLabel, letGo } from "./pets.js";
import { holdsDragon } from "./dragon.js";
import { adminNote } from "./shop.js";

const DAY = /^\d{4}-\d{2}-\d{2}$/, TIME = /^\d{2}:\d{2}$/;
const shortDay = d => new Date(d + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
const restore = (p, before) => { for (const k of Object.keys(p)) delete p[k]; Object.assign(p, before); };

/* change(p) returns { why } to refuse, or { what, args: [removedIds, removedPets, revived, clearRoll, force] }.
   Resolves "" when saved, otherwise why not. after(): run inside the lock once saved (the page's settle). */
async function run(name, change, after) {
  let res = "";
  await store.serial(async () => {
    const p = findParticipant(name);
    if (!p) { res = "That player is gone."; return; }
    const before = structuredClone(p), r = change(p) || {};
    if (r.why) { restore(p, before); res = r.why; return; }
    adminNote(p, r.what);
    const a = r.args || [];
    if (!(await store.saveParticipant(p, a[0] || null, a[1] || null, a[2] || null, !!a[3], a[4] || null))) { restore(p, before); res = "Couldn't save. Try again."; return; }
    if (after) await after();
  });
  return res;
}

/* ---- pours ------------------------------------------------------------------- */
export function pourBlock(date, time, oz) {
  if (!DAY.test(date || "")) return "Pick a date.";
  if (date > todayKey()) return "Not a future day.";
  if (time && !TIME.test(time)) return "Pick a time.";
  if (!(Number(oz) > 0) || Number(oz) > 999) return "An amount from 1 to 999 oz.";
  return "";
}
export const addPour = (name, date, time, oz, after) => run(name, p => {
  const why = pourBlock(date, time, oz);
  if (why) return { why };
  const ts = date + "T" + (time || "12:00") + ":00", eid = "a:" + localStamp(new Date()) + ":" + Math.floor(Math.random() * 1e9);
  if (!Array.isArray(p.entries)) p.entries = [];
  p.entries.push({ eid, ts, date, oz: Number(oz), by: S.me || "admin" });
  return { what: "added a " + Number(oz) + " oz pour on " + shortDay(date) };
}, after);
export const editPour = (name, eid, oz, after) => run(name, p => {
  const e = (p.entries || []).find(x => x.eid === eid);
  if (!e) return { why: "That pour is gone." };
  if (!(Number(oz) > 0) || Number(oz) > 999) return { why: "An amount from 1 to 999 oz." };
  if (Number(e.oz) === Number(oz)) return { why: "No change." };
  const was = e.oz;
  e.oz = Number(oz);
  return { what: "changed a pour on " + shortDay(e.date) + " from " + was + " to " + Number(oz) + " oz" };
}, after);
export const deletePour = (name, eid, after) => run(name, p => {
  const e = (p.entries || []).find(x => x.eid === eid);
  if (!e) return { why: "That pour is gone." };
  p.entries = p.entries.filter(x => x.eid !== eid);
  return { what: "deleted a " + e.oz + " oz pour on " + shortDay(e.date), args: [[eid]] };
}, after);

/* ---- day goals and away days ------------------------------------------------------ */
export const setDayGoal = (name, day, oz, after) => run(name, p => {
  if (!DAY.test(day || "") || day >= todayKey()) return { why: "Only a past day's goal can be set." };
  if (oz !== null && !(Number(oz) > 0 && Number(oz) <= 999)) return { why: "A goal from 1 to 999 oz." };
  if (!p.dayGoals) p.dayGoals = {};
  if (oz === null) delete p.dayGoals[day]; else p.dayGoals[day] = Number(oz);
  return { what: oz === null ? "cleared the goal for " + shortDay(day) : "set the goal for " + shortDay(day) + " to " + Number(oz) + " oz",
           args: [null, null, null, false, { dayGoals: { [day]: oz === null ? null : Number(oz) } }] };
}, after);
export const addAway = (name, from, to, after) => run(name, p => {
  if (!DAY.test(from || "") || (to && (!DAY.test(to) || to < from))) return { why: "Pick a first day, and a last day on or after it." };
  const list = (p.away || []).filter(a => a[0] !== from).concat([[from, to || ""]]);
  p.away = list;
  return { what: "added away days " + shortDay(from) + (to ? " to " + shortDay(to) : " onward"), args: [null, null, null, false, { away: list }] };
}, after);
export const removeAway = (name, from, after) => run(name, p => {
  if (!(p.away || []).some(a => a[0] === from)) return { why: "Those away days are gone." };
  const list = p.away.filter(a => a[0] !== from);
  p.away = list;
  return { what: "removed the away days from " + shortDay(from), args: [null, null, null, false, { away: list }] };
}, after);

/* ---- pets -------------------------------------------------------------------------- */
const unwear = (p, k) => { if (store.petKindFor(p) === k) p.equippedPet = C.PET_NO_PET; };
export const givePet = (name, k, hue, after) => run(name, p => {
  if (!(k >= 0 && k < C.PET_MAX)) return { why: "Pick a pet." };
  if (has(p.pets, k)) return { why: "Already alive." };
  if (!p.pets) p.pets = {};
  const back = !!(p.graves && has(p.graves, k));
  if (back) delete p.graves[String(k)];
  p.pets[String(k)] = ((Math.round(Number(hue)) % 360) + 360) % 360;
  return { what: "gave the " + petLabel(k), args: [null, null, back ? [String(k)] : null] };
}, after);
export const takePet = (name, k, after) => run(name, p => {
  const alive = has(p.pets, k), dead = !!(p.graves && has(p.graves, k));
  if (!alive && !dead) return { why: "Not one of theirs." };
  if (alive) delete p.pets[String(k)];
  if (dead) delete p.graves[String(k)];
  unwear(p, k);
  return { what: "took away the " + petLabel(k), args: [null, [String(k)], [String(k)]] };
}, after);
export const buryPet = (name, k, after) => run(name, p => {
  if (!has(p.pets, k)) return { why: "Only a pet that is alive." };
  if (k === C.MYSTERY_KIND) return { why: "Send the dragon away instead." };
  if (!p.graves) p.graves = {};
  p.graves[String(k)] = Number(p.pets[String(k)]);
  delete p.pets[String(k)];
  unwear(p, k);
  return { what: "buried the " + petLabel(k), args: [null, [String(k)]] };
}, after);
export const revivePet = (name, k, after) => run(name, p => {
  if (!(p.graves && has(p.graves, k))) return { why: "Only a buried pet." };
  if (!p.pets) p.pets = {};
  p.pets[String(k)] = Number(p.graves[String(k)]);
  delete p.graves[String(k)];
  return { what: "brought back the " + petLabel(k), args: [null, null, [String(k)]] };
}, after);
export const wearPet = (name, k, after) => run(name, p => {
  if (!has(p.pets, k) || (p.graves && has(p.graves, k))) return { why: "Only a pet that is alive." };
  if (store.petKindFor(p) === k) return { why: "Already worn." };
  p.equippedPet = k;
  return { what: "put the " + petLabel(k) + " in the glass" };
}, after);
export const sendDragon = (name, after) => run(name, p => {
  if (!holdsDragon(p)) return { why: "No dragon here." };
  return { what: "sent the dragon away", args: [null, letGo(p)] };
}, after);

/* ---- profile ------------------------------------------------------------------------ */
export const setColor = (name, hex, after) => run(name, p => {
  if (!/^#[0-9a-f]{6}$/i.test(hex || "")) return { why: "Pick a colour." };
  if (String(p.color).toLowerCase() === hex.toLowerCase()) return { why: "No change." };
  const was = p.color;
  p.color = hex.toLowerCase();
  return { what: "changed the glass colour from " + was + " to " + p.color };
}, after);
export const takeDownMsg = (name, after) => run(name, p => {
  if (!p.msg || !p.msg.text) return { why: "No message up." };
  p.msg = { id: "a:" + Date.now().toString(36), text: "", at: Date.now() };
  return { what: "took down the glass message" };
}, after);
