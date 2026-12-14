/* 1v1 race chat (rev 1.64.0, user 2026-12-14: live only, typed messages). Anyone watching a live 1v1
   can type a short line under the race; it goes out as a live event { type "chat", take, text, by } and
   is never saved in a player's file. In the cloud the Worker (cloud 1.2) checks the length and stamps
   `by` from the sender's code; on a shared folder it is the page's own glass name. Lines a page heard in
   the last two minutes (the live window) show when it opens the race late. */

import * as C from "./config.js";
import { S, findParticipant } from "./model.js";
import { $, esc } from "./util.js";
import { emit, onLive } from "./live.js";

const lines = new Map();               /* take id -> [{ id, by, text, at }] */
let take = "", lastSent = 0;

const clean = s => String(s || "").replace(/[<>]/g, "").replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, C.DUEL.chatMax);
const who = () => S.mine || S.me || "";

export function initDuelChat() {
  onLive("chat", ev => {
    if (!ev || typeof ev.take !== "string") return;
    add(ev.take, { id: String(ev.id), by: clean(ev.by).slice(0, 40), text: clean(ev.text).trim(), at: Number(ev.at) || Date.now() });
  });
  $("dcForm").addEventListener("submit", e => { e.preventDefault(); send(); });
  $("dcText").addEventListener("keydown", e => { if (e.key === "Escape") e.stopPropagation(); });
}

/* The stage shows race `id` (or nothing). */
export function chatShow(id) {
  take = id || "";
  for (const [k, list] of lines) if (!list.length || Date.now() - list[list.length - 1].at > 10 * 60000) lines.delete(k);
  $("duelChat").hidden = !take;
  if (take) { $("dcText").value = ""; paint(true); }
}

function add(k, line) {
  if (!line.text) return;
  const list = lines.get(k) || [];
  if (list.some(l => l.id === line.id)) return;
  list.push(line);
  list.sort((a, b) => a.at - b.at);
  if (list.length > 60) list.splice(0, list.length - 60);
  lines.set(k, list);
  if (k === take) paint(false);
}

function paint(jump) {
  const el = $("dcList"), list = lines.get(take) || [], me = who();
  const near = jump || el.scrollHeight - el.scrollTop - el.clientHeight < 30;
  el.innerHTML = list.length ? list.map(l => {
    const p = findParticipant(l.by);
    return '<li class="' + (l.by === me ? "mine" : "") + '"><i class="dot" style="background:' + esc(p && p.color || "#8a9bb0") + '"></i><b>' + esc(l.by || "?") + '</b> ' + esc(l.text) + '</li>';
  }).join("") : '<li class="dc-empty">No messages yet. Cheer them on.</li>';
  if (near) el.scrollTop = el.scrollHeight;
  const can = !!who();
  $("dcText").disabled = !can; $("dcSend").disabled = !can;
  $("dcText").placeholder = can ? "Say something" : "Pick your glass to chat";
}

function send() {
  const text = clean($("dcText").value).trim(), me = who();
  if (!text || !take || !me) return;
  if (Date.now() - lastSent < C.DUEL.chatGap) return;                  /* one line every chatGap ms */
  lastSent = Date.now();
  const ev = emit("chat", { take, text, by: me });
  add(take, { id: ev.id, by: me, text, at: ev.at });
  $("dcText").value = "";
}
