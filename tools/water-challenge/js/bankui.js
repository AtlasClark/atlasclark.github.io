/* Settings > Player banks (rev 1.58.0, admins only): give or take tokens and shells.
   Each change is a "bank" spend in that player's own file ({ tokens, shells, note }, cost 0,
   `by` = the admin), so it merges, shows in Happenings and counts in the balances like
   every other spend (shop.js bankOf). A change that would take a bank below zero is refused. */

import * as C from "./config.js";
import { S } from "./model.js";
import * as store from "./store.js";
import { $, esc, prettyTime, spendsBy } from "./util.js";
import { bankAdjust, bankBlock, balance, shellBalance } from "./shop.js";
import { setMsg, ui, ensureIcons } from "./ui.js";

let hooks = null;
const fresh = name => S.participants.find(p => p.name === name) || null;
const num = v => { const t = String(v || "").trim(); return t === "" ? 0 : /^[+-]?\d+$/.test(t) ? Number(t) : NaN; };
const amt = (n, unit) => (n > 0 ? "+" : "&minus;") + Math.abs(n) + " " + unit + (Math.abs(n) === 1 ? "" : "s");

export function initBank(h) {
  hooks = h;
  $("bankList").addEventListener("click", e => { const b = e.target.closest("[data-bank]"); if (b) apply(b.dataset.bank); });
  $("bankList").addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    const r = e.target.closest("[data-row]");             /* Enter in a row's amount applies it */
    if (r) { e.preventDefault(); apply(r.dataset.row); }
  });
}

export function renderBank() {
  if (!$("bankList")) return;
  ensureIcons();                                             /* the shell icon comes from the icon sheet */
  const rows = S.participants.map(p => '<div class="bank-row" data-row="' + esc(p.name) + '">' +
    '<span class="bank-name">' + esc(p.name) + '</span>' +
    '<span class="bank-bal" title="Tokens and shells now"><span class="coin"></span>' + balance(p) + ' <span class="shellico"></span>' + shellBalance(p) + '</span>' +
    '<input class="txt sm" type="text" inputmode="numeric" maxlength="6" data-k="tokens" placeholder="&plusmn; tokens" aria-label="Tokens to give ' + esc(p.name) + ' (minus to take)">' +
    '<input class="txt sm" type="text" inputmode="numeric" maxlength="6" data-k="shells" placeholder="&plusmn; shells" aria-label="Shells to give ' + esc(p.name) + ' (minus to take)">' +
    '<button type="button" class="btn small" data-bank="' + esc(p.name) + '">Apply</button></div>').join("");
  const recent = [];
  for (const p of S.participants) for (const s of spendsBy(p, C.BANK.kind)) recent.push({ p, s });
  recent.sort((a, b) => String(b.s.at).localeCompare(String(a.s.at)));
  const note = $("bankNote") ? $("bankNote").value : "";
  $("bankList").innerHTML = '<input id="bankNote" class="txt bank-note" type="text" maxlength="' + C.BANK.note + '" placeholder="Note (optional)" aria-label="Note for the next change" value="' + esc(note) + '">' +
    (rows || '<p class="hint">No players yet.</p>') +
    (recent.length ? '<div class="price-h">Recent changes</div><ul class="bank-log">' + recent.slice(0, 8).map(({ p, s }) =>
      '<li><span class="dim">' + esc(prettyTime(s.at)) + '</span> <b>' + esc(p.name) + '</b> ' +
      [Number(s.tokens) ? amt(Number(s.tokens), "token") : "", Number(s.shells) ? amt(Number(s.shells), "shell") : ""].filter(Boolean).join(", ") +
      (s.note ? ' <span class="dim">&middot; ' + esc(s.note) + '</span>' : '') + (s.by ? ' <span class="dim">&middot; by ' + esc(s.by) + '</span>' : '') + '</li>').join("") + '</ul>' : '');
}

async function apply(name) {
  if (!ui.admin) return;
  const row = [...document.querySelectorAll("#bankList [data-row]")].find(r => r.dataset.row === name);
  if (!row) return;
  const val = k => row.querySelector('[data-k="' + k + '"]').value;
  const tokens = num(val("tokens")), shells = num(val("shells")), note = $("bankNote").value;
  const p = fresh(name);
  const why = !p ? "That player is gone." : Number.isNaN(tokens) || Number.isNaN(shells) ? "Whole numbers only, minus to take." : bankBlock(p, tokens, shells);
  if (why) { setMsg(why, false); return; }
  const what = [tokens ? (tokens > 0 ? "give " : "take ") + Math.abs(tokens) + " token" + (Math.abs(tokens) === 1 ? "" : "s") : "",
                shells ? (shells > 0 ? "give " : "take ") + Math.abs(shells) + " shell" + (Math.abs(shells) === 1 ? "" : "s") : ""].filter(Boolean).join(" and ");
  if (!(await hooks.askConfirm("Change " + name + "'s bank?", what[0].toUpperCase() + what.slice(1) + (tokens > 0 || shells > 0 ? " to " : " from ") + name + ".", "Apply"))) return;
  let ok = null, err = "";
  await store.serial(async () => {
    const q = fresh(name);
    err = q ? bankBlock(q, tokens, shells) : "That player is gone.";
    if (err) return;
    ok = await bankAdjust(q, tokens, shells, note);
    if (ok) await hooks.settle();
  });
  if (!ok) { setMsg(err || "Couldn't save. Try again.", false); return; }
  $("bankNote").value = "";
  const plain = (n, u) => (n > 0 ? "+" : "−") + Math.abs(n) + " " + u + (Math.abs(n) === 1 ? "" : "s");
  setMsg(name + "'s bank: " + [tokens ? plain(tokens, "token") : "", shells ? plain(shells, "shell") : ""].filter(Boolean).join(", ") + ".", true);
  renderBank();
}
