/* The stake picker every shell game uses (rev 1.66.0): the quick stakes as buttons, and a box
   for any other amount the game takes. A game's limits are { min, max, step } in config.js;
   shop.js checks them again with stakeBlock when the stake is played. */

import * as C from "./config.js";
import { $ } from "./util.js";

/* "" when a game takes the stake, or why not. */
export function stakeBlock(bet, lim) {
  if (Number.isInteger(bet) && bet >= lim.min && bet <= lim.max && bet % lim.step === 0) return "";
  return "Stake " + lim.min + " to " + lim.max + " shells" + (lim.step > 1 ? ", in " + lim.step + "s." : ".");
}
/* A stake kept in this browser, if the game still takes it. */
export const keptStake = (v, lim, def = C.STAKES[0]) => stakeBlock(v, lim) ? def : v;

/* Fills the group `id`; pick(bet) runs on every change, also with an amount the game won't take
   (its button then says why). */
export function initStake(id, lim, pick) {
  const g = $(id);
  g.innerHTML = C.STAKES.filter(b => !stakeBlock(b, lim)).map(b => '<button type="button" class="seg" data-bet="' + b + '">' + b + '</button>').join("") +
    '<input type="number" class="seg-own" min="' + lim.min + '" max="' + lim.max + '" step="' + lim.step + '" inputmode="numeric" placeholder="Other" aria-label="Other amount of shells">';
  g.addEventListener("click", e => {
    const b = e.target.closest("[data-bet]");
    if (b && !b.disabled) pick(Number(b.dataset.bet));
  });
  g.lastElementChild.addEventListener("input", e => { if (e.target.value !== "") pick(Math.floor(Number(e.target.value)) || 0); });
}
export function showStake(id, bet, locked = false) {
  const g = $(id), box = g.lastElementChild;
  let quick = false;
  for (const b of g.querySelectorAll("[data-bet]")) {
    const on = Number(b.dataset.bet) === bet && document.activeElement !== box;
    quick = quick || on;
    b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); b.disabled = locked;
  }
  box.disabled = locked;
  box.classList.toggle("on", !quick);
  if (document.activeElement !== box) box.value = quick ? "" : bet;     /* never under someone typing */
}
