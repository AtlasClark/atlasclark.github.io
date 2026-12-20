/* The Training tab (rev 1.57.0): pick a pet, pick a facility, train. Energy comes from
   today's water. The crew helps at random facilities; tricks are bought here too.
   Rules in train.js, saving in shop.js (trainPlay, treatPlay, learnTrick, setCrew). */

import * as C from "./config.js";
import { findParticipant } from "./model.js";
import * as store from "./store.js";
import { $, esc, has, prettyTime, todayKey } from "./util.js";
import { statsOf, rating, rankOf, aptitude, canRace, DIST_WEIGHTS, byRank } from "./race.js";
import { energyOf, facilities, crewOf, crewPicked, bondOf, crewLift, moodOf, moodName, preview, trainBlock, trainsOf, sessionsOn, crewHelp, crewBoost, crewRanked } from "./train.js";
import { trainPlay, treatBlock, treatPlay, learnBlock, learnTrick, setCrew, topClass } from "./shop.js";
import { petLabel, rarityLabel, petBinIndex, penOf } from "./pets.js";
import { setMsg, ensureIcons, ui, render, setHtml, purseHtml } from "./ui.js";
import { shopFor } from "./shopui.js";
import { startTour } from "./tour.js";

const T = C.TRAIN, STATS = C.RACE_STATS, KEY = "awc-train";
let hooks = null, busy = false, flash = null, crewEdit = null;
const pick = { pet: -1, fac: 1 };
try {
  const o = JSON.parse(localStorage.getItem(KEY)) || {};
  if (Number(o.pet) >= 0) pick.pet = Number(o.pet);
  if (Number(o.fac) >= 0 && Number(o.fac) < STATS.length) pick.fac = Number(o.fac);
} catch { }
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(pick)); } catch { } };
const fresh = p => findParticipant(p.name) || p;
const alive = (p, k) => has(p.pets, k) && !(p.graves && has(p.graves, k));
const racers = p => Object.keys(p.pets || {}).map(Number).filter(k => k >= 0 && k < C.PET_MAX && canRace(k) && alive(p, k)).sort((a, b) => a - b);   /* byRank in renderTrain */
const MOOD_CLS = ["m0", "m1", "m2", "m3", "m4"];
const fmt = v => (Math.round(v * 10) / 10).toString();
const prettyDay = d => new Date(d + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });

const TOUR_KEY = "awc-train-tour";
const toured = () => { try { return localStorage.getItem(TOUR_KEY) === "1"; } catch { return true; } };

export function initTrain(h) {
  hooks = h;
  $("trTour").addEventListener("click", tour);
  $("trGuideBtn").addEventListener("click", openGuide);
  $("trGuide").addEventListener("click", e => {
    if (e.target === $("trGuide") || e.target.closest("[data-g=close]")) $("trGuide").close();     /* the backdrop or the X */
    else if (e.target.closest("[data-g=tour]")) { $("trGuide").close(); tour(); }
  });
  $("trPets").addEventListener("click", e => {
    const b = e.target.closest("[data-pet]");
    if (!b || busy) return;
    pick.pet = Number(b.dataset.pet); flash = null; keep(); renderTrain();
  });
  $("trFacs").addEventListener("click", e => {
    const b = e.target.closest("[data-fac]");
    if (!b || busy) return;
    const f = Number(b.dataset.fac);
    if (f === pick.fac && e.detail === 2) { go(); return; }               /* a double click trains */
    pick.fac = f; keep(); renderTrain();
  });
  $("trGo").addEventListener("click", go);
  $("trCard").addEventListener("click", e => { if (e.target.closest("[data-act=treat]")) treat(); });
  $("trBalance").addEventListener("click", e => { if (e.target.closest("[data-act=whoami]")) hooks.whoAmI(); });
  $("trCrew").addEventListener("click", e => {
    const b = e.target.closest("[data-act]"), x = e.target.closest("[data-crew]");
    if (x && crewEdit) {
      const k = Number(x.dataset.crew);
      if (crewEdit.has(k)) crewEdit.delete(k); else if (crewEdit.size < T.crewMax) crewEdit.add(k);
      renderTrain(); return;
    }
    if (!b) return;
    if (b.dataset.act === "edit") { const p = shopFor(); crewEdit = new Set(p ? crewOf(p) : []); renderTrain(); }
    else if (b.dataset.act === "best") { const p = shopFor(); if (p && crewEdit) { crewEdit = new Set(crewRanked(p).slice(0, T.crewMax).map(x => x.k)); renderTrain(); } }
    else if (b.dataset.act === "cancel") { crewEdit = null; renderTrain(); }
    else if (b.dataset.act === "save") saveCrew();
  });
  $("trTricks").addEventListener("click", e => {
    const b = e.target.closest("[data-trick]");
    if (b) learn(b.dataset.trick, Number(b.dataset.slot));
  });
}

/* ---- rendering ---------------------------------------------------------------- */
export function renderTrain() {
  ensureIcons();
  const p = shopFor();
  $("trTour").classList.toggle("new", !toured());
  $("trGrid").hidden = !p;
  setHtml("trBalance", purseHtml(p));
  if (!p) return;
  const kinds = byRank(p, racers(p));
  if (!kinds.includes(pick.pet)) { const worn = store.petKindFor(p); pick.pet = kinds.includes(worn) ? worn : kinds.length ? kinds[0] : -1; }
  renderEnergy(p);
  const k = pick.pet;
  $("trPets").style.setProperty("--per", Math.ceil(kinds.length / 3));
  setHtml("trPets", kinds.length ? kinds.map(x => {
    const st = statsOf(p, x), m = moodOf(p, x);
    return '<button type="button" class="race-pet' + (x === k ? ' on' : '') + '" data-pet="' + x + '" title="' + esc(petLabel(x)) +
           ' &middot; rank ' + rankOf(st.st) + ' &middot; rating ' + rating(st.st) + ' &middot; ' + moodName(m) + '">' +
           '<i class="pi pi-' + x + '"></i><span class="rl">' + rankOf(st.st) + '</span><span class="tr-md ' + MOOD_CLS[m + 2] + '"></span></button>';
  }).join("") : '<p class="dim">No pet to train yet. Reach a goal to roll one.</p>');
  if (k < 0) { for (const id of ["trCard", "trFacs", "trCrew", "trTricks"]) setHtml(id, ""); $("trGo").disabled = true; return; }
  renderCard(p, k);
  renderFacs(p, k);
  renderCrew(p, k);
  renderTricks(p, k);
  renderFeed(p);
}

function renderEnergy(p) {
  const e = energyOf(p), left = Math.max(0, e.left), pct = Math.round(left / T.energyMax * 100), fill = Math.round(e.earned / T.energyMax * 100);
  setHtml("trEnergy", '<div class="tr-en-top"><b>Energy</b><span class="tr-en-n">' + left + '<small> / ' + T.energyMax + '</small></span></div>' +
    '<div class="tr-en-bar" title="' + e.earned + ' earned today, ' + e.used + ' used"><i class="earned" style="width:' + fill + '%"></i><i class="left" style="width:' + pct + '%"></i></div>' +
    '<p class="tr-en-note">' + (e.goal > 0
      ? (e.earned >= T.energyMax ? 'Goal met: full energy today.' : 'Today&rsquo;s water: ' + fmt(e.total) + ' of ' + fmt(e.goal) + ' oz. Drink to fill it up.')
      : 'No goal today, so no energy.') + ' <span class="dim">&middot; ' + sessionsOn(p) + ' session' + (sessionsOn(p) === 1 ? '' : 's') + ' today</span></p>');
}

function renderCard(p, k) {
  const me = statsOf(p, k), m = moodOf(p, k), tier = penOf(k) > 0 ? petBinIndex(k) : 4, pv = preview(p, k, pick.fac);
  const kindOf = penOf(k) > 0 ? rarityLabel(k) : k === C.MYSTERY_KIND ? "One of a kind" : "Pen reward";
  const pop = flash && flash.k === k && Date.now() - flash.t < 2600 ? flash : null, why = treatBlock(p, k);
  const top = topClass(me.st, me.tricks);
  setHtml("trCard", '<div class="tr-head"><div class="tr-port' + (pop ? (pop.ok ? ' joy' : ' sad') : '') + '"><i class="pi pi-' + k + '"></i>' +
    (pop ? '<span class="tr-pop' + (pop.ok ? '' : ' bad') + '">' + (pop.ok ? (pop.hit ? 'Great!' : 'Nice!') : 'Oops') + '</span>' : '') + '</div>' +
    '<div class="tr-id"><b>' + esc(petLabel(k)) + '</b> <span class="rar r' + tier + '">' + esc(kindOf) + '</span>' +
    '<div class="tr-tags"><span class="tr-rank" title="Rating ' + rating(me.st) + '">' + rankOf(me.st) + '</span>' +
    '<span class="tr-mood ' + MOOD_CLS[m + 2] + '" title="Mood changes training gains and race speed">' + moodName(m) + '</span>' +
    '<span class="tr-apt" title="How well it suits each distance">' + C.DISTANCES.map(d => d.name + ' <b>' + aptitude(me.st, d.key) + '</b>').join(' &middot; ') + '</span></div>' +
    '<span class="dim">' + me.sessions + ' session' + (me.sessions === 1 ? '' : 's') + ' &middot; ' + me.races + ' race' + (me.races === 1 ? '' : 's') + ', ' + me.wins + ' won &middot; suggested: ' + esc(top.name) + '</span>' +
    (me.reset ? '<span class="tr-reset">Drowned ' + esc(prettyDay(me.reset)) + '. Stats reset</span>' : '') +
    '<div><button type="button" class="btn small muted tr-treat" data-act="treat"' + (why ? ' disabled title="' + esc(why) + '"' : '') + '>' + (why === "One treat a day." ? 'Fed today' : 'Treat &middot; ' + T.treatCost + ' shells') + '</button>' + (why && why !== "Already in a great mood." ? '' : '') + '</div></div></div>' +
    '<div class="tr-stats">' + STATS.map((n, i) => {
      const g = pv.gain[i], got = pop ? Math.round(pop.gain[i] * 10) / 10 : 0;
      return '<div class="trs' + (i === pick.fac ? ' sel' : '') + '"><span>' + n + '</span><div class="bar" title="Species ' + me.base[i] + ' &middot; limit ' + me.cap[i] + '">' +
             '<i style="width:' + me.st[i] + '%"></i>' + (g > 0 ? '<i class="gh" style="left:' + me.st[i] + '%;width:' + Math.min(g, 99 - me.st[i]) + '%"></i>' : '') +
             '<em style="left:' + me.base[i] + '%"></em><em class="cap" style="left:' + me.cap[i] + '%"></em></div><b>' + me.st[i] + '</b>' +
             (got ? '<small class="tr-got ' + (got > 0 ? 'up' : 'dn') + '">' + (got > 0 ? '+' + fmt(got) : '&minus;' + fmt(-got)) + '</small>'
                  : g > 0 ? '<small class="dim">+' + fmt(g) + '</small>' : '<small></small>') + '</div>';
    }).join("") + '</div>');
}

function renderFacs(p, k) {
  const facs = facilities(p), e = energyOf(p);
  setHtml("trFacs", STATS.map((n, f) => {
    const pv = preview(p, k, f), fac = facs[f], fail = Math.round(pv.fail * 100), short = e.left < T.cost[f];
    return '<button type="button" class="tr-fac' + (f === pick.fac ? ' on' : '') + (short ? ' short' : '') + '" data-fac="' + f + '" aria-pressed="' + (f === pick.fac) + '">' +
      '<span class="tf-name">' + esc(C.FACILITIES[f]) + '</span><span class="tf-stat">' + n + '</span>' +
      '<span class="tf-lv" title="Level ' + fac.level + (fac.next ? ' &middot; ' + fac.next + ' more sessions to the next' : ' &middot; top level') + '">' +
        Array.from({ length: T.facMax }, (_, i) => '<i' + (i < fac.level ? ' class="on"' : '') + '></i>').join("") + '</span>' +
      '<span class="tf-crew"' + (pv.crew.length ? ' title="' + esc(pv.crew.map(c => petLabel(c) + ' +' + fmt(crewLift(p, c, f))).join(', ')) + '"' : '') + '>' +
        (pv.crew.length ? 'Crew +' + fmt(pv.lift) : '<span class="dim">no crew</span>') + '</span>' +
      '<span class="tf-gain">' + (pv.capped ? '<span class="dim">' + n + ' maxed</span>' : '+' + fmt(pv.gain[f]) + ' ' + n) +
        (pv.gain[pv.link] > 0 ? ' <span class="dim">+' + fmt(pv.gain[pv.link]) + ' ' + STATS[pv.link] + '</span>' : '') + '</span>' +
      '<span class="tf-foot"><span class="tf-cost">' + T.cost[f] + ' energy</span>' + (fail && !short ? '<span class="tf-fail" title="A fail costs about ' + fmt(pv.loss) + ' ' + n + '">' + fail + '% fail</span>' : '') + '</span></button>';
  }).join(""));
  const why = busy ? "" : trainBlock(p, k, pick.fac);
  $("trGo").disabled = busy || !!why;
  $("trGo").style.setProperty("--pc", p.color);
  setHtml("trGo", busy ? "Training&hellip;" : "Train at the " + esc(C.FACILITIES[pick.fac]) + " &middot; " + T.cost[pick.fac] + " energy");
  $("trNote").textContent = why;
}

function renderCrew(p, k) {
  if (crewEdit) {                                                   /* best first (rev 1.62.0): race help, then stats at 60+ */
    const ranked = crewRanked(p), best = new Set(ranked.slice(0, T.crewMax).filter(x => x.help > 0 || x.special > 0).map(x => x.k));
    const boost = Math.round([...crewEdit].reduce((a, x) => a + crewHelp(p, x), 0) * 10) / 10;
    setHtml("trCrew", '<p class="hint">Pick up to ' + T.crewMax + '. Stronger pets help more, in training and in races. &#9733; marks your best.</p>' +
      '<div class="race-pets tr-pick" style="--per:' + Math.ceil(ranked.length / 3) + '">' + ranked.map(({ k: x, help, special }) => {
        const why = [help > 0 ? '+' + fmt(help) + ' to every stat in races' : '', special ? special + ' stat' + (special === 1 ? '' : 's') + ' at ' + T.specialAt + '+' : ''].filter(Boolean).join(' &middot; ');
        return '<button type="button" class="race-pet' + (crewEdit.has(x) ? ' on' : '') + (best.has(x) ? ' best' : '') + '" data-crew="' + x + '" title="' + esc(petLabel(x)) + (why ? ' &middot; ' + why : '') + '">' +
          '<i class="pi pi-' + x + '"></i><span class="rl">' + (canRace(x) ? rankOf(statsOf(p, x).st) : '&#9733;') + '</span>' +
          '<span class="cb">' + (best.has(x) ? '&#9733; ' : '') + (help > 0 ? '+' + fmt(help) : special ? T.specialAt + '+' : '&ndash;') + '</span></button>';
      }).join("") + '</div>' +
      '<p class="tc-total">In races: <b>+' + fmt(boost) + '</b> to every stat</p>' +
      '<div class="tr-crew-acts"><button type="button" class="btn primary small" data-act="save">Save crew (' + crewEdit.size + ')</button>' +
      '<button type="button" class="btn small" data-act="best">Pick the best</button>' +
      '<button type="button" class="btn muted small" data-act="cancel">Cancel</button></div>');
    return;
  }
  const crew = crewOf(p, k);
  setHtml("trCrew", (crew.length ? '<ul class="tr-crewlist">' + crew.map(c => {
    const b = bondOf(p, c), st = canRace(c) ? statsOf(p, c).st : null;
    const h = crewHelp(p, c);
    return '<li><i class="pi pi-' + c + '"></i><span class="tc-name">' + esc(petLabel(c)) + (b >= T.friendAt ? ' <span class="pill good">friend</span>' : '') +
           '<small class="dim">' + (st ? 'Best at ' + STATS[st.indexOf(Math.max(...st))] : 'Helps out') + (h > 0 ? ' &middot; +' + fmt(h) + ' in races' : '') + '</small></span>' +
           '<span class="tc-bond" title="Bond ' + b + ' of 100. Friends (' + T.friendAt + '+) help ' + Math.round((T.crewFriend - 1) * 100) + '% more."><i style="width:' + b + '%"></i></span></li>';
  }).join("") + '</ul>' : '<p class="dim">No other pets yet.</p>') +
    (crew.length ? '<p class="tc-total">In races: <b>+' + fmt(crewBoost(p, k)) + '</b> to every stat of the ' + esc(petLabel(k)) + '</p>' : '') +
    '<p class="hint">' + (crewPicked(p) ? '' : 'Your best rated pets, until you pick. ') + 'The pet in training sits this out.</p>' +
    '<button type="button" class="btn small" data-act="edit">Change crew</button>');
}

function renderTricks(p, k) {
  const me = statsOf(p, k), slot2 = rating(me.st) >= C.TRICK_SLOT2;
  const slotLine = i => { const t = C.TRICKS.find(x => x.key === me.tricks[i]); return '<span class="tt-slot' + (t ? ' on' : '') + '">' + (i + 1) + '. ' +
    (t ? esc(t.name) : i === 1 && !slot2 ? 'Opens at rank B' : 'Empty') + '</span>'; };
  setHtml("trTricks", '<div class="tt-slots"><b>' + esc(petLabel(k)) + '</b> ' + slotLine(0) + slotLine(1) + '</div><ul class="tt-list">' + C.TRICKS.map(t => {
    const known = me.tricks.includes(t.key);
    const btn = i => { const why = learnBlock(p, k, t.key, i); return '<button type="button" class="btn small" data-trick="' + t.key + '" data-slot="' + i + '"' +
      (why ? ' disabled title="' + esc(why) + '"' : '') + '>' + (me.tricks[i] ? 'Swap ' : 'Slot ') + (i + 1) + '</button>'; };
    return '<li class="' + (known ? 'known' : '') + '"><div><b>' + esc(t.name) + '</b> <span class="dim">' + STATS[t.stat] + '</span><p>' + esc(t.text) + '</p></div>' +
           '<div class="tt-buy">' + (known ? '<span class="pill good">known</span>' : '<span class="tt-cost"><span class="shellico sm"></span>' + t.cost + '</span>' + btn(0) + btn(1)) + '</div></li>';
  }).join("") + '</ul>');
}

function renderFeed(p) {
  const day = todayKey(), list = trainsOf(p).filter(s => String(s.at).slice(0, 10) === day).slice(-10).reverse(), effs = {};
  const effOf = s => { const k = Number(s.pet); if (!effs[k]) effs[k] = statsOf(p, k).eff; return effs[k][s.id] || s.gain; };   /* what it really did (rev 1.62.0) */
  setHtml("trFeed", list.length ? list.map(s => {
    const g = Array.isArray(s.gain) ? effOf(s).map((v, i) => Math.abs(v) >= 0.05 ? (v > 0 ? '+' : '&minus;') + fmt(Math.abs(v)) + ' ' + STATS[i] : '').filter(Boolean).join(', ') : '';
    return '<li><span class="t">' + esc(prettyTime(s.at)) + '</span><strong>' + esc(petLabel(Number(s.pet))) + '</strong> at the ' + esc(C.FACILITIES[Number(s.stat)] || '?') + ' ' +
           (s.ok === false ? '<span class="dn">slipped: ' + g + '</span>' : '<span class="up">' + (g || 'no gain') + '</span>' + (s.hit ? ' <span class="pill good">great session</span>' : '')) +
           (Array.isArray(s.with) && s.with.length ? ' <span class="dim">&middot; ' + s.with.length + ' helped</span>' : '') + '</li>';
  }).join("") : '<li class="dim">No training today.</li>');
}

/* ---- actions ------------------------------------------------------------------ */
async function go() {
  if (busy || !hooks.guard()) return;
  const p = shopFor(), k = pick.pet, f = pick.fac;
  if (!p || k < 0) return;
  busy = true; renderTrain();
  let out = null, why = "";
  try {
    await store.serial(async () => {
      const q = fresh(p);
      why = trainBlock(q, k, f);
      if (why) return;
      out = await trainPlay(q, k, f);
      if (!out) { why = "That didn't save."; return; }
      await hooks.settle();
    });
  } finally { busy = false; }
  if (!out) { setMsg(why || "That didn't save.", false); renderTrain(); return; }
  flash = { k, f, ok: out.ok, hit: out.hit, gain: out.eff, t: Date.now() };
  const g = out.eff.map((v, i) => Math.abs(v) >= 0.05 ? (v > 0 ? "+" : "-") + fmt(Math.abs(v)) + " " + STATS[i] : "").filter(Boolean).join(", ");
  setMsg(out.ok ? (out.hit ? "Great session! " : "") + petLabel(k) + ": " + (g || "no gain") + "." : petLabel(k) + " slipped. " + g + ", and its mood dropped.", out.ok);
  render();
  setTimeout(() => { if (ui.tab === "train") renderTrain(); }, 2700);
}

async function treat() {
  if (busy || !hooks.guard()) return;
  const p = shopFor(), k = pick.pet;
  if (!p || k < 0) return;
  busy = true;
  let ok = false, why = "";
  try {
    await store.serial(async () => {
      const q = fresh(p);
      why = treatBlock(q, k);
      ok = !why && !!(await treatPlay(q, k));
      if (ok) await hooks.settle();
    });
  } finally { busy = false; }
  setMsg(ok ? petLabel(k) + " loved the treat. Mood up." : why || "That didn't save.", ok);
  render();
}

async function learn(key, slot) {
  if (busy || !hooks.guard()) return;
  const p = shopFor(), k = pick.pet, t = C.TRICKS.find(x => x.key === key);
  if (!p || k < 0 || !t) return;
  const old = C.TRICKS.find(x => x.key === statsOf(p, k).tricks[slot]);
  if (!(await hooks.askConfirm("Teach the " + petLabel(k) + " " + t.name + "?", t.cost + " shells." + (old ? " It forgets " + old.name + "." : ""), "Teach it"))) return;
  busy = true;
  let ok = false, why = "";
  try {
    await store.serial(async () => {
      const q = fresh(p);
      why = learnBlock(q, k, key, slot);
      ok = !why && !!(await learnTrick(q, k, key, slot));
      if (ok) await hooks.settle();
    });
  } finally { busy = false; }
  setMsg(ok ? "The " + petLabel(k) + " learned " + t.name + "." : why || "That didn't save.", ok);
  render();
}

async function saveCrew() {
  if (busy || !hooks.guard() || !crewEdit) return;
  const p = shopFor(), list = [...crewEdit];
  if (!p) return;
  busy = true;
  let ok = false;
  try {
    await store.serial(async () => { ok = !!(await setCrew(fresh(p), list)); if (ok) await hooks.settle(); });
  } finally { busy = false; }
  if (ok) crewEdit = null;
  setMsg(ok ? "Crew saved." : "That didn't save.", ok);
  render();
}

/* ---- the tour and the guide (rev 1.57.2) ----------------------------------------- */
const q = s => () => document.querySelector(s);
function tour() {
  const n = v => '<b>' + v + '</b>';
  startTour([
    { el: q("#view-train .purse"), title: "Training", text: "Your pets get stronger here. Races in the Casino pay shells; they don&rsquo;t change stats any more." },
    { el: q("#trEnergy"), title: "Energy", text: "Today&rsquo;s water fills it: " + n(T.energyMax) + " at your goal. Each session uses some. It starts again every day." },
    { el: q("#trPets"), title: "Pick a pet", text: "The letter is its rank. The coloured dot is its mood." },
    { el: q("#trCard .tr-stats"), title: "Its stats", text: "The thin mark is the species&rsquo; usual value, the gold mark its limit. The striped part shows what the next session should add." },
    { el: q("#trCard .tr-apt"), title: "Distances", text: "How well it suits a Sprint, a Mile and a Long race. A Sprint is mostly Start, Speed and Burst; a Long race is Stamina first. The guide has the full table." },
    { el: q("#trCard [data-act=treat]"), title: "Treats", text: "Lifts its mood one step for " + n(T.treatCost) + " shells, once a day. A happy pet trains better and runs a little faster." },
    { el: q("#trFacs"), title: "Facilities", text: "One per stat, plus a little of a second. Each card shows the gain, what the crew adds, the energy it costs and any chance to fail." },
    { el: q("#trGo"), title: "Train", text: "One session at the picked facility. Double-click a facility to train there straight away." },
    { el: q(".tr-crew"), title: "Crew", text: "Up to " + n(T.crewMax) + " helpers. They help every session, more when their own stat there is high. Each day together builds the bond." },
    { el: q(".tr-tricks"), title: "Tricks", text: "Race moves for " + n(C.TRICKS[0].cost) + " shells each. Each one is best at one distance." },
    { el: q("#tab-casino"), title: "Then race", text: "Purse races are in the Casino. Pick a class your pet fits and a distance it suits. The top three get paid." },
  ], { done: () => { try { localStorage.setItem(TOUR_KEY, "1"); } catch { } $("trTour").classList.remove("new"); } });
}

function openGuide() {
  const d = $("trGuide");
  setHtml("trGuideBody", guideHtml());
  if (!d.open) d.showModal();
  d.querySelector(".tg-body").scrollTop = 0;
}

/* The guide reads its numbers from config, so it follows any change to the rules. */
function guideHtml() {
  const n = v => '<b>' + v + '</b>', li = a => '<ul>' + a.map(x => '<li>' + x + '</li>').join("") + '</ul>';
  const sec = (h, body) => '<section><h4>' + h + '</h4>' + body + '</section>';
  const rankAt = v => (C.RANKS.filter(r => r[1] <= v).pop() || C.RANKS[0])[0];
  return '<ol class="tg-loop"><li><b>Drink</b><span>fills energy</span></li><li><b>Train</b><span>stats grow</span></li>' +
         '<li><b>Race</b><span>win shells</span></li><li><b>Spend</b><span>tricks, treats</span></li></ol>' +
    sec("Energy", li([
      "Today&rsquo;s water fills it in steps of " + n(T.energyStep) + ": " + n(T.energyMax) + " at your goal, half at half your goal. Past the goal adds nothing.",
      "Every point can be spent: the Float Tank takes " + n(Math.min(...T.cost)) + ", the rest " + n(Math.max(...T.cost)) + ".",
      "It starts again every day. Nothing carries over.",
      "Under " + n(T.safe) + " a session can fail: " + n(T.failStep + "%") + " for each point under. A fail gives nothing, takes back about one session&rsquo;s gain and lowers mood."])) +
    sec("Facilities", '<table class="tg-tab"><thead><tr><th>Facility</th><th>Trains</th><th>Energy</th></tr></thead><tbody>' +
      C.FACILITIES.map((f, i) => '<tr><td>' + f + '</td><td>' + STATS[i] + (T.link[i] >= 0 ? ' <span class="dim">+ ' + STATS[T.link[i]] + '</span>' : '') + '</td><td>' + T.cost[i] + '</td></tr>').join("") +
      '</tbody></table>' + li([
      "Each facility levels up every " + n(T.facEvery) + " sessions there, to level " + n(T.facMax) + ". Higher levels give more.",
      "The " + C.FACILITIES[4] + " trains Focus alone, costs less and fails half as often.",
      n(Math.round(T.hit * 100) + "%") + " of sessions are great ones: half as much again, and a better mood."])) +
    sec("Crew", li([
      "Pick up to " + n(T.crewMax) + " of your pets. With none picked, your best rated pets help.",
      "They all help every session, at any facility. Each adds a little, more the higher its own stat there (full help at " + n(T.liftFrom + T.liftSpan) + ").",
      "Bond grows " + n(T.bondDay) + " for each day they train together. At " + n(T.friendAt) + " a crew pet is a friend and helps " + n(Math.round((T.crewFriend - 1) * 100) + "%") + " more.",
      "The crew helps in races too: each crew pet adds (its rating &minus; " + C.CREW_RACE.from + ") &divide; " + C.CREW_RACE.per + " to every stat of the pet racing, more for a friend. Train more pets to build a stronger crew."])) +
    sec("Mood and treats", li([
      C.MOODS.join(", ") + ". Training gains go from x" + T.mood[0] + " to x" + T.mood[4] + ", and race speed a little.",
      "A <b>treat</b> costs " + n(T.treatCost) + " shells and lifts mood one step. One a day per pet.",
      "Great sessions and purse wins lift it too. A failed session drops it.",
      "It drifts one step back to Normal every two quiet days."])) +
    sec("Stats and distances", '<dl class="tg-tricks">' + STATS.map((s, i) => '<dt>' + s + '</dt><dd>' + C.STAT_TEXT[i] + '</dd>').join("") + '</dl>' +
      '<table class="tg-tab"><thead><tr><th>How much it counts</th>' + C.DISTANCES.map(d => '<th>' + d.name + '</th>').join("") + '</tr></thead><tbody>' +
      STATS.map((s, i) => '<tr><td>' + s + '</td>' + C.DISTANCES.map(d => { const v = Math.round(DIST_WEIGHTS[d.key][i] * 100); return '<td>' + (v ? v + '%' : '&ndash;') + '</td>'; }).join("") + '</tr>').join("") +
      '</tbody></table>' + li(["The letter beside each distance on a pet&rsquo;s card is its stats weighed this way. Race the distances it suits.",
        "In the Casino, a stat the picked distance doesn&rsquo;t use is greyed out."])) +
    sec("Ranks and limits", li([
      "Rank comes from the average of the five stats: " + C.RANKS.slice(1).map(r => r[0] + ' ' + r[1]).join(", ") + ".",
      "Every pet can reach " + n(C.RACE.statMax) + " in every stat. Rarer pets start higher and train faster: " +
        C.PET_BINS.map((b, i) => b.name + " " + n(Math.round(C.GROWTH.tier[i] * 100) + "%")).join(", ") + " of each point.",
      "Training slows near the top. Each point counts " + C.GROWTH.bands.map(([at, r]) => n(Math.round(r * 100) + "%") + " from " + at).join(", ") + ".",
      "<b>Drowning</b> puts a pet&rsquo;s stats back to its species&rsquo; values. It keeps its tricks and its race record.",
      "If the dragon visits you again, it keeps the training and tricks you gave it. Every player's dragon is their own."])) +
    sec("Tricks", li([
      n(C.TRICKS[0].cost) + " shells each. Two slots per pet; the second opens at rank " + rankAt(C.TRICK_SLOT2) + ". A pet keeps its tricks."]) +
      '<dl class="tg-tricks">' + C.TRICKS.map(t => '<dt>' + t.name + '</dt><dd>' + t.text + '</dd>').join("") + '</dl>') +
    sec("Purse races", li([
      "In the Casino. Your pet against five rivals from the class, some of them other players' pets. The top three get paid. Stats never change from a race.",
      "Each class has an entry fee. Any pet may race in any class; the one marked <b>Suggested</b> pays it the most on average.",
      n(C.RACE.perPlayer) + " purse races a day, with any of your pets.",
      "Each distance rewards different stats: see <b>Stats and distances</b>.",
      "A pet rated more than " + C.RACE_CUT.over + " above a class's top takes " + Math.round(C.RACE_CUT.per * 100) + "% less of its purse for each point past that, down to " +
        Math.round(C.RACE_CUT.floor * 100) + "%. " + C.RACE_CLASSES.at(-1).name + " is never cut."]) +
      '<table class="tg-tab"><thead><tr><th>Class</th><th>Rivals rated</th><th>Fee</th><th>1st / 2nd / 3rd</th></tr></thead><tbody>' +
      C.RACE_CLASSES.map(c => '<tr><td>' + c.name + '</td><td>' + c.lo + '&ndash;' + c.hi + '</td><td>' + c.fee + '</td><td>' + c.purse.join(" / ") + '</td></tr>').join("") +
      '</tbody></table>');
}

export function trainTabChanged(active) { if (!active) crewEdit = null; }
