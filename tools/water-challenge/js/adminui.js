/* Admin view (rev 1.65.0; user 2026-12-17: one admin panel for every player value, opened from a
   header button beside the complaints box, admins only). Sections: Balances (bank records with
   shards), Pets, Stats (stat points, mood, training reset, luck), Water (pours on any day, so
   streaks re-count; day goals; away days), Profile (colour, message) and Log (every admin change,
   with Undo). Rules: js/adjust.js and shop.js (records), js/admin.js (direct edits). */

import * as C from "./config.js";
import { S, totalOn, personalGoal, metGoal } from "./model.js";
import * as store from "./store.js";
import { $, esc, todayKey, shiftKey, prettyTime, has, spendsBy } from "./util.js";
import { petLabel, rarityLabel, penOf, isReward } from "./pets.js";
import { balance, shellBalance, shards, bankAdjust, bankBlock, adminAdjust, adjBlock, adminUndo, undoBlock, shellRuns, shellAward } from "./shop.js";
import { statsOf, baseStats, rating, rankOf, canRace, byRank } from "./race.js";
import { moodOf, moodName } from "./train.js";
import { luckOf } from "./luck.js";
import { holdsDragon } from "./dragon.js";
import { undoneIds, undoable } from "./adjust.js";
import * as A from "./admin.js";
import { setMsg, ui, ensureIcons } from "./ui.js";

const SECS = [["bal", "Balances"], ["pets", "Pets"], ["stats", "Stats"], ["water", "Water"], ["profile", "Profile"], ["log", "Log"]];
const STATS = C.RACE_STATS, BINS = C.PET_BINS;
const DAYS = 14;
let hooks = null, who = "", sec = "bal", statPet = -1, waterEnd = "", logAll = false, dirty = false, drawn = "";

const person = () => S.participants.find(p => p.name === who) || null;
const alive = (p, k) => has(p.pets, k) && !(p.graves && has(p.graves, k));
const num = v => { const t = String(v ?? "").trim(); return t === "" ? 0 : /^[+-]?\d+$/.test(t) ? Number(t) : NaN; };
const shortDay = d => new Date(d + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const signed = (n, unit) => (n > 0 ? "+" : "&minus;") + Math.abs(n) + (unit ? " " + unit + (Math.abs(n) === 1 ? "" : "s") : "");
const card = (title, body, cls = "") => '<div class="adm-card ' + cls + '"><h3>' + title + '</h3>' + body + '</div>';
const box = (k, ph, w = "") => '<input class="txt sm adm-num' + w + '" type="text" inputmode="numeric" maxlength="6" data-k="' + k + '" placeholder="' + ph + '">';
const val = k => { const el = document.querySelector('#admBody [data-k="' + k + '"]'); return el ? el.value : ""; };

export function initAdmin(h) {
  hooks = h;
  const v = $("view-admin");
  $("admTabs").innerHTML = SECS.map(([k, t]) => '<button type="button" class="adm-tab" role="tab" data-sec="' + k + '">' + t + '</button>').join("");
  $("admTabs").addEventListener("click", e => { const b = e.target.closest("[data-sec]"); if (b) { sec = b.dataset.sec; dirty = false; renderAdmin(); } });
  $("admWho").addEventListener("change", () => { who = $("admWho").value; statPet = -1; dirty = false; renderAdmin(); });
  v.addEventListener("input", e => {
    if (!e.target.closest("#admBody") || !e.target.matches("input, select, textarea")) return;
    dirty = true;
    const row = e.target.closest(".adm-pour, .adm-goal");                /* Save shows once a pour or goal is changed */
    if (row) row.classList.add("edit");
  });
  v.addEventListener("change", e => {
    if (e.target.id === "admEnd" && e.target.value) { waterEnd = e.target.value > todayKey() ? todayKey() : e.target.value; dirty = false; renderAdmin(); }
    if (e.target.id === "admHue") { const s = $("admHueSw"); if (s) s.style.background = "hsl(" + e.target.value + ",62%,58%)"; }
  });
  v.addEventListener("click", e => { const b = e.target.closest("[data-act]"); if (b && v.contains(b)) act(b); });
  v.addEventListener("keydown", e => {               /* Enter in a box presses its section's main button */
    if (e.key !== "Enter" || !e.target.matches("#admBody input")) return;
    const go = e.target.closest("[data-go]");
    const b = go && go.querySelector('[data-act="' + go.dataset.go + '"]');
    if (b) { e.preventDefault(); act(b); }
  });
}

/* ---- drawing ------------------------------------------------------------------- */
export function renderAdmin() {
  if (!ui.admin) { hooks.openTab("today"); return; }
  ensureIcons();
  const names = S.participants.map(p => p.name).sort((a, b) => a.localeCompare(b));
  if (!names.includes(who)) who = names.includes(S.mine) ? S.mine : names[0] || "";
  const opts = names.map(n => '<option value="' + esc(n) + '"' + (n === who ? " selected" : "") + '>' + esc(n) + '</option>').join("");
  if ($("admWho").innerHTML !== opts) $("admWho").innerHTML = opts;
  $("admWho").value = who;
  for (const b of $("admTabs").children) b.setAttribute("aria-selected", String(b.dataset.sec === sec));
  if (!waterEnd) waterEnd = todayKey();
  const key = [who, sec, S.dataVer, todayKey(), statPet, waterEnd, logAll].join("|");
  if (key === drawn) return;
  if (dirty && drawn.startsWith(who + "|" + sec + "|")) return;         /* new data while typing: keep the boxes */
  drawn = key; dirty = false;
  const p = person();
  $("admBody").innerHTML = !p ? '<p class="hint">No players yet.</p>' : ({ bal, pets, stats, water, profile, log })[sec](p);
}
const redraw = () => { drawn = ""; dirty = false; renderAdmin(); };

function bal(p) {
  const n = shards(p);
  const now = '<div class="adm-bal"><span><span class="coin"></span><b>' + balance(p) + '</b> tokens</span><span><span class="shellico"></span><b>' + shellBalance(p) + '</b> shells</span></div>' +
    '<div class="adm-shards">' + BINS.map((b, i) => '<span><b>' + n[i] + '</b> ' + esc(b.name) + '</span>').join("") + '</div>';
  const change = '<div class="adm-form" data-go="bank">' +
    '<label>Tokens ' + box("tokens", "&plusmn;") + '</label><label>Shells ' + box("shells", "&plusmn;") + '</label>' +
    BINS.map((b, i) => '<label>' + esc(b.name) + ' shards ' + box("sh" + i, "&plusmn;") + '</label>').join("") +
    '<label class="adm-wide">Note <input class="txt sm" type="text" maxlength="' + C.BANK.note + '" data-k="note" placeholder="Optional"></label>' +
    '<button type="button" class="btn primary small" data-act="bank">Apply</button></div>' +
    '<p class="hint">A minus takes away. Token and shell changes show in Happenings.</p>';
  return '<div class="adm-grid">' + card("Now", now) + card("Give or take", change, "adm-span2") + '</div>' +
    card("Balance changes", logList([p], s => s.kind === C.BANK.kind));
}

function pets(p) {
  const kinds = [...new Set([...Object.keys(p.pets || {}), ...Object.keys(p.graves || {})].map(Number))].filter(k => k >= 0 && k < C.PET_MAX)
    .sort((a, b) => penOf(a) - penOf(b) || a - b);
  const worn = store.petKindFor(p);
  const rows = kinds.map(k => {
    const up = alive(p, k), status = up ? (k === worn ? '<span class="pill good">in the glass</span>' : '<span class="pill">alive</span>') : '<span class="pill bad">buried</span>';
    const btn = (a, t, cls = "") => '<button type="button" class="btn small ' + cls + '" data-act="' + a + '" data-k="' + k + '">' + t + '</button>';
    const acts = k === C.MYSTERY_KIND ? (up ? btn("dragon", "Send away") : "")
      : up ? (k !== worn ? btn("wear", "Wear") : "") + btn("bury", "Bury") + btn("take", "Take away", "danger")
      : btn("revive", "Bring back") + btn("take", "Take away", "danger");
    return '<li><i class="pi pi-' + k + '"></i><span class="adm-pet"><b>' + esc(petLabel(k)) + '</b><small class="dim">' + esc(rarityLabel(k)) +
      (penOf(k) ? ' &middot; pen ' + penOf(k) : '') + '</small></span>' + status + '<span class="adm-acts">' + acts + '</span></li>';
  }).join("");
  const can = [];
  for (let k = 0; k < C.PET_MAX; k++) if (!alive(p, k) && penOf(k) > 0 && !isReward(k) && k !== C.MYSTERY_KIND) can.push(k);
  const groups = [1, 2, 3].map(pen => {
    const list = can.filter(k => penOf(k) === pen);
    return list.length ? '<optgroup label="' + C.PEN_LABELS[pen] + '">' + list.map(k => '<option value="' + k + '">' + esc(petLabel(k)) + ' (' + esc(rarityLabel(k)) +
      (p.graves && has(p.graves, k) ? ', buried' : '') + ')</option>').join("") + '</optgroup>' : "";
  }).join("");
  const give = '<div class="adm-form" data-go="give"><label class="adm-wide">Pet <select class="txt sm" data-k="kind">' + groups + '</select></label>' +
    '<label class="adm-wide">Colour <span class="adm-hue"><input id="admHue" type="range" min="0" max="359" value="200" data-k="hue" aria-label="Pet colour">' +
    '<i id="admHueSw" class="dot" style="background:hsl(200,62%,58%)"></i></span></label>' +
    '<button type="button" class="btn primary small" data-act="give">Give</button></div>' +
    '<p class="hint">A buried pet comes back with its own colour. The two pen rewards come and go with their pens.</p>';
  return '<div class="adm-grid">' + card(kinds.length + " pets", kinds.length ? '<ul class="adm-pets">' + rows + '</ul>' : '<p class="dim">No pets yet.</p>', "adm-span2") +
    card("Give a pet", can.length ? give : '<p class="dim">Every pen pet is alive.</p>') + '</div>' +
    (holdsDragon(p) ? '<p class="hint">Sending the dragon away keeps its hoard.</p>' : '');
}

function stats(p) {
  const racers = byRank(p, Object.keys(p.pets || {}).map(Number).filter(k => alive(p, k) && canRace(k)));
  const L = luckOf(p);
  const luck = card("Luck", '<p><b>' + Math.round(L.pts) + '</b> of ' + C.LUCK.full + ' <span class="dim">&middot; +' + Math.round(L.share * C.LUCK.boost.race * 100) + '% on house race and 1v1 wins</span></p>' +
    '<div class="adm-form" data-go="luck"><label>Set to ' + box("luck", "0-" + C.LUCK.full) + '</label><button type="button" class="btn small" data-act="luck">Set luck</button></div>');
  if (!racers.length) return '<div class="adm-grid">' + card("Pets", '<p class="dim">No racing pets.</p>', "adm-span2") + luck + '</div>';
  if (!racers.includes(statPet)) statPet = racers.includes(store.petKindFor(p)) ? store.petKindFor(p) : racers[0];
  const k = statPet, me = statsOf(p, k), base = baseStats(k), m = moodOf(p, k);
  const strip = '<div class="race-pets adm-strip" style="--per:' + Math.ceil(racers.length / 3) + '">' + racers.map(x => '<button type="button" class="race-pet' + (x === k ? ' on' : '') + '" data-act="spet" data-k="' + x + '" title="' +
    esc(petLabel(x)) + '"><i class="pi pi-' + x + '"></i><span class="rl">' + rankOf(statsOf(p, x).st) + '</span></button>').join("") + '</div>';
  const table = '<div data-go="stat"><table class="adm-tab"><thead><tr><th>Stat</th><th>Species</th><th>Now</th><th>Change</th></tr></thead><tbody>' +
    STATS.map((s, i) => '<tr><td>' + s + '</td><td class="dim">' + base[i] + '</td><td><b>' + me.st[i] + '</b></td><td>' + box("st" + i, "&plusmn;") + '</td></tr>').join("") +
    '</tbody></table><div class="adm-form"><label class="adm-wide">Note <input class="txt sm" type="text" maxlength="' + C.ADMIN.note + '" data-k="note" placeholder="Optional"></label>' +
    '<button type="button" class="btn primary small" data-act="stat">Apply</button></div></div>';
  const mood = '<div class="adm-form" data-go="mood"><label class="adm-wide">Mood <select class="txt sm" data-k="mood">' +
    C.MOODS.map((t, i) => '<option value="' + (i - 2) + '"' + (i - 2 === m ? ' selected' : '') + '>' + t + '</option>').join("") + '</select></label>' +
    '<button type="button" class="btn small" data-act="mood">Set mood</button></div>' +
    '<div class="adm-form"><button type="button" class="btn small danger" data-act="reset">Reset training</button></div>' +
    '<p class="hint">A reset puts the stats back to the species&rsquo; values. Races, wins and tricks stay.</p>';
  return strip + '<div class="adm-grid">' +
    card(esc(petLabel(k)) + ' <span class="dim">&middot; rank ' + rankOf(me.st) + ' &middot; rating ' + rating(me.st) + ' &middot; ' + me.sessions + ' sessions</span>', table, "adm-span2") +
    card("Mood: " + moodName(m), mood) + luck + '</div>';
}

function water(p) {
  const today = todayKey(), now = new Date().toTimeString().slice(0, 5), runs = shellRuns(p);
  const add = '<div class="adm-form" data-go="pour"><label>Day <input class="txt sm" type="date" max="' + today + '" value="' + waterEnd + '" data-k="pday"></label>' +
    '<label>Time <input class="txt sm" type="time" value="' + now + '" data-k="ptime"></label><label>Oz ' + box("poz", "oz") + '</label>' +
    '<button type="button" class="btn primary small" data-act="pour">Add pour</button></div>' +
    '<p class="hint">Streaks, goals and shells re-count from the pours. A pour today counts like any other, rolls and drownings too.</p>';
  const days = Array.from({ length: DAYS }, (_, i) => shiftKey(waterEnd, -i));
  const byDay = {};
  for (const e of p.entries || []) if (days.includes(e.date)) (byDay[e.date] ||= []).push(e);
  const rows = days.map(d => {
    const list = (byDay[d] || []).sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
    const total = totalOn(p, d), goal = personalGoal(p, d), met = total > 0 && metGoal(total, goal);
    const pours = list.length ? list.map(e => '<span class="adm-pour" data-go="opour"><span class="dim">' + esc(String(e.ts).slice(11, 16)) + '</span>' +
      '<input class="txt sm adm-num" type="text" inputmode="decimal" maxlength="5" value="' + Number(e.oz) + '" data-k="oz:' + esc(e.eid) + '" aria-label="Ounces">' +
      '<button type="button" class="btn small" data-act="opour" data-e="' + esc(e.eid) + '">Save</button>' +
      '<button type="button" class="adm-x" data-act="dpour" data-e="' + esc(e.eid) + '" title="Delete this pour" aria-label="Delete this pour">&times;</button></span>').join("") : '<span class="dim">no pours</span>';
    const goalCell = d < today ? '<span class="adm-goal" data-go="goal"><input class="txt sm adm-num" type="text" inputmode="numeric" maxlength="4" value="' + Math.round(goal) + '" data-k="g:' + d + '" aria-label="Goal">' +
      '<button type="button" class="btn small" data-act="goal" data-d="' + d + '">Set</button></span>'
      : '<span title="Today&rsquo;s goal is worked out from the last days">' + Math.round(goal) + '</span>';
    const run = runs[d] ? 'day ' + runs[d] + ' <span class="dim">&middot; +' + shellAward(runs[d]) + '</span>' : '<span class="dim">&ndash;</span>';
    return '<tr class="' + (met ? 'met' : '') + '"><td>' + shortDay(d) + '</td><td class="adm-pours">' + pours + '</td><td><b>' + Math.round(total * 10) / 10 + '</b>' + (met ? ' <span class="pill good">goal</span>' : '') +
      '</td><td>' + goalCell + '</td><td>' + run + '</td></tr>';
  }).join("");
  const nav = '<div class="adm-nav"><button type="button" class="btn small" data-act="older">&lsaquo; Older</button>' +
    '<label>Up to <input id="admEnd" class="txt sm" type="date" max="' + today + '" value="' + waterEnd + '"></label>' +
    '<button type="button" class="btn small" data-act="newer"' + (waterEnd >= today ? ' disabled' : '') + '>Newer &rsaquo;</button></div>';
  const away = (p.away || []).map(a => '<li>' + shortDay(a[0]) + ' &ndash; ' + (a[1] ? shortDay(a[1]) : 'still away') +
    ' <button type="button" class="adm-x" data-act="daway" data-d="' + esc(a[0]) + '" title="Remove" aria-label="Remove these away days">&times;</button></li>').join("");
  const awayForm = '<div class="adm-form" data-go="away"><label>From <input class="txt sm" type="date" data-k="afrom"></label><label>To <input class="txt sm" type="date" data-k="ato"></label>' +
    '<button type="button" class="btn small" data-act="away">Add</button></div><p class="hint">Leave &ldquo;To&rdquo; blank for still away.</p>';
  return '<div class="adm-grid">' + card("Add a pour", add, "adm-span2") + card("Away days", (away ? '<ul class="adm-away">' + away + '</ul>' : '<p class="dim">None.</p>') + awayForm) + '</div>' +
    card("Days", nav + '<div class="adm-scroll"><table class="adm-tab adm-days"><thead><tr><th>Day</th><th>Pours (oz)</th><th>Total</th><th>Goal</th><th>Streak</th></tr></thead><tbody>' + rows + '</tbody></table></div>');
}

function profile(p) {
  const msg = p.msg && p.msg.text ? '<p>&ldquo;' + esc(p.msg.text) + '&rdquo;</p><button type="button" class="btn small danger" data-act="msg">Take it down</button>' : '<p class="dim">No message up.</p>';
  const colour = '<div class="adm-form" data-go="color"><label>Glass colour <input type="color" value="' + esc(p.color) + '" data-k="color"></label>' +
    '<button type="button" class="btn small" data-act="color">Save</button></div>';
  const info = '<dl class="adm-info"><dt>Joined</dt><dd>' + esc(p.created || "?") + '</dd><dt>Goal today</dt><dd>' + Math.round(personalGoal(p, todayKey())) + ' oz</dd>' +
    '<dt>Last saved by</dt><dd>' + esc(p.writerUser || "?") + ' <span class="dim">' + esc(p.writerVersion || "") + '</span></dd></dl>' +
    '<p class="hint">Personal hats are set in Settings.</p>';
  return '<div class="adm-grid">' + card("Glass", colour) + card("Message", msg) + card("About", info) + '</div>';
}

function log() {
  const list = logAll ? S.participants : [person()].filter(Boolean);
  return '<div class="adm-nav"><button type="button" class="btn small' + (logAll ? '' : ' primary') + '" data-act="logme">' + esc(who) + '</button>' +
    '<button type="button" class="btn small' + (logAll ? ' primary' : '') + '" data-act="logall">Everyone</button></div>' +
    card("Admin changes", logList(list, s => s.kind === C.BANK.kind || (s.kind === C.ADMIN.kind && s.role !== "undo"), 60));
}

/* Rows of admin records, newest first, with Undo where it applies. */
function logList(people, keep, max = 20) {
  const rows = [];
  for (const p of people) {
    const gone = undoneIds(p);
    for (const s of [...spendsBy(p, C.BANK.kind), ...spendsBy(p, C.ADMIN.kind)]) if (keep(s)) rows.push({ p, s, gone: gone.has(s.id) });
  }
  rows.sort((a, b) => String(b.s.at).localeCompare(String(a.s.at)));
  if (!rows.length) return '<p class="dim">Nothing yet.</p>';
  return '<ul class="adm-log">' + rows.slice(0, max).map(({ p, s, gone }) => '<li class="' + (gone ? 'gone' : '') + '"><span class="dim">' + esc(prettyTime(s.at)) + '</span> ' +
    (people.length > 1 ? '<b>' + esc(p.name) + '</b> ' : '') + '<span class="adm-what">' + recordText(s) + '</span>' +
    (s.note ? ' <span class="dim">&middot; ' + esc(s.note) + '</span>' : '') + (s.by ? ' <span class="dim">&middot; by ' + esc(s.by) + '</span>' : '') +
    (gone ? ' <span class="pill">undone</span>' : undoable(s) ? ' <button type="button" class="btn small" data-act="undo" data-p="' + esc(p.name) + '" data-id="' + esc(s.id) + '">Undo</button>' : '') +
    '</li>').join("") + '</ul>';
}
function recordText(s) {
  const pet = 'the ' + esc(petLabel(Number(s.pet)));
  if (s.kind === C.BANK.kind) {
    const bits = [[Number(s.tokens), "token"], [Number(s.shells), "shell"], ...BINS.map((b, i) => [Array.isArray(s.shards) ? Number(s.shards[i]) : 0, b.name + " shard"])]
      .filter(x => x[0]).map(([n, u]) => signed(n, u));
    return bits.join(", ") || "no change";
  }
  if (s.role === "stat") return (Array.isArray(s.d) ? s.d.map((v, i) => v ? STATS[i] + " " + signed(v) : "").filter(Boolean).join(", ") : "") + " for " + pet;
  if (s.role === "reset") return "reset " + pet + "&rsquo;s training";
  if (s.role === "mood") return "set " + pet + "&rsquo;s mood to " + esc(moodName(Number(s.m) || 0));
  if (s.role === "luck") return "set luck to " + Number(s.pts);
  return esc(s.what || "changed something");
}

/* ---- actions ------------------------------------------------------------------- */
async function done(err, okText) {
  if (err) { setMsg(err, false); return; }
  setMsg(okText, true);
  redraw();
}
const after = () => hooks.settle();

async function saveRecord(fn, block, okText) {
  const why = block();
  if (why) { setMsg(why, false); return; }
  let ok = null, err = "";
  dirty = false;
  await store.serial(async () => {
    const q = person();
    err = q ? block(q) : "That player is gone.";
    if (err) return;
    ok = await fn(q);
    if (ok) await hooks.settle();
  });
  done(ok ? "" : err || "Couldn't save. Try again.", okText);
}

async function act(b) {
  if (!ui.admin || !hooks.guard()) return;
  const a = b.dataset.act, k = Number(b.dataset.k), p = person();
  if (a === "spet") { statPet = k; dirty = false; renderAdmin(); return; }
  if (a === "older" || a === "newer") { const t = shiftKey(waterEnd, a === "older" ? -DAYS : DAYS); waterEnd = t > todayKey() ? todayKey() : t; dirty = false; renderAdmin(); return; }
  if (a === "logme" || a === "logall") { logAll = a === "logall"; renderAdmin(); return; }
  if (!p) return;
  const name = p.name, ask = (title, text, ok) => hooks.askConfirm(title, text, ok);

  if (a === "bank") {
    const t = num(val("tokens")), sh = num(val("shells")), sd = BINS.map((_, i) => num(val("sh" + i))), note = val("note");
    if ([t, sh, ...sd].some(Number.isNaN)) { setMsg("Whole numbers only, minus to take.", false); return; }
    return saveRecord(q => bankAdjust(q, t, sh, note, sd), (q = p) => bankBlock(q, t, sh, sd), name + "'s balances changed.");
  }
  if (a === "stat") {
    const d = STATS.map((_, i) => num(val("st" + i))), f = { pet: statPet, d }, note = val("note");
    if (d.some(Number.isNaN)) { setMsg("Whole numbers only, minus to take.", false); return; }
    return saveRecord(q => adminAdjust(q, "stat", f, note), (q = p) => adjBlock(q, "stat", f), "The " + petLabel(statPet) + "'s stats changed.");
  }
  if (a === "mood") { const f = { pet: statPet, m: Number(val("mood")) }; return saveRecord(q => adminAdjust(q, "mood", f), (q = p) => adjBlock(q, "mood", f), "Mood set."); }
  if (a === "luck") {
    const f = { pts: num(val("luck")) };
    if (String(val("luck")).trim() === "") { setMsg("Type a number.", false); return; }
    return saveRecord(q => adminAdjust(q, "luck", f), (q = p) => adjBlock(q, "luck", f), name + "'s luck set to " + f.pts + ".");
  }
  if (a === "reset") {
    const f = { pet: statPet };
    if (!(await ask("Reset the " + petLabel(statPet) + "'s training?", "Its stats go back to the species' values. Races, wins and tricks stay. Undo brings the training back.", "Reset"))) return;
    return saveRecord(q => adminAdjust(q, "reset", f), (q = p) => adjBlock(q, "reset", f), "The " + petLabel(statPet) + "'s training was reset.");
  }
  if (a === "undo") {
    const owner = S.participants.find(x => x.name === b.dataset.p), id = b.dataset.id;
    if (!owner) return;
    if (!(await ask("Undo this change?", "It stops counting for " + owner.name + ". The record stays in the log.", "Undo"))) return;
    let ok = null, err = "";
    await store.serial(async () => {
      const q = S.participants.find(x => x.name === owner.name);
      err = q ? undoBlock(q, id) : "That player is gone.";
      if (err) return;
      ok = await adminUndo(q, id);
      if (ok) await hooks.settle();
    });
    return done(ok ? "" : err || "Couldn't save. Try again.", "Undone.");
  }

  /* direct edits */
  dirty = false;
  if (a === "pour") return done(await A.addPour(name, val("pday"), val("ptime"), val("poz"), after), "Pour added for " + name + ".");
  if (a === "opour") return done(await A.editPour(name, b.dataset.e, val("oz:" + b.dataset.e), after), "Pour changed.");
  if (a === "dpour") { if (!(await ask("Delete this pour?", "It comes off " + name + "'s day, streak and goals.", "Delete"))) return; return done(await A.deletePour(name, b.dataset.e, after), "Pour deleted."); }
  if (a === "goal") { const g = num(val("g:" + b.dataset.d)); return done(await A.setDayGoal(name, b.dataset.d, Number.isNaN(g) ? -1 : g, after), "Goal set."); }
  if (a === "away") return done(await A.addAway(name, val("afrom"), val("ato"), after), "Away days added.");
  if (a === "daway") { if (!(await ask("Remove these away days?", "Those days count as play days again.", "Remove"))) return; return done(await A.removeAway(name, b.dataset.d, after), "Away days removed."); }
  if (a === "give") return done(await A.givePet(name, Number(val("kind")), Number(val("hue")), after), "Pet given.");
  if (a === "wear") return done(await A.wearPet(name, k, after), "The " + petLabel(k) + " is in the glass.");
  if (a === "revive") return done(await A.revivePet(name, k, after), "The " + petLabel(k) + " is back.");
  if (a === "bury") { if (!(await ask("Bury the " + petLabel(k) + "?", "It is not a drowning: its stats stay. Bring it back any time.", "Bury"))) return; return done(await A.buryPet(name, k, after), "Buried."); }
  if (a === "take") { if (!(await ask("Take away the " + petLabel(k) + "?", "It leaves " + name + "'s pen and graves. Give it back to undo.", "Take away"))) return; return done(await A.takePet(name, k, after), "Taken away."); }
  if (a === "dragon") { if (!(await ask("Send the dragon away?", name + " keeps the hoard.", "Send away"))) return; return done(await A.sendDragon(name, after), "The dragon left."); }
  if (a === "color") return done(await A.setColor(name, val("color"), after), "Colour saved.");
  if (a === "msg") { if (!(await ask("Take down " + name + "'s message?", "", "Take it down"))) return; return done(await A.takeDownMsg(name, after), "Message taken down."); }
}
