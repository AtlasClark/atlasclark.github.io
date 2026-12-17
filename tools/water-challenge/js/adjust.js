/* Admin adjustments (rev 1.65.0): reading the "adj" records an admin writes into a player's file
   (config ADMIN). Pure: no page and no saving here (shop.js and admin.js save). An "undo" record
   cancels an adj or bank record by id, so every change can be taken back and still merges. */

import * as C from "./config.js";
import { spendsBy } from "./util.js";

const adjs = p => spendsBy(p, C.ADMIN.kind);
/* Ids of the adj and bank records an admin took back. */
export function undoneIds(p) {
  const out = new Set();
  for (const s of adjs(p)) if (s.role === "undo" && s.of) out.add(String(s.of));
  return out;
}
/* p's live adj records of one role, oldest first. */
export function adjOf(p, role) {
  const list = adjs(p).filter(s => s.role === role);
  if (!list.length) return list;
  const u = undoneIds(p);
  return u.size ? list.filter(s => !u.has(s.id)) : list;
}
/* Records an undo may cancel: adj records with a value (not log, not undo) and bank records. */
export const undoable = s => !!s && ((s.kind === C.ADMIN.kind && !["undo", "log"].includes(s.role)) || s.kind === C.BANK.kind);
/* Stat points an admin added to pet k after stamp `from` (exclusive), by record: [{ at, d }]. */
export const statAdjs = (p, k) => adjOf(p, "stat").filter(s => Number(s.pet) === k && Array.isArray(s.d));
/* The stamp of the newest live training reset for pet k, or "". */
export function resetAt(p, k) {
  let at = "";
  for (const s of adjOf(p, "reset")) if (Number(s.pet) === k && String(s.at) > at) at = String(s.at);
  return at;
}
