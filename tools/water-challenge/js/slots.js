/* Pet slots (rev 1.66.0), pure: no page and no saving (shop.js saves, slotsui.js draws).
   Three reels of 22 stops, all with the same count of each picture (SLOT.reel in config.js),
   each stopping on its own and showing three rows. Five lines count: the rows and both
   diagonals (SLOT.lines). A stake covers all five, a fifth on each:
   - three of a kind on a line pay that fifth times the picture's `pay`, and lines add up;
   - a wild stands in for any pet; three wilds on a line pay the most. */

import * as C from "./config.js";

export const WILD = C.SLOT.reel.length - 1;                       /* the last picture */
/* The order of the pictures on a reel, never the same one twice in a row; the counts are SLOT.reel's
   stops (a test checks). The other reels start at another place, which changes no odds. */
export const STRIP = [0, 1, 2, 0, 3, 1, 0, 5, 2, 1, 4, 0, 3, 2, 1, 0, 5, 1, 2, 3, 0, 4];
export const STOPS = STRIP.length;
export const symbolAt = (reel, stop) => STRIP[(((stop + reel * 7) % STOPS) + STOPS) % STOPS];

/* A spin: the stop of each reel, which is its middle row. */
export const spin = (rnd = Math.random) => [0, 1, 2].map(() => Math.min(STOPS - 1, Math.floor(rnd() * STOPS)));
/* The pictures on a line, left to right. */
export const lineOf = (stops, rows) => stops.map((s, i) => symbolAt(i, s + rows[i] - 1));

/* The picture three alike were made of, -1 for no match. */
export function lineWin(line) {
  const pets = line.filter(s => s !== WILD);
  return pets.every(s => s === pets[0]) ? (pets.length ? pets[0] : WILD) : -1;
}
/* What a spin pays: { mult (x a line's share, all lines added), lines: [{ n (index in SLOT.lines), sym }] }. */
export function spinWin(stops) {
  const lines = C.SLOT.lines.map((rows, n) => ({ n, sym: lineWin(lineOf(stops, rows)) })).filter(l => l.sym >= 0);
  return { lines, mult: lines.reduce((a, l) => a + C.SLOT.reel[l.sym].pay, 0) };
}
export const slotPays = (bet, win) => bet / C.SLOT.lines.length * win.mult;

/* Worked out from every possible spin: the share of the stakes that comes back, how often a spin
   pays anything, how often it pays more than its stake, and the most it can pay (x a line's share). */
export function slotOdds() {
  const o = { back: 0, hit: 0, ahead: 0, top: 0 }, all = STOPS ** 3, n = C.SLOT.lines.length;
  for (let a = 0; a < STOPS; a++) for (let b = 0; b < STOPS; b++) for (let c = 0; c < STOPS; c++) {
    const { mult } = spinWin([a, b, c]);
    o.back += mult / n / all; o.top = Math.max(o.top, mult);
    if (mult) o.hit += 1 / all;
    if (mult > n) o.ahead += 1 / all;
  }
  return o;
}
