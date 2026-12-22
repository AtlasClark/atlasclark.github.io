/* The slot machine (rev 1.66.0), on the Casino tab. Rules in slots.js, saving in shop.js.
   A spin is saved before the reels turn, and reveal.js keeps its win out of the balances
   until the last reel stops. */

import * as C from "./config.js";
import { findParticipant } from "./model.js";
import * as store from "./store.js";
import { slotBlock, slotPlay, spinsOn } from "./shop.js";
import { STOPS, WILD, symbolAt, lineOf, spinWin } from "./slots.js";
import { shownShells, raceDone, hiddenIds } from "./reveal.js";
import { shopFor } from "./shopui.js";
import { initStake, showStake, keptStake, stakeBlock } from "./stakes.js";
import { petLabel } from "./pets.js";
import { render, setHtml, setMsg } from "./ui.js";
import { $, esc, prettyTime, todayKey, spendsBy } from "./util.js";

let hooks = null;                  /* { settle, guard } from app.js */
const KEY = "awc-slots", R = C.SLOT.reel;
let bet = C.STAKES[0];
try { const o = JSON.parse(localStorage.getItem(KEY)) || {}; bet = keptStake(o.bet, C.SLOT_STAKE); } catch { }
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ bet })); } catch { } };

let stops = [1, 4, 9], spinning = false, last = null;    /* last: the spin on show (slotPlay's result) */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const nameOf = s => s === WILD ? "Wild" : petLabel(R[s].pet);
const many = s => { const n = nameOf(s); return /fish$/i.test(n) ? n : n + "s"; };
const icon = s => s === WILD ? '<i class="sl-pearl"></i>' : '<i class="pi pi-s' + R[s].pet + '"></i>';
/* The five lines, drawn over the reels (a 3 x 3 box) and as small keys beside the pays. */
const pathOf = rows => rows[0] === rows[2] ? "M.08 " + (rows[0] + 0.5) + "H2.92" : rows[0] ? "M.08 2.92L2.92 .08" : "M.08 .08L2.92 2.92";
const LINES = C.SLOT.lines.map(pathOf);
const BOX = [0, 1, 2].flatMap(r => [0, 1, 2].map(c => '<rect x="' + (c + 0.1) + '" y="' + (r + 0.1) + '" width=".8" height=".8" rx=".15"/>')).join("");
const keyOf = n => '<svg viewBox="0 0 3 3" class="l' + n + '" aria-hidden="true">' + BOX + '<path d="' + LINES[n] + '"/></svg>';
const fresh = p => findParticipant(p.name) || p;

export function initSlots(h) {
  hooks = h;
  $("slotReels").innerHTML = [0, 1, 2].map(() => '<div class="sl-reel"><div class="sl-strip"></div></div>').join("") + '<svg id="slotLines" class="sl-lines" viewBox="0 0 3 3" preserveAspectRatio="none"></svg>';
  initStake("slotStakes", C.SLOT_STAKE, b => { if (!spinning) { bet = b; keep(); renderSlots(); } });
  $("slotGo").addEventListener("click", go);
  [0, 1, 2].forEach(i => still(i));
}

/* Reel i standing on its stop: its three rows, and one spare on top. */
const cells = (i, from, n) => Array.from({ length: n }, (_, j) => '<span class="sl-cell">' + icon(symbolAt(i, from + j)) + '</span>').join("");
const stripOf = i => $("slotReels").children[i].firstElementChild;
function still(i) {
  const el = stripOf(i);
  el.innerHTML = cells(i, stops[i] - 2, 4);
  el.style.transform = "translateY(calc(var(--sl-h) * -1))";
}
/* Turns reel i down to `to`: a whole round or more of its real strip, a small overshoot, then rest. */
function turn(i, to, secs) {
  const el = stripOf(i), n = 4 + (((stops[i] - to) % STOPS) + STOPS) % STOPS + STOPS * (1 + i);
  el.innerHTML = cells(i, to - 2, n);
  const y = k => "translateY(calc(var(--sl-h) * " + k + "))";
  stops[i] = to;
  return el.animate([{ transform: y(-(n - 3)), easing: "cubic-bezier(.3,.1,.35,1)" }, { transform: y(-0.86), offset: 0.9, easing: "ease-in-out" }, { transform: y(-1) }],
                    { duration: secs * 1000, fill: "forwards" });
}

/* ---- the panel ------------------------------------------------------------------ */
export function renderSlots() {
  const p = shopFor();
  if (!p || !hooks) return;
  showStake("slotStakes", bet, spinning);
  const block = slotBlock(p, bet), btn = $("slotGo"), left = C.SLOT.perDay - spinsOn(p);
  btn.disabled = !spinning && !!block;
  btn.setAttribute("aria-disabled", String(spinning));                /* not disabled: it keeps the keyboard's place */
  btn.style.setProperty("--pc", p.color);
  setHtml("slotGo", spinning ? "Spinning" : "Spin &middot; " + bet + " shells");
  $("slotNote").textContent = spinning ? "" : block || left + " of " + C.SLOT.perDay + " spins left today. You have " + shownShells(p) + " shells.";
  const win = last && !spinning ? last.win : { lines: [], mult: 0 }, share = (stakeBlock(bet, C.SLOT_STAKE) ? C.STAKES[0] : bet) / C.SLOT.lines.length;
  setHtml("slotPays", R.map((r, i) => '<li' + (win.lines.some(l => l.sym === i) ? ' class="on"' : '') + ' title="Three ' + esc(many(i)) + ' on a line">' + icon(i) + icon(i) + icon(i) +
    '<b>' + share * r.pay + '</b></li>').reverse().join("") +
    '<li class="sl-rule"><span class="sl-keys">' + LINES.map((_, n) => keyOf(n)).join("") + '</span><span>Three alike on any line. Every line that hits pays.</span></li>' +
    '<li class="sl-rule">' + icon(WILD) + '<span><strong>Wild</strong> counts as any pet.</span></li>');
  if (spinning) setHtml("slotMsg", "&nbsp;");
  else if (!last) setHtml("slotMsg", "Line up three.");
  else {
    const ahead = last.won > last.bet, n = win.lines.length;
    setHtml("slotMsg", !n ? 'No match <span class="sl-pill">&minus;' + last.bet + '</span>'
      : (n === 1 ? 'Three ' + esc(many(win.lines[0].sym)) : n + ' lines') + (ahead ? '!' : '') + ' <span class="sl-pill' + (ahead ? ' win' : '') + '">pays ' + last.won + '</span>');
  }
  setHtml("slotLines", win.lines.map(l => '<path class="under" d="' + LINES[l.n] + '"/><path class="l' + l.n + '" d="' + LINES[l.n] + '"/>').join(""));
  /* the pictures on the lines that paid */
  [0, 1, 2].forEach(i => [0, 1, 2].forEach(r => stripOf(i).children[r + 1].classList.toggle("hit", win.lines.some(l => C.SLOT.lines[l.n][i] === r))));
  $("slotMachine").classList.toggle("won", !!last && !spinning && last.won > last.bet);
  renderFeed(p);
}

function renderFeed(p) {
  const day = todayKey(), hid = hiddenIds(p);
  const rows = spendsBy(p, C.SLOT.kind).slice(-10).filter(s => String(s.at).slice(0, 10) === day && !hid.has(s.id) && Array.isArray(s.r)).slice(-5).reverse().map(s => {
    const won = Number(s.won) || 0, b = Number(s.bet) || 0, stops = s.r.map(Number), hits = spinWin(stops).lines;
    const best = hits.length ? lineOf(stops, C.SLOT.lines[hits.reduce((a, l) => R[l.sym].pay > R[a.sym].pay ? l : a).n]) : null;      /* its best line */
    return '<li><span class="t">' + esc(prettyTime(s.at)) + '</span>' + (best ? '<span class="sl-mini" role="img" aria-label="' + esc(best.map(nameOf).join(", ")) + '">' + best.map(icon).join("") + '</span>' : '<span class="dim">No match</span> ') +
           (hits.length > 1 ? '<span class="dim">' + hits.length + ' lines</span> ' : '') +
           (won > b ? '<span class="pill good">+' + (won - b) + '</span>' : won === b ? '<span class="dim">stake back</span>' : '<span class="dim">&minus;' + (b - won) + '</span>') + '</li>';
  });
  setHtml("slotFeed", rows.length ? rows.join("") : '<li class="dim">No spins today.</li>');
}

/* ---- play ----------------------------------------------------------------------- */
async function go() {
  if (spinning || !hooks.guard()) return;
  const p = shopFor();
  if (!p) return;
  spinning = true;
  renderSlots();
  let res = null;
  await store.serial(async () => {
    res = await slotPlay(fresh(p), bet);
    if (res) await hooks.settle();
  });
  if (!res) {
    spinning = false; renderSlots();
    setMsg("Spin failed: " + (slotBlock(fresh(p), bet) || "couldn't save") + ".", false);
    return;
  }
  if (calm()) res.stops.forEach((s, i) => { stops[i] = s; still(i); });
  else {
    res.stops.forEach((s, i) => turn(i, s, C.SLOT.secs[i]));
    await new Promise(r => setTimeout(r, C.SLOT.secs[2] * 1000 + 120));      /* the clock, not the animation: a hidden tab may never finish one */
    [0, 1, 2].forEach(i => { stripOf(i).getAnimations().forEach(a => a.cancel()); still(i); });
  }
  spinning = false; last = res;
  raceDone.add(res.id);
  render();                                                /* the win shows everywhere now */
}
