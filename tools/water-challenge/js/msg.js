/* Glass messages (rev 1.38.7). One short message per person, p.msg = { id, text, at }
   (at = ms). A newer one replaces the older on every merge; taking it down writes an
   empty, newer one. Others see "!" over the pet until they open it, then a dim bubble.
   Only your own glass's message can be written (the cloud Worker checks this too).
   What this browser has read is kept here only (localStorage). */

import * as C from "./config.js";
import { S, activeParticipants } from "./model.js";

const READ_KEY = "awc-msg-read";

/* One line, no < or > (the cloud refuses them), at most MSG_MAX. */
export const cleanText = s => String(s || "").replace(/[<>]/g, "").replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, C.MSG_MAX);

/* A well-formed message (empty text = taken down), or null. */
function valid(m) {
  return m && typeof m === "object" && typeof m.id === "string" && typeof m.text === "string" && isFinite(Number(m.at)) ? m : null;
}

/* The newer of two messages; a tie keeps a. */
export function newerMsg(a, b) {
  a = valid(a); b = valid(b);
  if (!a) return b || undefined;
  if (!b) return a;
  return Number(b.at) > Number(a.at) ? b : a;
}

/* What a glass shows: a message with text, cleaned, or null. */
export function msgOf(p) {
  const m = valid(p && p.msg), text = m ? cleanText(m.text).trim() : "";
  return text ? { id: m.id, text, at: Number(m.at) } : null;
}

export const makeMsg = text => ({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), text: cleanText(text).trim(), at: Date.now() });

/* ---- read state, this browser only ---------------------------------------------- */
let read = null;
function readMap() {
  if (!read) { try { read = JSON.parse(localStorage.getItem(READ_KEY) || "{}") || {}; } catch { read = {}; } }
  return read;
}
export function isNew(p) {
  const m = msgOf(p);
  return !!m && p.name !== S.mine && readMap()[p.name] !== m.id;
}
export function markRead(p) {
  const m = msgOf(p);
  if (!m) return;
  readMap()[p.name] = m.id;
  try { localStorage.setItem(READ_KEY, JSON.stringify(read)); } catch { }
  if (mentionsMe(p)) markPinged(m.id);                     /* read in its bubble: no pop-up for it */
}

/* Open bubbles, by name: shown until clicked again. */
export const openMsgs = new Set();
export function toggleMsg(p) {
  if (openMsgs.has(p.name)) openMsgs.delete(p.name);
  else { openMsgs.add(p.name); markRead(p); }
}

/* "2:15 PM" today, "Mon 2:15 PM" this week, "Oct 30 2:15 PM" before that. */
export function whenText(at) {
  const d = new Date(Number(at)), now = new Date();
  if (!isFinite(d)) return "";
  const t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return t;
  return d.toLocaleDateString([], now - d < 6 * 864e5 ? { weekday: "short" } : { month: "short", day: "numeric" }) + " " + t;
}

/* ---- @ mentions (rev 1.63.0): "@Ada" in a message pings Ada ------------------------ */
const PING_KEY = "awc-ping-seen";
const WORD = /[\p{L}\p{N}_]/u;
/* "@everyone" pings every player on the board (rev 1.64.0, user 2026-12-14: anyone may use it). */
export const EVERYONE = "everyone";
/* The player names written after "@" in text (longest name first, any case, not run into a longer word);
   EVERYONE when the text has "@everyone". */
export function mentions(text, names = activeParticipants().map(p => p.name)) {
  const t = String(text || ""), out = new Set(), byLen = [...names.filter(Boolean), EVERYONE].sort((a, b) => b.length - a.length);
  for (let i = t.indexOf("@"); i >= 0; i = t.indexOf("@", i + 1)) {
    const rest = t.slice(i + 1).toLowerCase();
    const hit = byLen.find(n => rest.startsWith(n.toLowerCase()) && !WORD.test(rest.charAt(n.length)));
    if (hit) out.add(hit);
  }
  return [...out];
}
/* p's message names me (my glass). */
export function mentionsMe(p, me = S.mine) {
  const m = msgOf(p);
  if (!me || !m || p.name === me) return false;
  const hit = mentions(m.text);
  return hit.includes(me) || hit.includes(EVERYONE);
}
/* p's message pings everyone. */
export const pingsAll = p => { const m = msgOf(p); return !!m && mentions(m.text).includes(EVERYONE); };
/* The text as HTML with each @name in bold (esc = the page's escaper). */
export function msgHtml(text, esc, me = S.mine) {
  const names = [...activeParticipants().map(p => p.name).filter(Boolean), EVERYONE].sort((a, b) => b.length - a.length);
  let out = "", last = 0;
  const t = String(text || "");
  for (let i = t.indexOf("@"); i >= 0; i = t.indexOf("@", i + 1)) {
    const rest = t.slice(i + 1).toLowerCase(), hit = names.find(n => rest.startsWith(n.toLowerCase()) && !WORD.test(rest.charAt(n.length)));
    if (!hit) continue;
    out += esc(t.slice(last, i)) + '<b class="at' + (hit === me || hit === EVERYONE ? " me" : "") + '">' + esc(t.slice(i, i + 1 + hit.length)) + '</b>';
    last = i + 1 + hit.length; i = last - 1;
  }
  return out + esc(t.slice(last));
}
let pinged = null;
function pingMap() {
  if (!pinged) { try { pinged = JSON.parse(localStorage.getItem(PING_KEY) || "{}") || {}; } catch { pinged = {}; } }
  return pinged;
}
/* Messages that name me, not closed here yet and at most MSG_PING_DAYS old: [{ p, m }], newest first. */
export function pingsFor(me = S.mine, now = Date.now()) {
  if (!me) return [];
  const seen = pingMap(), out = [];
  for (const p of activeParticipants()) {                  /* players on the board only */
    const m = msgOf(p);
    if (m && !seen[m.id] && now - m.at < C.MSG_PING_DAYS * 864e5 && mentionsMe(p, me)) out.push({ p, m });
  }
  return out.sort((a, b) => b.m.at - a.m.at);
}
export function markPinged(id, now = Date.now()) {
  const map = pingMap();
  map[id] = now;
  for (const k of Object.keys(map)) if (now - map[k] > 14 * 864e5) delete map[k];      /* the list stays short */
  try { localStorage.setItem(PING_KEY, JSON.stringify(map)); } catch { }
}
