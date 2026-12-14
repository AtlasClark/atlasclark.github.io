/* Trade panel (Shop tab) and the offer pop-up (any tab) (rev 1.64.0). Rules in trade.js, saving in shop.js.
   The form is static HTML, so a render never wipes what is being typed; only the lists and the player
   select are rebuilt. Theme colours only, so it reads in every theme. */

import * as C from "./config.js";
import { findParticipant, activeParticipants } from "./model.js";
import * as store from "./store.js";
import { $, esc, todayKey } from "./util.js";
import { tradeBlock, tradeSend, acceptBlock, tradeReply, tradeCancel } from "./shop.js";
import { offersFor, offersBy, sentOn, amountText, gives, asks } from "./trade.js";
import { setMsg, render, setHtml } from "./ui.js";

let hooks = { settle: async () => {}, guard: () => true, askConfirm: async () => true }, mineOf = () => null, busy = false, pop = null;
const later = new Set();                       /* offers put off with "Later" in this page */
const fresh = p => findParticipant(p.name) || p;
const num = id => { const v = $(id).value.trim(); return v === "" ? 0 : Number(v); };
const form = () => ({ to: $("txTo").value, send: { shells: num("txGiveS"), tokens: num("txGiveT") }, want: { shells: num("txWantS"), tokens: num("txWantT") } });

export function initTrade(h, shopFor) {
  hooks = Object.assign(hooks, h); mineOf = shopFor;
  $("txForm").addEventListener("submit", e => { e.preventDefault(); send(); });
  $("txForm").addEventListener("input", check);
  $("txForm").addEventListener("change", check);
  $("txLists").addEventListener("click", e => { const b = e.target.closest("[data-tx]"); if (b) act(b.dataset.tx, b.dataset.id); });
  for (const id of ["txGiveS", "txWantS"]) $(id).max = C.TRADE.maxShells;
  for (const id of ["txGiveT", "txWantT"]) $(id).max = C.TRADE.maxTokens;
}

/* The Shop tab's panel. */
export function renderTrade() {
  const p = mineOf();
  $("tradePanel").hidden = !p;
  if (!p) return;
  const names = activeParticipants().map(q => q.name).filter(n => n && n !== p.name).sort((a, b) => a.localeCompare(b));
  const sel = $("txTo"), want = names.join("|");
  if (sel.dataset.names !== want) {
    const keep = sel.value;
    sel.innerHTML = '<option value="">Pick a player</option>' + names.map(n => '<option>' + esc(n) + '</option>').join("");
    sel.value = names.includes(keep) ? keep : "";
    sel.dataset.names = want;
  }
  const left = C.TRADE.perDay - sentOn(p, todayKey());
  $("txEyebrow").textContent = "Gifts and swaps · " + left + " of " + C.TRADE.perDay + " left today";
  check();
  const inc = offersFor(p.name), out = offersBy(p.name);
  const deal = s => esc(amountText(gives(s))) + ' for ' + esc(amountText(asks(s)));
  setHtml("txLists",
    (inc.length ? '<h3>Offers for you</h3><ul class="tx-list">' + inc.map(o => {
      const why = acceptBlock(p, o.s.id);
      return '<li><span><b>' + esc(o.from) + '</b> gives ' + deal(o.s) + '</span><span class="tx-acts">' +
        '<button type="button" class="btn primary small" data-tx="yes" data-id="' + esc(o.s.id) + '"' + (why || busy ? ' disabled title="' + esc(why) + '"' : '') + '>Accept</button>' +
        '<button type="button" class="btn small" data-tx="no" data-id="' + esc(o.s.id) + '"' + (busy ? ' disabled' : '') + '>Decline</button></span></li>';
    }).join("") + '</ul>' : '') +
    (out.length ? '<h3>Your offers</h3><ul class="tx-list">' + out.map(o =>
      '<li><span>To <b>' + esc(o.s.to) + '</b>: ' + deal(o.s) + ' <span class="dim">&middot; waiting</span></span><span class="tx-acts">' +
      '<button type="button" class="btn small" data-tx="back" data-id="' + esc(o.s.id) + '"' + (busy ? ' disabled' : '') + '>Take back</button></span></li>').join("") + '</ul>' : ''));
}

/* Button text and the reason it is off. */
function check() {
  const p = mineOf();
  if (!p) return;
  const f = form(), gift = !f.want.shells && !f.want.tokens;
  const why = busy ? "" : f.to || f.send.shells || f.send.tokens ? tradeBlock(p, f.to, f.send, f.want) : "";
  $("txGo").disabled = busy || !!tradeBlock(p, f.to, f.send, f.want);
  $("txWhy").textContent = why || (gift ? "Leave \u201cYou get\u201d at 0 to send it as a gift." : "Held until they answer. Comes back if they don't by tonight.");
}

async function send() {
  const me = mineOf();
  if (!me || busy || !hooks.guard()) return;
  const f = form(), gift = !f.want.shells && !f.want.tokens;
  if (tradeBlock(me, f.to, f.send, f.want)) return check();
  const what = amountText(f.send);
  if (!await hooks.askConfirm(gift ? "Send a gift?" : "Offer a trade?",
      gift ? "Give " + f.to + " " + what + ". It can't be taken back." : "Offer " + f.to + " " + what + " for " + amountText(f.want) + ".",
      gift ? "Send" : "Offer")) return;
  let ok = false;
  busy = true; check();
  try {
    await store.serial(async () => {
      const q = fresh(me);
      ok = !tradeBlock(q, f.to, f.send, f.want) && !!(await tradeSend(q, f.to, f.send, f.want));
      if (ok) await hooks.settle();
    });
  } finally { busy = false; }
  if (ok) for (const id of ["txGiveS", "txGiveT", "txWantS", "txWantT"]) $(id).value = "";
  setMsg(ok ? (gift ? "Sent " + what + " to " + f.to + "." : "Offer sent to " + f.to + ".") : "That didn't save.", ok);
  render();
}

async function act(kind, id) {
  const me = mineOf();
  if (!me || busy || !hooks.guard()) return;
  let ok = false, why = "";
  busy = true; render();
  try {
    await store.serial(async () => {
      const q = fresh(me);
      if (kind === "yes") { why = acceptBlock(q, id); ok = !why && !!(await tradeReply(q, id, true)); }
      else if (kind === "no") ok = !!(await tradeReply(q, id, false));
      else ok = !!(await tradeCancel(q, id));
      if (ok) await hooks.settle();
    });
  } finally { busy = false; }
  setMsg(ok ? (kind === "yes" ? "Trade done." : kind === "no" ? "Offer declined." : "Offer taken back.") : why || "That didn't save.", ok);
  render();
}

/* Called at the end of every render: the newest open offer made to me, on any tab. */
export function checkTrades() {
  const p = mineOf(), o = p ? offersFor(p.name).find(x => !later.has(x.s.id)) : null;
  if (!o) { if (pop) pop.hidden = true; return; }
  if (!pop) {
    pop = document.createElement("div");
    pop.className = "trade-pop"; pop.setAttribute("role", "status"); pop.setAttribute("aria-live", "polite");
    ($("cornerStack") || document.body).append(pop);
    pop.addEventListener("click", e => {
      const b = e.target.closest("[data-tp]");
      if (!b) return;
      if (b.dataset.tp === "later") { later.add(pop.dataset.id); render(); }
      else act(b.dataset.tp, pop.dataset.id);
    });
  }
  pop.hidden = false;
  const why = acceptBlock(p, o.s.id), html = '<p class="tp-who"><b>' + esc(o.from) + '</b> wants to trade</p>' +
    '<p class="tp-deal">You get ' + esc(amountText(gives(o.s))) + '<br>You give ' + esc(amountText(asks(o.s))) + '</p>' +
    (why ? '<p class="tp-why">' + esc(why) + '</p>' : '') +
    '<div class="tp-acts"><button type="button" class="btn small muted" data-tp="later">Later</button>' +
    '<button type="button" class="btn small" data-tp="no"' + (busy ? ' disabled' : '') + '>Decline</button>' +
    '<button type="button" class="btn primary small" data-tp="yes"' + (why || busy ? ' disabled' : '') + '>Accept</button></div>';
  if (pop.dataset.html !== html) { pop.innerHTML = html; pop.dataset.html = html; }
  pop.dataset.id = o.s.id;
}
