/* Small shared helpers: dates, formatting, escaping, the message bus. */

/* Dev only: ?today=YYYY-MM-DD on localhost shifts the clock by whole days, so
   rollovers, months and away periods can be tried on demand. Evaluated before any
   other module runs code, so every `new Date()` sees the shifted clock. */
(function devClock() {
  if (typeof location === "undefined" || !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
  const want = new URLSearchParams(location.search).get("today");
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(want || "");
  if (!m) return;
  const Real = Date, now = new Real();
  const off = new Real(+m[1], +m[2] - 1, +m[3], now.getHours(), now.getMinutes(), now.getSeconds()).getTime() - now.getTime();
  class DevDate extends Real {
    constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); }
    static now() { return Real.now() + off; }
  }
  globalThis.Date = DevDate;
  console.info("[dev] clock set to", want);
})();

export const $ = id => document.getElementById(id);

/* Pictures drawn once and kept on a canvas (the winter hills, the bank piles, the race track)
   live on the graphics card. A GPU reset (sleep, a locked or remote screen, a driver update)
   hands the canvases back blank, and Chrome says so with "contextlost" / "contextrestored" on
   the canvases in the page. canvasEpoch() goes up then, and when the page comes back after
   CANVAS_STALE_MS hidden, so every cache that keys on it draws its picture again (rev 1.56.3). */
let epoch = 0, hiddenAt = 0;
const CANVAS_STALE_MS = 60000;
export const canvasEpoch = () => epoch;
export const bumpCanvasEpoch = () => { epoch++; };
if (typeof window !== "undefined" && typeof document !== "undefined" && window.addEventListener) {
  window.addEventListener("contextlost", bumpCanvasEpoch, true);
  window.addEventListener("contextrestored", bumpCanvasEpoch, true);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > CANVAS_STALE_MS) bumpCanvasEpoch();
  });
}

export function pad2(n) { return (n < 10 ? "0" : "") + n; }

export function dateKey(d) {
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}
export function todayKey() { return dateKey(new Date()); }

/* A month and day "MM-DD" that exists in some year (02-29 included). */
export function monthDayOk(s) {
  const m = /^(\d\d)-(\d\d)$/.exec(String(s || ""));
  return !!m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= new Date(2000, +m[1], 0).getDate();
}
export function parseKey(k) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(k || ""));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/* Kept in a bounded store (rev 1.62.1): goals and the season table call it thousands of times a render. */
const shifted = new Map();
export function shiftKey(key, days) {
  const mk = key + "|" + days, hit = shifted.get(mk);
  if (hit !== undefined) return hit;
  const d = parseKey(key);
  if (!d) return key;
  d.setDate(d.getDate() + days);
  if (shifted.size > 20000) shifted.clear();
  const out = dateKey(d);
  shifted.set(mk, out);
  return out;
}

/* Whole days from key a to key b. */
export function keyDaysBetween(a, b) {
  const x = parseKey(a), y = parseKey(b);
  if (!x || !y) return 0;
  return Math.round((y.getTime() - x.getTime()) / 86400000);
}

export function daysBetween(a, b) { return Math.floor((b.getTime() - a.getTime()) / 86400000); }

export function localStamp(d) {
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) +
         "T" + pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
}

export function clockStamp() {
  const n = new Date();
  return pad2(n.getHours()) + ":" + pad2(n.getMinutes()) + ":" + pad2(n.getSeconds());
}

export function prettyTime(ts) {
  const t = String(ts).split("T")[1];
  if (!t) return "";
  let hh = Number(t.substring(0, 2));
  const mm = t.substring(3, 5), ap = hh >= 12 ? "PM" : "AM";
  hh = hh % 12; if (hh === 0) hh = 12;
  return hh + ":" + mm + " " + ap;
}

export function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
                  .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
export function trim(s) { return String(s).replace(/^\s+|\s+$/g, ""); }
export function fmt(n) { n = Number(n); return (n % 1 === 0) ? String(n) : n.toFixed(1); }
export function fmtOz(v) { return Math.round(Number(v)).toLocaleString("en-US"); }
export function fmtGal(v) { return String(Math.round(Number(v) / 128 * 10) / 10); }
export function rnd(lo, hi) { return lo + Math.random() * (hi - lo); }
export function hsl(h, s, l) { return "hsl(" + h + "," + s + "%," + l + "%)"; }
/* p's spends of one kind, oldest first. The lists are built once per spends array and
   kept until it grows or is replaced (rev 1.49.1), so the many "all the races of this
   pet" lookups in a render do not each walk every record. Records never change in place. */
const kinds = new WeakMap();
export function spendsBy(p, kind) {
  const sp = p && p.spends;
  if (!Array.isArray(sp)) return [];
  let c = kinds.get(sp);
  if (!c || c.n !== sp.length) {
    const m = new Map();
    for (const s of sp) { if (!s) continue; let a = m.get(s.kind); if (!a) m.set(s.kind, a = []); a.push(s); }
    c = { n: sp.length, m };
    kinds.set(sp, c);
  }
  return c.m.get(kind) || [];
}
export const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, String(k));

/* Status line + other UI hooks. app.js wires the real handlers; model and pet code
   only ever talk through this, so they stay free of DOM. */
export const bus = {
  msg(text, good) { /* replaced at boot */ },
  drown(name, kind, hue) { /* replaced at boot */ },
  petReset(name) { /* replaced at boot */ },
  unlock(info) { /* replaced at boot: { name, kind, hue, fresh, equipped, rolled } */ }
};

/* "a Rare", "an Uncommon". */
export const aAn = w => (/^[aeiou]/i.test(String(w)) ? "an " : "a ") + w;
