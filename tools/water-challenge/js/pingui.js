/* @ mentions (rev 1.63.0, user 2026-12-10: "ping specific players"). Rules in msg.js.
   A message that names your glass ("@Ada") pops up on your page, on any tab, until you close it or
   read it in its bubble; its pin over the sender's pet shows "@". Typing "@" in the message box
   offers the players' names. Theme colours (the page's own tokens), so it reads in every theme. */

import { S, activeParticipants } from "./model.js";
import { $, esc } from "./util.js";
import { pingsFor, markPinged, markRead, openMsgs, msgHtml, whenText, pingsAll, EVERYONE } from "./msg.js";

let hooks = { render: () => {}, tab: () => {} }, box = null, shown = "";

export function initPings(h) { hooks = Object.assign(hooks, h); }

/* Called at the end of every render: shows the newest ping not closed yet, or hides the pop-up. */
export function checkPings() {
  const list = pingsFor();
  if (!list.length) { if (box) box.hidden = true; shown = ""; return; }
  const { p, m } = list[0], key = m.id + "|" + list.length;
  if (!box) build();
  box.hidden = false;
  if (key === shown) return;
  shown = key;
  box.dataset.id = m.id; box.dataset.name = p.name;
  box.querySelector(".pg-who").innerHTML = '<span class="pg-at" aria-hidden="true">@</span><b>' + esc(p.name) + '</b> ' + (pingsAll(p) ? "pinged everyone" : "mentioned you");
  box.querySelector(".pg-when").textContent = whenText(m.at) + (list.length > 1 ? " · 1 of " + list.length : "");
  box.querySelector(".pg-text").innerHTML = msgHtml(m.text, esc);
}

function build() {
  box = document.createElement("div");
  box.className = "ping-pop"; box.setAttribute("role", "status"); box.setAttribute("aria-live", "polite");
  box.innerHTML = '<p class="pg-who"></p><p class="pg-when"></p><p class="pg-text"></p>' +
    '<div class="pg-acts"><button type="button" class="btn small" data-pg="ok">Got it</button>' +
    '<button type="button" class="btn primary small" data-pg="show">Show</button></div>';
  (document.getElementById("cornerStack") || document.body).append(box);
  box.addEventListener("click", e => {
    const b = e.target.closest("[data-pg]");
    if (!b) return;
    const id = box.dataset.id, name = box.dataset.name, p = S.participants.find(q => q.name === name);
    markPinged(id);
    if (p) markRead(p);
    if (b.dataset.pg === "show" && p) {
      hooks.tab("today");
      openMsgs.add(name);
      hooks.render();
      const card = document.querySelector('.participant-card[data-name="' + CSS.escape(name) + '"]');
      if (card) card.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      return;
    }
    hooks.render();
  });
}

/* ---- "@" in the message box: a short list of names to pick from ---------------------- */
export function initMentionList(ta, list, onChange) {
  let at = -1, pick = 0, names = [];
  const close = () => { list.hidden = true; at = -1; };
  const fill = () => {
    const upto = ta.selectionStart, before = ta.value.slice(0, upto), i = before.lastIndexOf("@");
    const typed = i >= 0 ? before.slice(i + 1) : "";
    if (i < 0 || /\s/.test(typed) || (i > 0 && /[\p{L}\p{N}_]/u.test(before.charAt(i - 1)))) return close();
    names = [EVERYONE, ...activeParticipants().map(p => p.name).filter(n => n && n !== S.mine)]
      .filter(n => n.toLowerCase().startsWith(typed.toLowerCase())).slice(0, 7);          /* @everyone first (rev 1.64.0) */
    if (!names.length) return close();
    at = i; pick = Math.min(pick, names.length - 1);
    list.innerHTML = names.map((n, k) => '<button type="button" role="option" class="ma-opt' + (k === pick ? " on" : "") + '" aria-selected="' + (k === pick) +
      '" data-n="' + esc(n) + '">@' + esc(n) + '</button>').join("");
    list.hidden = false;
  };
  const put = n => {
    const upto = ta.selectionStart, rest = ta.value.slice(upto).replace(/^[\p{L}\p{N}_]*/u, "");
    const head = ta.value.slice(0, at) + "@" + n + " ";
    ta.value = head + rest.replace(/^ /, "");
    ta.setSelectionRange(head.length, head.length);
    close(); onChange();
    ta.focus();
  };
  ta.addEventListener("input", () => { pick = 0; fill(); });
  ta.addEventListener("click", fill);
  ta.addEventListener("blur", () => setTimeout(close, 150));
  ta.addEventListener("keydown", e => {                    /* before the box's own Enter-posts handler */
    if (list.hidden) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); pick = (pick + (e.key === "ArrowDown" ? 1 : names.length - 1)) % names.length; fill(); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); e.stopImmediatePropagation(); put(names[pick]); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
  }, true);
  list.addEventListener("mousedown", e => e.preventDefault());      /* keep the focus in the box */
  list.addEventListener("click", e => { const b = e.target.closest("[data-n]"); if (b) put(b.dataset.n); });
  return close;
}
