/* The Casino tab: balances and the pet races (Plinko's panel is drawn by shopui.js).
   Your own pet runs purse races (rev 1.57.0): pick a class and a distance (open to every pet
   since rev 1.58.0), pay the entry fee, and the first three take a purse. After the race a
   report shows what happened and what its tricks, aura and mood were worth (rev 1.58.0).
   A house race is six strangers and a stake on any of them. The result is saved when the race starts (shop.js classPlay / racePlay); the
   track replays it from its seed and reveal.js keeps the winnings out of sight until the finish. */

import { holdsDragon } from "./dragon.js";
import * as C from "./config.js";
import { findParticipant, S } from "./model.js";
import { initStake, showStake, keptStake } from "./stakes.js";
import * as store from "./store.js";
import { $, esc, has, prettyTime, spendsBy, todayKey, canvasEpoch } from "./util.js";
import { raceSetup, raceBlock, racePlay, racePayFor, classBlock, classPlay, classOf, distOf, topClass, purseShare, purseFor, classLeft, duelsLeft, asksBy, asksFor, duelAskBlock, duelTakeBlock, duelAsk, duelDrop, duelPass, duelTake, duelField, duelsNow, duelRecord, hatOf, duelOdds, duelPay, duelBetBlock, duelBet, duelBetOf, duelBets, betsClose, duelLead } from "./shop.js";
import { statsOf, runRace, rankOf, aptitude, FRAME_SECS, canRace, raceReport, DIST_WEIGHTS, rating, byRank } from "./race.js";
import { moodOf, moodName, crewBoost } from "./train.js";
import { raceDone, racesHeld, hiddenIds } from "./reveal.js";
import { housePot } from "./housepot.js";
import { petLabel, rarityLabel, petBinIndex, penOf } from "./pets.js";
import { drawPortrait, hatClock } from "./art.js";
import { lineArt } from "./petdefs.js";
import { setMsg, ensureIcons, ui, render, setHtml, purseHtml } from "./ui.js";
import { shopFor } from "./shopui.js";
import { emit } from "./live.js";
import { initDuelChat, chatShow } from "./duelchat.js";

const R = C.RACE, RATE = R.rate;
const LANE_COL = ["#e4572e", "#f2a541", "#76b041", "#17bebb", "#4f6fd8", "#a05cc5"];
const ORD = ["1st", "2nd", "3rd", "4th", "5th", "6th"];
const KEY = "awc-race", HOUSE = C.RACE_HOUSE;

let hooks = null;
let run = null;        /* the race on the track: { id, out, setup, res, t0 } */
let shown = null;      /* the last finished race, left on the track until "Next race" */
let busy = false, cv = null, ctx = null, W = 0, H = 0, LH = 0;
let MAIN = null, STAGE = null;   /* the two tracks: { cv, wrap, lanes } (Casino panel, live 1v1 overlay) */
/* This browser's choices: the pet, what to stake, and (for the field named by key) who on. */
const pick = { pet: -1, cur: "shell", stake: C.STAKES[0], on: -1, type: "win", key: "", who: "", cls: "", dist: "mile" };
try {
  const o = JSON.parse(localStorage.getItem(KEY)) || {};
  if (Number(o.pet) >= HOUSE) pick.pet = Number(o.pet);
  if (o.cur === "token") pick.cur = "token";
  pick.stake = keptStake(o.stake, C.STAKE);
  if (C.DISTANCES.some(d => d.key === o.dist)) pick.dist = o.dist;
} catch { }
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ pet: pick.pet, cur: pick.cur, stake: pick.stake, dist: pick.dist })); } catch { } };
/* The class p's pet races in: the one picked if it may enter it, else its own top class. */
const clsFor = (p, k) => { const me = statsOf(p, k); return C.RACE_CLASSES.find(x => x.key === pick.cls) || topClass(me.st, me.tricks, pick.dist); };   /* every class is open (rev 1.58.0) */
/* a chance as text: never 100% or 0% (rev 1.61.2: a 99.6% favourite can still lose) */
const pct = v => v >= 0.995 ? "99%+" : v < 0.005 ? "<1%" : Math.round(v * 100) + "%";

const fresh = p => findParticipant(p.name) || p;
const betOf = () => ({ cur: pick.cur, stake: pick.cur === "token" ? R.tokenBet : pick.stake, on: pick.on, type: pick.cur === "token" ? "win" : pick.type });
const money = (n, cur) => n + " " + (cur === "token" ? "token" : "shell") + (n === 1 ? "" : "s");
const racer = (f, cap) => (f.me ? (cap ? "Your " : "your ") : f.owner ? f.owner + "'s " : (cap ? "The " : "the ")) + petLabel(f.kind);

export function initCasino(h) {
  hooks = h;
  MAIN = { cv: $("raceCanvas"), wrap: $("raceWrap"), lanes: R.lanes };
  STAGE = { cv: $("duelCanvas"), wrap: $("duelWrap"), lanes: 2 };
  initDuelChat();
  cv = MAIN.cv;
  initDuels();
  $("casinoBalance").addEventListener("click", e => { if (e.target.closest("[data-act=whoami]")) hooks.whoAmI(); });
  $("racePets").addEventListener("click", e => {
    const b = e.target.closest("[data-pet]");
    if (!b || run) return;
    pick.pet = Number(b.dataset.pet); pick.cls = ""; shown = null; keep(); renderCasino();
  });
  $("raceClass").addEventListener("click", e => {
    const c = e.target.closest("[data-cls]"), d = e.target.closest("[data-dist]");
    if (run || shown || !(c || d)) return;
    if (c) pick.cls = c.dataset.cls; else pick.dist = d.dataset.dist;
    keep(); renderCasino();
  });
  $("raceField").addEventListener("click", e => {
    const b = e.target.closest("[data-on]");
    if (!b || run || shown) return;
    pick.on = Number(b.dataset.on); pick.type = b.dataset.type === "top3" ? "top3" : "win"; renderCasino();
  });
  $("raceBet").addEventListener("click", e => {
    const c = e.target.closest("[data-cur]");
    if (run || shown || !c) return;
    pick.cur = c.dataset.cur === "token" ? "token" : "shell";
    keep(); renderCasino();
  });
  initStake("raceStakes", C.STAKE, b => { if (run || shown) return; pick.stake = b; keep(); renderCasino(); });
  $("raceGo").addEventListener("click", go);
  window.addEventListener("resize", () => { if (ui.tab === "casino") paint(); if (duel) drawDuel(); });
  /* light / dark and the bought themes change the track's colours: draw it again when the
     page's theme changes, not at the next render (rev 1.49.1) */
  const again = () => requestAnimationFrame(() => { if (ui.tab === "casino") paint(); if (duel && duel.done) drawDuel(); });
  new MutationObserver(again).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-holiday"] });
  if (window.matchMedia) window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", again);
  window.addEventListener("contextrestored", again, true);              /* the GPU gave the canvases back blank */
}

/* ---- rendering -------------------------------------------------------------- */
/* The house pot (rev 1.59.0): every lost stake, for the lottery to come. Results still hidden here stay out. */
function renderPot() {
  const held = new Set();
  for (const q of S.participants) for (const id of hiddenIds(q)) held.add(id);
  const pot = housePot(held), n = v => Math.floor(v).toLocaleString();
  const today = pot.today.shell || pot.today.token ? ' <span class="dim">+' + [pot.today.shell ? n(pot.today.shell) + ' shells' : '', pot.today.token ? n(pot.today.token) + ' tokens' : ''].filter(Boolean).join(', ') + ' today</span>' : '';
  setHtml("housePot", '<span><b>House pot</b> <span class="shellico sm"></span><b>' + n(pot.shell) + '</b> shells' +
    (pot.token ? ' &middot; <span class="coin sm"></span><b>' + n(pot.token) + '</b> token' + (pot.token === 1 ? '' : 's') : '') + today + '</span>' +
    '<span>Every lost stake lands here. A lottery is coming.</span>');
}
export function renderCasino() {
  ensureIcons();
  const p = shopFor();
  $("casinoGrid").hidden = !p;
  setHtml("casinoBalance", purseHtml(p));
  renderPot();
  if (!p) return;
  renderRace(p);
}

/* The race on the track or just finished belongs to one pet; everything follows it. */
const live = () => run || shown;

function renderRace(p) {
  const held = new Set(racesHeld(p).map(s => s.id));
  if (run) held.add(run.id);
  const kinds = byRank(p, Object.keys(p.pets || {}).map(Number).filter(k => k >= 0 && k < C.PET_MAX && canRace(k)), held);
  const cur = live();
  if (cur) pick.pet = cur.out.kind;
  else if (pick.pet !== HOUSE && !kinds.includes(pick.pet)) { const worn = store.petKindFor(p); pick.pet = kinds.includes(worn) ? worn : kinds.length ? kinds[0] : HOUSE; }
  const k = pick.pet, house = k === HOUSE;

  $("racePets").style.setProperty("--per", Math.ceil((kinds.length + 1) / 3));
  setHtml("racePets", '<button type="button" class="race-pet house' + (house ? ' on' : '') + '" data-pet="' + HOUSE +
    '" title="House race: six strangers, none of them yours"><span class="flag" aria-hidden="true"></span><span class="hl">House</span></button>' + kinds.map(x => {
    const st = statsOf(p, x, held);
    return '<button type="button" class="race-pet' + (x === k ? ' on' : '') + '" data-pet="' + x + '" title="' +
           esc(petLabel(x)) + ' &middot; rank ' + rankOf(st.st) + '">' +
           '<i class="pi pi-' + x + '"></i><span class="rl">' + rankOf(st.st) + '</span></button>';
  }).join(""));

  $("raceCard").classList.toggle("house", house);
  if (house) setHtml("raceCard", '<div class="rc-head"><span class="flag big" aria-hidden="true"></span><div class="rc-id"><b>House race</b>' +
    '<br><span class="dim">Six strangers. Your pets stay home.</span></div></div>');
  const me = house ? null : statsOf(p, k, held), tier = penOf(k) > 0 ? petBinIndex(k) : 4;
  const rec = house ? { won: 0, lost: 0 } : duelRecord(p.name, k);
  const kindOf = penOf(k) > 0 ? rarityLabel(k) : k === C.MYSTERY_KIND ? "One of a kind" : "Pen reward";
  const mood = house ? 0 : moodOf(p, k);
  if (!house) setHtml("raceCard", '<div class="rc-head"><i class="pi pi-' + k + '"></i><div class="rc-id"><b>' + esc(petLabel(k)) + '</b> <span class="rar r' + tier + '">' +
    esc(kindOf) + '</span><span class="rc-lv" title="Rating ' + rating(me.st) + '">Rank ' + rankOf(me.st) + '</span>' +
    '<div class="tr-tags"><span class="tr-mood m' + (mood + 2) + '">' + moodName(mood) + '</span><span class="tr-apt">' +
    C.DISTANCES.map(d => d.name + ' <b>' + aptitude(me.st, d.key) + '</b>').join(' &middot; ') + '</span></div>' +
    '<span class="dim">' + me.races + ' race' + (me.races === 1 ? '' : 's') + ' &middot; ' + me.wins + ' won' +
    (rec.won + rec.lost ? ' &middot; 1v1: ' + rec.won + ' won, ' + rec.lost + ' lost' : '') + '</span>' +
    (me.tricks.some(Boolean) ? '<br>Tricks: ' + me.tricks.filter(Boolean).map(t => esc((C.TRICKS.find(x => x.key === t) || {}).name || t)).join(', ') : '') +
    (holdsDragon(p) ? '<span class="rc-aura">Dragon aura: +' + C.DRAGON.aura + ' to every stat</span>' : '') +
    (crewBoost(p, k) > 0 ? '<span class="rc-aura rc-crew">Crew: +' + crewBoost(p, k) + ' to every stat</span>' : '') + '</div></div>' +
    '<div class="rc-stats">' + C.RACE_STATS.map((n, i) => {
      const d = me.st[i] - me.base[i];
      return '<div class="rs"><span>' + n + '</span><div class="bar"><i style="width:' + me.st[i] + '%"></i><em style="left:' + me.base[i] + '%"></em></div><b>' + me.st[i] + '</b>' +
             '<small class="' + (d > 0 ? 'up' : d < 0 ? 'dn' : '') + '">' + (d > 0 ? '+' + d : d < 0 ? '&minus;' + -d : '') + '</small></div>';
    }).join("") + '</div>');

  renderDuelRow(p, k, house || !!run);
  const cls = house ? null : (cur && cur.out.cls) || clsFor(p, k), dist = house ? distOf("mile") : (cur && cur.out.dist) || distOf(pick.dist);
  const setup = cur ? cur.setup : raceSetup(p, k, todayKey(), house ? "" : cls.key, dist.key);
  $("raceClass").hidden = house;
  $("raceBet").hidden = !house;
  /* a stat the picked distance doesn't use is greyed out (rev 1.59.0: Stamina in a Sprint) */
  const w = DIST_WEIGHTS[dist.key] || DIST_WEIGHTS.mile;
  document.querySelectorAll("#raceBody .rc-stats .rs").forEach((el, i) => el.classList.toggle("off", !house && !w[i]));
  if (!house) {
    const best = topClass(me.st, me.tricks, dist.key).key, r = rating(me.st);
    setHtml("raceClass", '<div class="rcl-row"><b>Class</b><span class="rcl-set">' + C.RACE_CLASSES.map(c => '<button type="button" class="rcl' + (c.key === cls.key ? ' on' : '') + '" data-cls="' + c.key + '"' +
        (cur ? ' disabled' : '') + ' title="Rivals rated ' + c.lo + '-' + c.hi + '. ' + c.fee + ' shells in, purse ' + c.purse.join(' / ') + '.' +
        (purseShare(c, r) < 1 ? ' Your pet is rated well above it, so it takes ' + Math.round(purseShare(c, r) * 100) + '% of the purse.' : '') + '"><b>' + esc(c.name) + '</b><small>' +
        c.lo + '&ndash;' + c.hi + ' &middot; ' + c.fee + ' in</small><small' + (purseShare(c, r) < 1 ? ' class="rcl-cut">cut to ' : '>pays ') + purseFor(c, r).join(' / ') + '</small>' +
        (c.key === best ? '<em class="rcl-tip">Suggested</em>' : '') + '</button>').join("") + '</span></div>' +
      '<div class="rcl-row"><b>Distance</b><span class="rcl-set">' + C.DISTANCES.map(d => '<button type="button" class="rcl' + (d.key === dist.key ? ' on' : '') + '" data-dist="' + d.key + '"' + (cur ? ' disabled' : '') +
        '><b>' + esc(d.name) + '</b><small>suits it: ' + aptitude(me.st, d.key) + '</small></button>').join("") + '</span></div>');
  }
  if (!cur && pick.key !== setup.key) { pick.key = setup.key; pick.on = setup.mine >= 0 ? setup.mine : setup.odds.win.indexOf(Math.max(...setup.odds.win)); pick.type = "win"; }
  const token = pick.cur === "token", bet = cur ? cur.out.bet : house ? betOf() : { cur: "shell", stake: cls.fee, on: setup.mine, type: "purse" }, done = shown ? shown.out.places : null;
  const cell = (i, type, label) => {
    const pay = racePayFor(setup, Object.assign({}, bet, { on: i, type }));
    const on = bet.on === i && bet.type === type;
    return '<button type="button" class="rf-bet' + (on ? ' on' : '') + '" data-on="' + i + '" data-type="' + type + '"' + (pay && !cur ? '' : ' disabled') +
           ' title="' + (pay ? money(bet.stake, bet.cur) + ' pays ' + pay : 'No payout on this one') + '"><span>' + label + '</span><b>' + (pay || '&ndash;') + '</b></button>';
  };
  /* Rank and rating from the pet's own stats (rev 1.65.2); crew and dragon aura show as "+N" beside the rating. */
  const ownSt = f => f.own || f.st, boost = f => Math.round((f.st.reduce((a, v) => a + v, 0) - ownSt(f).reduce((a, v) => a + v, 0)) / 5 * 10) / 10;
  const trk = f => (f.tricks || []).map(t => '<span class="rf-tr" title="' + esc((C.TRICKS.find(x => x.key === t) || {}).text || '') + '">' + esc((C.TRICKS.find(x => x.key === t) || {}).name || t) + '</span>').join("");
  $("raceField").classList.toggle("pf", !house);
  setHtml("raceField", '<div class="rf-head"><span></span><span></span><span>Racer</span><span title="The average of its five stats">Rating</span><span>' +
    (house ? money(bet.stake, bet.cur) + ' pays' : 'Win &middot; top 3') + '</span></div>' + setup.field.map((f, i) =>
    '<div class="rf-row' + (f.me ? ' me' : '') + (house && bet.on === i ? ' sel' : '') + '" title="' + C.RACE_STATS.map((n, j) => n + ' ' + f.st[j]).join(' &middot; ') + '">' +
    '<span class="rf-no" style="background:' + LANE_COL[i] + '">' + (done ? ORD[done[i] - 1] : i + 1) + '</span>' +
    '<i class="pi pi-' + f.kind + '"></i><span class="rf-name">' + (f.owner ? '<span class="rf-own">' + esc(f.owner) + '&rsquo;s</span> ' : '') + esc(petLabel(f.kind)) + ' <span class="rf-lv">' + rankOf(ownSt(f)) + '</span>' + trk(f) + (f.me ? ' <span class="pill">yours</span>' : '') + '</span>' +
    '<span class="rf-ovr">' + rating(ownSt(f)) + (boost(f) > 0 ? '<small class="rf-boost" title="Crew and dragon aura add ' + boost(f) + ' to every stat in this race">+' + boost(f) + '</small>' : '') + '</span>' +
    (house ? '<span class="rf-bets">' + cell(i, "win", "Win") + (token ? '' : cell(i, "top3", "Top 3")) + '</span>'
           : '<span class="rf-odds"><b>' + pct(setup.odds.win[i]) + '</b> &middot; ' + pct(setup.odds.top3[i]) + '</span>') + '</div>').join(""));

  for (const b of $("raceBet").querySelectorAll("[data-cur]")) { const on = b.dataset.cur === pick.cur; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); b.disabled = !!cur; }
  showStake("raceStakes", pick.stake, !!cur);
  $("raceStakes").hidden = token;

  const why = cur ? "" : house ? raceBlock(p, k, bet) : classBlock(p, k, cls.key, dist.key), on = setup.field[bet.on] || setup.field[Math.max(0, setup.mine)];
  $("raceGo").disabled = !!run || busy || (!shown && !!why);
  $("raceGo").style.setProperty("--pc", p.color);
  setHtml("raceGo", shown ? "Next race" : run ? "They&rsquo;re off" : house
    ? 'Race &middot; ' + money(bet.stake, bet.cur) + ' on ' + esc(racer(on)) + (bet.type === "top3" ? ' in the top 3' : ' to win')
    : 'Enter the ' + esc(cls.name) + ' &middot; ' + money(cls.fee, "shell"));
  $("raceNote").textContent = why || (house ? "" : classLeft(p) + " of " + R.perPlayer + " purse races left today");
  setHtml("raceResult", shown ? resultHtml(shown.out) : "");
  $("raceResult").hidden = !shown;

  const day = todayKey();                                       /* today's only (rev 1.53.0): the list shows times, not dates */
  const past = spendsBy(p, C.RACE_KIND).slice(-10).filter(s => !held.has(s.id) && String(s.at).slice(0, 10) === day).slice(-8).reverse();
  setHtml("raceFeed", past.length ? past.map(s => '<li><span class="t">' + esc(prettyTime(s.at)) + '</span><strong>' +
      (s.house ? 'House race' : esc(petLabel(Number(s.pet)))) + '</strong> ' +
      (s.house ? '' : ORD[Number(s.place) - 1]) + (s.cls ? ' <span class="dim">&middot; ' + esc(classOf(s.cls).name) + ', ' + esc(distOf(s.dist).name) + '</span> ' +
        (Number(s.won) ? '<span class="pill good">+' + money(Number(s.won), "shell") + '</span>' : Number(s.bet) ? '<span class="dim">&middot; fee ' + money(Number(s.bet), "shell") + '</span>' : '<span class="dim">&middot; no purse</span>') + '</li>' : '') +
      (s.cls ? '' : ' <span class="dim">&middot; ' + money(Number(s.bet), s.cur) + ' on ' +
      (Number(s.on) === Number(s.pet) ? 'it' : 'the ' + esc(petLabel(Number(s.on))) + (s.house ? ' (' + ORD[Number(s.place) - 1] + ')' : '')) +
      (s.type === "top3" ? ' top 3' : ' to win') + '</span> ' +
      (Number(s.won) ? '<span class="pill good">+' + money(Number(s.won), s.cur) + '</span>' : '<span class="dim">lost</span>') + '</li>')).join("")
    : '<li class="dim">No races today.</li>');
  paint();
}

/* What a finished race gave: the place and the purse (and the race report), or the house bet. */
function resultHtml(o) {
  const f = o.field[o.mine], on = o.field[o.bet.on];
  if (o.cls) return '<p><b>' + esc(racer(f, true)) + ' finished ' + ORD[o.place - 1] + ' in the ' + esc(o.cls.name) + '</b> <span class="dim">(' + esc(o.dist.name) + ')</span>.</p>' +
    '<p>' + (o.won ? '<span class="pill good">Purse: ' + money(o.won, "shell") + '</span>' : 'No purse this time. <span class="dim">Entry: ' + money(o.bet.stake, "shell") + '.</span>') + '</p>' +
      reportHtml(o);
  return '<p><b>' + esc(racer(o.field[o.places.indexOf(1)], true)) + ' won.</b>' + (o.places[o.bet.on] === 1 ? '' : ' ' + esc(racer(on, true)) + ' finished ' + ORD[o.places[o.bet.on] - 1] + '.') + '</p>' +
         '<p>' + esc(racer(on, true)) + (o.bet.type === "top3" ? ' in the top 3: ' : ' to win: ') +
         (o.won ? '<span class="pill good">won ' + money(o.won, o.bet.cur) + '</span>' : 'lost ' + money(o.bet.stake, o.bet.cur) + '.') + '</p>';
}

/* ---- the race report (rev 1.58.0) -------------------------------------------------- */
/* Worked out once a race is over (it runs the field a few hundred times, up to half a
   second on a long race), then kept for that race. */
const reports = new Map(), REPORT_RUNS = 240;
const sgn = v => (v > 0 ? "+" : v < 0 ? "&minus;" : "") + Math.abs(v);
const pts = (a, b) => { const d = Math.round(a * 100) - Math.round(b * 100); return pct(b) + ' &rarr; ' + pct(a) + ' <b class="' + (d > 0 ? 'up' : d < 0 ? 'dn' : '') + '">(' + sgn(d) + ')</b>'; };
const trickName = k => (C.TRICKS.find(t => t.key === k) || {}).name || k;
function trickLine(k, i) {
  if (k === "quick") return 'left the block ' + (i.react / 0.7 - i.react).toFixed(2) + ' s sooner';
  if (k === "draft") return i.draft > 0 ? i.draft.toFixed(1) + ' s in the slipstream' : 'never chasing in the middle stretch';
  if (k === "lead") return i.lead > 0 ? i.lead.toFixed(1) + ' s faster out in front' : 'never in front early';
  if (k === "wind") return i.wind ? 'came on at two thirds' : 'did not come on';
  if (k === "kick") return i.kick ? 'burst near the finish' : 'already bursting, no extra';
  if (k === "calm") return i.saved ? i.saved + ' late stumble' + (i.saved === 1 ? '' : 's') + ' saved' : 'steady in the last third';
  return '';
}
const WAIT = '<p class="rr-wait dim">Working out the race report&hellip;</p>';
function reportHtml(o) {
  const rep = reports.get(o.id);
  if (!rep) {
    reports.set(o.id, "busy");
    setTimeout(() => {
      reports.set(o.id, raceReport(o.field, o.mine, o.len, o.seed, o.plain, REPORT_RUNS));
      if (reports.size > 12) reports.delete(reports.keys().next().value);
      if (shown && shown.out.id === o.id) setHtml("raceResult", resultHtml(o));
    }, 60);
    return WAIT;
  }
  if (rep === "busy") return WAIT;
  const i = rep.info, me = o.field[o.mine], w = DIST_WEIGHTS[o.dist.key] || DIST_WEIGHTS.mile;
  const od = shown && shown.out === o && shown.setup ? { win: shown.setup.odds.win[o.mine], top3: shown.setup.odds.top3[o.mine] } : rep.now;   /* the field table's numbers */
  const how = [
    'Places: ' + ORD[i.early - 1] + ' early, ' + ORD[i.mid - 1] + ' at the turn for home, ' + ORD[o.place - 1] + ' at the finish',
    'Start: reacted in ' + i.react.toFixed(2) + ' s <span class="dim">(field ' + rep.rivals.react.toFixed(2) + ' s)</span>',
    'Form today: ' + (Math.abs(i.form) < 0.003 ? 'about usual' : (i.form > 0 ? 'sharp, +' : 'flat, &minus;') + Math.abs(i.form * 100).toFixed(1) + '% speed'),
    i.mood ? 'Mood: ' + esc(moodName(i.mood)) + ', ' + (i.mood > 0 ? '+' : '&minus;') + Math.abs(i.mood * 1.2).toFixed(1) + '% speed' : '',
    i.bursts + ' burst' + (i.bursts === 1 ? '' : 's') + ' &middot; ' + i.stumbles + ' stumble' + (i.stumbles === 1 ? '' : 's'),
    ...(me.tricks || []).filter(Boolean).map(k => '<b>' + esc(trickName(k)) + '</b>: ' + trickLine(k, i))].filter(Boolean);
  const stats = C.RACE_STATS.map((n, j) => {
    const mine = Math.round(me.st[j]), them = Math.round(rep.rivals.st[j]), d = mine - them, key = w[j] >= 0.2;
    return '<tr' + (key ? ' class="key"' : '') + '><td>' + n + (key ? ' <span class="rr-key" title="Counts most at this distance">&bull;</span>' : '') + '</td><td>' + mine + '</td><td>' + them +
      '</td><td class="' + (d > 0 ? 'up' : d < 0 ? 'dn' : '') + '">' + sgn(d) + '</td></tr>';
  }).join("");
  const helped = rep.parts.map(x => '<li>' + (x.what === "trick" ? '<b>' + esc(trickName(x.key)) + '</b>' : x.what === "aura" ? '<b>Dragon aura</b>' : x.what === "crew" ? '<b>Crew</b> (+' + x.crew + ')' : '<b>' + esc(moodName(x.mood)) + ' mood</b>') +
    ': win ' + pts(rep.now.win, x.without.win) + ' <span class="dim">&middot; top 3 ' + pts(rep.now.top3, x.without.top3) + '</span></li>').join("");
  return '<details class="rr" open><summary>Race report</summary><div class="rr-grid">' +
    '<div><h4>How it went</h4><ul class="rr-list">' + how.map(x => '<li>' + x + '</li>').join("") + '</ul></div>' +
    '<div><h4>Stats against the field <small class="dim">(' + esc(o.dist.name.toLowerCase()) + ')</small></h4>' +
    '<table class="rr-tab"><thead><tr><th></th><th>Yours</th><th>Field</th><th></th></tr></thead><tbody>' + stats + '</tbody></table>' +
    '<h4>Its chances</h4><ul class="rr-list"><li>In this field: <b>' + pct(od.win) + '</b> to win, <b>' + pct(od.top3) + '</b> top 3</li>' + helped +
    (rep.parts.length ? '' : '<li class="dim">No tricks, aura, crew or mood in play.</li>') + '</ul></div></div>' +
    '<p class="rr-foot dim">&bull; = counts most at this distance. Chances: this field run ' + REPORT_RUNS + ' times, without each one, then with it.</p></details>';
}

/* ---- the track ---------------------------------------------------------------- */
/* Laid out like the old arcade derby game, set in a swimming pool (rev 1.48.0): a crowd
   and the tiled deck at the back, six lanes of water with float ropes between them, and
   the pets as big card cut-outs standing in the water, each lane's in front of the one behind it. */
let DPR = 1, BAND = 0;
function fit(t = MAIN) {
  cv = t.cv;
  const w = Math.max(280, Math.min(920, Math.floor(t.wrap.clientWidth)));
  const lh = Math.max(24, Math.min(40, Math.round(w / 19))), band = Math.round(lh * 1.7), h = band + t.lanes * lh + 10;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  W = w; H = h; LH = lh;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv.style.width = w + "px"; cv.style.height = h + "px";
  }
  BAND = band; DPR = dpr;
  ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
const offscreen = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * DPR)); c.height = Math.max(1, Math.round(h * DPR)); return c; };
const frac = v => v - Math.floor(v);
const noise = (a, b) => frac(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);

/* Everything that does not move, drawn once per size and theme. */
const boards = new Map();
const CROWD = ["#e4572e", "#f2a541", "#4f6fd8", "#a05cc5", "#17bebb", "#e9e4d4", "#d9534f", "#3f8a4c", "#f7d6a8"];
const SKIN = ["#f1c9a5", "#d9a57c", "#a8744f", "#7a4f33", "#f6dcc2"];
function backdrop(dark, x0, x1, n) {
  const key = [W, H, DPR, dark, n, canvasEpoch()].join("|");
  if (boards.has(key)) return boards.get(key);
  const board = offscreen(W, H);
  if (boards.size > 5) boards.clear();
  boards.set(key, board);
  const c = board.getContext("2d"), top = BAND, crowdH = BAND * 0.62;
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
  c.fillStyle = dark ? "#1b2a3a" : "#cfe3f2";                                       /* the stand */
  c.fillRect(0, 0, W, top);
  for (let row = 0; row < 3; row++) {                                              /* the crowd: hats, heads and shoulders */
    const y = crowdH * (0.3 + row * 0.3), step = 11;
    for (let x = (row % 2) * 5.5 - 3; x < W + step; x += step) {
      const q = noise(x, row), body = CROWD[Math.floor(noise(x + 1, row) * CROWD.length)];
      c.fillStyle = body; c.beginPath(); c.ellipse(x, y + 7.5, 5.6, 5, 0, 0, 6.2832); c.fill();
      c.fillStyle = SKIN[Math.floor(q * SKIN.length)]; c.beginPath(); c.arc(x, y, 3.3, 0, 6.2832); c.fill();
      if (noise(x, row + 9) < 0.6) {                                               /* a hat */
        c.fillStyle = CROWD[Math.floor(noise(x + 2, row + 5) * CROWD.length)];
        c.fillRect(x - 4.6, y - 2.6, 9.2, 1.5); c.fillRect(x - 2.6, y - 5.4, 5.2, 3);
      }
    }
  }
  if (dark) { c.fillStyle = "rgba(6,18,30,.35)"; c.fillRect(0, 0, W, crowdH + 4); }
  const fy = crowdH + 1, fh = top - fy, tile = dark ? "#33475a" : "#e9e2d0", grout = dark ? "rgba(0,0,0,.3)" : "rgba(120,105,80,.28)";
  const deck = (x, y, w, h) => {                                                   /* poolside tiles */
    c.fillStyle = tile; c.fillRect(x, y, w, h);
    c.fillStyle = grout;
    for (let tx = x + 9; tx < x + w; tx += 10) c.fillRect(tx, y, 1, h);
    for (let ty = y + 9; ty < y + h; ty += 10) c.fillRect(x, ty, w, 1);
  };
  deck(0, fy, W, fh);
  for (let i = 0; i < n; i++) {                                                    /* the lanes: water, a line on the floor, light on the surface */
    const y = top + i * LH, g = c.createLinearGradient(0, y, 0, y + LH);
    g.addColorStop(0, dark ? "#125a8a" : "#3db4ea"); g.addColorStop(1, dark ? "#0c4169" : "#2496d6");
    c.fillStyle = g; c.fillRect(0, y, W, LH);
    c.fillStyle = dark ? "rgba(2,16,32,.5)" : "rgba(12,52,96,.42)";
    c.fillRect(x0 + 14, y + LH * 0.62, x1 - x0 - 28, 3);                           /* the floor line and its two T ends */
    c.fillRect(x0 + 14, y + LH * 0.62 - 4, 3, 11); c.fillRect(x1 - 17, y + LH * 0.62 - 4, 3, 11);
    c.strokeStyle = "rgba(255,255,255," + (dark ? 0.09 : 0.2) + ")"; c.lineWidth = 1.2;
    for (let k = 0; k < 2; k++) {
      c.beginPath();
      for (let x = x0; x <= x1; x += 6) c.lineTo(x, y + LH * (0.25 + k * 0.3) + Math.sin(x * 0.045 + i * 2.1 + k * 1.7) * 2.2 + Math.sin(x * 0.11 + k) * 1);
      c.stroke();
    }
  }
  for (let i = 1; i < n; i++) {                                                    /* float ropes: red by the walls, then blue and white */
    const y = top + i * LH;
    c.fillStyle = "rgba(0,0,0,.18)"; c.fillRect(x0, y + 1.5, x1 - x0, 2);
    for (let x = x0 + 5, k = 0; x < x1 - 2; x += 6.5, k++) {
      const end = x < x0 + 46 || x > x1 - 46;
      c.fillStyle = end ? "#e2483d" : k % 4 < 2 ? "#f6f8fa" : "#2b63c9";
      c.beginPath(); c.arc(x, y, 2.9, 0, 6.2832); c.fill();
    }
  }
  deck(0, top, x0 - 2, n * LH);                                                    /* the starting end, where the lane numbers sit */
  deck(0, top + n * LH, W, H - top - n * LH);
  c.fillStyle = dark ? "#cfd8dc" : "#ffffff";                                      /* the pool's white edge, all round */
  c.fillRect(0, top - 3, W, 3); c.fillRect(0, top + n * LH, W, 2.5); c.fillRect(x0 - 2, top, 4, n * LH);
  const sq = LH / 3;                                                               /* finish: two columns of checks on the far wall */
  for (let k = 0; k < 2; k++) for (let q = 0; q < n * 3; q++) {
    c.fillStyle = (k + q) % 2 ? "#f4f6f7" : "#16202a";
    c.fillRect(x1 + k * sq, top + q * sq, sq, sq);
  }
  deck(x1 + 2 * sq, top, W - x1 - 2 * sq, n * LH);
  return board;
}

/* A pet as a card cut-out: the drawing with a white border round its outline, facing
   right. Made once per pet and size. */
const cuts = new Map();
/* The hat a racer wears (rev 1.58.5): its owner's personal or Hat-shop hat; strangers wear none. */
function hatFor(f) {
  const who = f.me ? shopFor() : f.owner || f.who ? findParticipant(f.owner || f.who) : null;
  return who ? hatOf(who) : "";
}
function cutout(f, pr) {
  const hat = hatFor(f), key = [f.kind, f.hue, hat, pr, DPR, lineArt.on, lineArt.style, lineArt.dark, canvasEpoch()].join("|");
  let s = cuts.get(key);
  if (s) return s;
  const size = Math.ceil(pr * (hat ? 4.4 : 3.5)), low = hat ? pr * 0.4 : 0, edge = Math.max(2, pr * 0.11);   /* room above for a hat */
  const pet = offscreen(size, size), pc = pet.getContext("2d");
  const draw = (r, h) => {
    pc.setTransform(1, 0, 0, 1, 0, 0); pc.clearRect(0, 0, pet.width, pet.height);
    pc.setTransform(DPR, 0, 0, DPR, 0, 0);
    pc.translate(size / 2, size / 2 + low); pc.scale(-1, 1);                       /* pets are drawn facing left */
    const was = hatClock.t; hatClock.t = 0;                                         /* a still picture: moving parts at rest */
    drawPortrait(pc, 0, 0.6 * r, r, f.kind, f.hue, false, h);
    hatClock.t = was;
  };
  /* the box the drawing covers, in px from the middle: { w, h, foot } */
  const box = () => {
    const d = pc.getImageData(0, 0, pet.width, pet.height).data, w = pet.width, h = pet.height;
    let x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (d[(y * w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return x1 < 0 ? { w: pr * 2, h: pr * 2, foot: pr, head: -pr } : { w: (x1 - x0) / DPR, h: (y1 - y0) / DPR, foot: y1 / DPR - size / 2, head: y0 / DPR - size / 2 };
  };
  draw(pr, !!hat);                                                                  /* sized by the pet alone, hat left off */
  let b = box();
  const grow = Math.min(1.9, pr * 2.6 / Math.max(1, b.w), pr * 1.95 / Math.max(1, b.h));     /* every cut-out about the same size */
  if (hat || Math.abs(grow - 1) > 0.04) { draw(pr * grow, hat); b = box(); }
  const white = offscreen(size, size), wc = white.getContext("2d");
  wc.drawImage(pet, 0, 0);
  wc.globalCompositeOperation = "source-in"; wc.fillStyle = "#fbfbf7"; wc.fillRect(0, 0, white.width, white.height);
  const out = offscreen(size, size), oc = out.getContext("2d");
  for (let a = 0; a < 16; a++) oc.drawImage(white, Math.cos(a * 0.3927) * edge * DPR, Math.sin(a * 0.3927) * edge * DPR);
  oc.drawImage(white, 0, 0);
  oc.drawImage(pet, 0, 0);
  s = { img: out, size, foot: b.foot + edge, tall: b.foot - b.head + 2 * edge };
  if (cuts.size > 48) cuts.clear();
  cuts.set(key, s);
  return s;
}

/* The still picture: the field on the start line, or the last race at the finish. */
function paint() {
  if (!cv || !$("raceWrap").clientWidth) return;
  if (run) { drawRun(performance.now()); return; }
  const p = shopFor();
  if (!p) return;
  if (shown) { drawTrack(shown, shown.res.frames.at(-1).x, null, null, shown.res.secs + 9, 0, ""); if (laugh) drawLaugh(performance.now()); return; }
  if (pick.pet !== HOUSE && !has(p.pets, pick.pet)) return;
  const house = pick.pet === HOUSE, setup = house ? raceSetup(p, HOUSE) : raceSetup(p, pick.pet, todayKey(), clsFor(p, pick.pet).key, pick.dist);
  drawTrack({ setup, out: { color: p.color, bet: house ? betOf() : null } }, setup.field.map(() => 0), null, null, -1, 0, "");
}

/* Where everyone is at race time rt: { x, f, sp }. */
function frameAt(res, rt) {
  const fr = res.frames, at = Math.min(fr.length - 1, rt / FRAME_SECS), i = Math.floor(at), a = at - i, j = Math.min(fr.length - 1, i + 1);
  return { x: fr[i].x.map((v, n) => v + (fr[j].x[n] - v) * a), f: fr[i].f, sp: fr[i].x.map((v, n) => (fr[j].x[n] - v) / FRAME_SECS) };
}
function drawRun(now) {
  const t = (now - run.t0) / 1000 - R.countSecs, rt = Math.max(0, t) * RATE, at = frameAt(run.res, rt);
  drawTrack(run, at.x, at.f, at.sp, rt, now / 1000, t < 0 ? String(Math.ceil(-t)) : t < 0.7 ? "Go" : "");
}

/* Speed lines behind a cut-out at (px, cy): tapered streaks that are long and thin at
   speed, a few of them drawn afresh many times a second so they flicker like a comic
   panel, with spray thrown back along the water. hot = in a burst. */
function speedLines(px, cy, base, pr, v, hot, clock, lane) {
  const beat = Math.floor(clock * 14), back = px - pr * 0.95, count = hot ? 7 : 4;
  for (let j = 0; j < count; j++) {
    const q = noise(beat + j * 7.3, lane + 1), q2 = noise(beat * 1.7 + j, lane + 4);
    if (!hot && q2 < 0.25) continue;                                                /* gaps: not every line every beat */
    const y = cy + (q - 0.5) * pr * 1.5, len = pr * (0.7 + 2.1 * v * q2) * (hot ? 1.9 : 1), thick = (hot ? 2.6 : 1.7) * (0.6 + q2 * 0.6);
    const xa = back - q * pr * 0.5, g = ctx.createLinearGradient(xa - len, 0, xa, 0);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(1, hot ? "rgba(255,236,150," + (0.55 + 0.4 * v) + ")" : "rgba(255,255,255," + (0.25 + 0.5 * v) + ")");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(xa - len, y); ctx.lineTo(xa, y - thick / 2); ctx.lineTo(xa, y + thick / 2); ctx.closePath(); ctx.fill();
  }
  for (let d = 0; d < (hot ? 5 : 3); d++) {                                           /* dust: puffs that drift back, grow and fade */
    const life = frac(clock * (hot ? 2.6 : 1.9) + d / (hot ? 5 : 3) + lane * 0.37), k = 1 - life;
    ctx.fillStyle = "rgba(255,255,255," + (0.7 * k * Math.min(1, v * 1.4)) + ")";
    ctx.beginPath(); ctx.arc(px - pr * 0.5 - life * pr * (hot ? 2.4 : 1.5), base - 3 - life * pr * 0.35, 1.5 + life * pr * 0.2, 0, 6.2832); ctx.fill();
  }
}

/* Who is in front (rev 1.66.1): -1 before anyone moves, the winner once it is home. A pet has to be
   clearly past the leader to take over, so two level pets don't make the sign flicker. */
function leaderOf(r, x, rt) {
  if (!r.res || !(rt > 0)) return -1;
  const win = r.res.place.indexOf(1);
  if (rt >= r.res.time[win]) return win;
  const top = x.indexOf(Math.max(...x)), was = r.lead ? r.lead.i : -1;
  if (!(x[top] > 0)) return -1;
  return was >= 0 && x[top] - x[was] < 0.15 ? was : top;
}
/* The sign over the crowd: who leads, then who won. */
function drawLeadSign(f, i, won) {
  const fs = Math.round(Math.max(10, Math.min(14, LH * 0.38))), h = fs + 8, d = fs * 0.62, name = f.who ? f.who + "'s " + petLabel(f.kind) : racer(f, true);
  const label = won ? "Winner" : "In the lead";
  ctx.save();
  ctx.textAlign = "left"; ctx.textBaseline = "middle";
  ctx.font = "700 " + (fs - 2) + "px system-ui, sans-serif"; const lw = ctx.measureText(label).width;
  ctx.font = "800 " + fs + "px system-ui, sans-serif"; const nw = Math.min(ctx.measureText(name).width, W - lw - 2 * d - 50);
  const w = 10 + lw + 8 + 2 * d + 6 + nw + 10, x = (W - w) / 2, y = 2, cy = y + h / 2 + 0.5;
  ctx.fillStyle = "#0b2238"; ctx.strokeStyle = "#f4c542"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#fff"; ctx.fillText(name, x + 24 + lw + 2 * d, cy, nw);
  ctx.font = "700 " + (fs - 2) + "px system-ui, sans-serif"; ctx.fillStyle = "#ffd976"; ctx.fillText(label, x + 10, cy);
  ctx.fillStyle = LANE_COL[i]; ctx.beginPath(); ctx.arc(x + 18 + lw + d, cy - 0.5, d, 0, 6.2832); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.fillText(String(i + 1), x + 18 + lw + d, cy);
  ctx.restore();
}
/* The gold "1st" tag pointing at the leader; it pops when the lead changes. */
function drawLeadTag(px, y, age) {
  const fs = Math.round(Math.max(9, Math.min(13, LH * 0.34))), w = fs * 2.3, h = fs + 5, k = age < 0.3 ? 1 + 0.5 * (1 - age / 0.3) : 1;
  ctx.save();
  ctx.translate(px, y); ctx.scale(k, k);
  ctx.beginPath(); ctx.roundRect(-w / 2, -h - 5, w, h, 5); ctx.moveTo(-5, -5.5); ctx.lineTo(5, -5.5); ctx.lineTo(0, 0); ctx.closePath();
  ctx.lineJoin = "round"; ctx.lineWidth = 3; ctx.strokeStyle = "#0b2238"; ctx.stroke();
  ctx.fillStyle = "#f4c542"; ctx.fill();
  ctx.font = "900 " + fs + "px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = "#0b2238"; ctx.fillText("1st", 0, -h / 2 - 4.5);
  ctx.restore();
}

/* r: { setup, out: { color, bet } [, res] }; x: where each lane is (0..track); f: flags;
   sp: speeds; rt: the race clock (-1 = not started); clock: seconds, for the motion. */
function drawTrack(r, x, f, sp, rt, clock, word, target) {
  fit(target);
  const field = r.setup.field, n = field.length, top = BAND, pr = LH * 0.82, x0 = 30 + pr * 1.3, x1 = W - 56, sq = LH / 3, L = (r.res && r.res.track) || R.track;
  const dark = getComputedStyle(document.documentElement).colorScheme === "dark";
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(backdrop(dark, x0, x1, n), 0, 0, W, H);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (let i = 0; i < n; i++) {                                                     /* lane plates: whose lane, and the one with the money on it */
    const y = top + i * LH, cy = y + LH / 2 - 1, bet = r.out.bet && r.out.bet.on === i;
    const tint = field[i].tint || (field[i].me ? r.out.color || "#1688d4" : "");
    if (tint) { ctx.fillStyle = tint; ctx.globalAlpha = 0.32; ctx.fillRect(x0 + 2, y + 3, x1 - x0 - 2, LH - 6); ctx.globalAlpha = 1; }
    ctx.fillStyle = LANE_COL[i];
    ctx.beginPath(); ctx.arc(15, cy, Math.min(9, LH * 0.34), 0, 6.2832); ctx.fill();
    if (bet) { ctx.strokeStyle = "#f4c542"; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(15, cy, Math.min(9, LH * 0.34) + 3, 0, 6.2832); ctx.stroke(); }
    ctx.fillStyle = "#fff"; ctx.font = "700 " + Math.round(Math.min(11, LH * 0.4)) + "px system-ui, sans-serif";
    ctx.fillText(String(i + 1), 15, cy + 0.5);
  }
  for (let i = 0; i < n; i++) {                                                     /* back lane first: each cut-out stands in front of the last */
    const base = top + (i + 1) * LH - 6, cy = base - pr * 1.02;
    const moving = rt >= 0 && x[i] < L && x[i] > 0, flag = f ? f[i] : 0, v = sp ? Math.min(1.4, Math.max(0, sp[i]) / 6.5) : 0;
    const px = x0 + (x1 - pr * 1.15 - x0) * x[i] / L, cut = cutout(field[i], pr);
    if (moving && flag !== 2 && v > 0.2) speedLines(px, cy, base, pr, v, flag === 1, clock, i);
    ctx.fillStyle = "rgba(4,30,60,.28)";                                            /* its shadow in the water and a ripple ring */
    ctx.beginPath(); ctx.ellipse(px, base + 1, pr * 0.95, 2.8, 0, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(px, base + 1, pr * (1.05 + (moving ? frac(clock * 1.8 + i * 0.3) * 0.35 : 0)), 3.4, 0, 0, 6.2832); ctx.stroke();
    if (field[i].aura) {                                                            /* the dragon's aura: a warm glow that breathes */
      const gl = ctx.createRadialGradient(px, cy, pr * 0.2, px, cy, pr * 1.5), a = 0.42 + 0.14 * Math.sin(clock * 3 + i);
      gl.addColorStop(0, "rgba(255,206,84," + a.toFixed(3) + ")"); gl.addColorStop(1, "rgba(255,150,30,0)");
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(px, cy, pr * 1.5, 0, 6.2832); ctx.fill();
    }
    ctx.save();
    ctx.translate(px, base);                                                        /* a cut-out rocks about its foot */
    ctx.rotate(flag === 2 ? Math.sin(clock * 22) * 0.2 : flag === 1 ? 0.09 : moving ? Math.sin(clock * 11 + i * 1.7) * 0.035 : 0);
    ctx.drawImage(cut.img, -cut.size / 2, -cut.foot - cut.size / 2 + (moving ? Math.abs(Math.sin(clock * 11 + i * 1.7)) * -1.6 : 0), cut.size, cut.size);
    ctx.restore();
    if (flag === 2) {                                                               /* a stumble: a splash */
      for (let d = 0; d < 7; d++) {
        const life = frac(clock * 2.2 + d * 0.143), a = -0.3 - d * 0.42;
        ctx.fillStyle = "rgba(" + (d % 2 ? "190,232,255," : "255,255,255,") + (1 - life) + ")";
        ctx.beginPath(); ctx.arc(px + Math.cos(a) * life * pr * 1.7, base - 3 + Math.sin(a) * life * pr * 1.5 + life * life * pr * 1.2, 1.3 + (1 - life) * 1.5, 0, 6.2832); ctx.fill();
      }
    }
    const res = r.res;
    if (res && rt >= res.time[i]) {
      ctx.font = "800 " + Math.round(Math.min(13, LH * 0.45)) + "px system-ui, sans-serif"; ctx.textAlign = "left";
      ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,.45)"; ctx.fillStyle = res.place[i] === 1 ? "#f4c542" : "#fff";
      ctx.strokeText(ORD[res.place[i] - 1], x1 + 2 * sq + 5, top + (i + 0.5) * LH); ctx.fillText(ORD[res.place[i] - 1], x1 + 2 * sq + 5, top + (i + 0.5) * LH);
      ctx.textAlign = "center";
    }
  }
  const lead = leaderOf(r, x, rt);
  if (lead >= 0) {                                                                  /* last, so no cut-out covers it */
    if (!r.lead || r.lead.i !== lead) r.lead = { i: lead, at: clock };
    const cut = cutout(field[lead], pr), y = Math.max(LH * 0.38 + 34, top + (lead + 1) * LH - 6 - cut.tall - 1);
    drawLeadSign(field[lead], lead, rt >= r.res.time[lead]);
    drawLeadTag(x0 + (x1 - pr * 1.15 - x0) * x[lead] / L, y, clock > 0 ? Math.max(0, clock - r.lead.at) : 1);
  }
  if (word) {
    ctx.font = "900 " + Math.round(LH * 2.6) + "px system-ui, sans-serif";
    ctx.lineWidth = 7; ctx.strokeStyle = "rgba(6,34,66,.8)"; ctx.fillStyle = "#fff";
    ctx.strokeText(word, W / 2, top + n * LH / 2); ctx.fillText(word, W / 2, top + n * LH / 2);
  }
}

/* ---- live 1v1 races ------------------------------------------------------------- */
/* A challenge is a record in the challenger's file; accepting it writes the race into
   the accepter's file (shop.js). Every open page then finds that record (watchDuels runs
   after each render) and plays the race in an overlay, timed from the record's own clock
   time, so all screens show the same moment. */
let duel = null;                    /* the race in the overlay: { take, field, res, start, done, setup, out } */
const duelSeen = new Set();
const askPick = { id: "", pet: -1 };
const whoOf = f => esc(f.who) + "&rsquo;s " + esc(petLabel(f.kind)) + (f.st && f.st.length ? ' <span class="lvx">' + rankOf(f.st) + '</span>' : '');
/* On a shared folder the other pages poll every few seconds; this tells them to look now. */
const nudge = () => { if (!store.cloud) emit("duel", {}); };

function initDuels() {
  $("duelClose").addEventListener("click", closeDuel);
  $("duelBets").addEventListener("click", e => {
    const on = e.target.closest("[data-bon]"), amt = e.target.closest("[data-bamt]"), go = e.target.closest("[data-act=bet]");
    if (on) { betPick.on = Number(on.dataset.bon); renderBets(); }
    else if (amt) { betPick.stake = Number(amt.dataset.bamt); renderBets(); }
    else if (go) placeBet();
  });
  $("duelBets").addEventListener("input", e => {
    if (e.target.id !== "betAmt") return;
    betPick.stake = Math.max(0, Math.min(C.DUEL.betMax, Math.floor(Number(e.target.value) || 0)));
    renderBets(true);
  });
  $("duelRow").addEventListener("change", e => { if (e.target.id === "duelWho") { pick.who = e.target.value; renderCasino(); } });
  $("duelRow").addEventListener("click", e => {
    const b = e.target.closest("[data-act]");
    if (b) duelAct(b.dataset.act);
  });
  $("duelAsk").addEventListener("click", e => {
    const pet = e.target.closest("[data-apet]"), b = e.target.closest("[data-act]");
    if (pet) { askPick.pet = Number(pet.dataset.apet); renderAsk(); }
    else if (b) duelAct(b.dataset.act);
  });
}

/* The Casino panel's 1v1 row: challenge someone with the picked pet, or the one waiting. */
function renderDuelRow(p, k, off) {
  const others = S.participants.filter(x => x.name !== p.name), mine = asksBy(p)[0];
  $("duelRow").hidden = off || !others.length;
  if (off || !others.length) return;
  if (mine) {
    setHtml("duelRow", '<span class="tag1">1V1</span><span>Waiting for <b>' + esc(mine.to) + '</b> to race your ' + esc(petLabel(Number(mine.pet))) + '.</span>' +
      '<button type="button" class="btn muted small" data-act="drop">Take it back</button>');
    return;
  }
  if (!others.some(x => x.name === pick.who)) pick.who = others[0].name;
  const left = duelsLeft(p, k), lv = rankOf(statsOf(p, k).st), D = C.DUEL.perDay;
  setHtml("duelRow", '<span class="tag1">1V1</span><label for="duelWho">Race</label><select id="duelWho">' +
    others.map(x => '<option value="' + esc(x.name) + '"' + (x.name === pick.who ? ' selected' : '') + '>' + esc(x.name) + '</option>').join("") + '</select>' +
    '<button type="button" class="btn primary small" data-act="ask"' + (left ? '' : ' disabled') + '>Challenge with the ' + esc(petLabel(k)) +
    ' <span class="lvx">' + lv + '</span></button><span class="dim">' + (left ? left + ' of ' + D + ' 1v1 races left today' : 'No 1v1 races left today') + '</span>');
}

/* The prompt a challenged player gets, on any tab: pick a pet, race or decline. */
function renderAsk() {
  const p = shopFor(), el = $("duelAsk"), first = p && !duel ? asksFor(p.name)[0] : null;
  el.hidden = !first;
  if (!first) return;
  ensureIcons();
  const kinds = byRank(p, Object.keys(p.pets || {}).map(Number).filter(k => k >= 0 && k < C.PET_MAX && canRace(k)));
  const rested = kinds.filter(k => duelsLeft(p, k) > 0);
  if (askPick.id !== first.ask.id || !rested.includes(askPick.pet)) {
    const worn = store.petKindFor(p);
    askPick.id = first.ask.id; askPick.pet = rested.includes(worn) ? worn : rested.length ? rested[0] : -1;
  }
  const theirs = Number(first.ask.pet), st = statsOf(first.from, theirs), why = askPick.pet >= 0 ? duelTakeBlock(p, first.from, first.ask, askPick.pet) : "";
  const petBtn = x => {
    const s = statsOf(p, x), left = duelsLeft(p, x), D = C.DUEL.perDay;
    return '<button type="button" class="race-pet' + (x === askPick.pet ? ' on' : '') + (left ? '' : ' tired') + '" data-apet="' + x + '"' + (left ? '' : ' disabled') +
      ' title="' + esc(petLabel(x)) + ' &middot; rank ' + rankOf(s.st) + ' &middot; rating ' + rating(s.st) + ' &middot; ' + (left ? left + ' of ' + D + ' 1v1 races left today' : 'no 1v1 races left today') + '">' +
      '<i class="pi pi-' + x + '"></i><span class="rl">' + rankOf(s.st) + '</span>' +
      '<span class="pips">' + Array.from({ length: D }, (_, i) => '<i' + (i < left ? ' class="on"' : '') + '></i>').join("") + '</span></button>';
  };
  setHtml("duelAsk", '<p><i class="dot" style="background:' + first.from.color + '"></i><b>' + esc(first.from.name) + '</b> wants a race. Their ' +
    '<b>' + esc(petLabel(theirs)) + '</b> <span class="dim">rank ' + rankOf(st.st) + ' &middot; rating ' + rating(st.st) + '</span></p>' +
    (kinds.length ? '<div class="race-pets" style="--per:' + Math.ceil(kinds.length / 2) + '">' + kinds.map(petBtn).join("") + '</div>' : '<p class="dim">You have no pet to race yet.</p>') +
    (why ? '<p class="dim">' + esc(why) + '</p>' : '') +
    '<div class="acts">' + (askPick.pet >= 0 ? '<button type="button" class="btn primary small" data-act="take"' + (why ? ' disabled' : '') + '>Race with the ' + esc(petLabel(askPick.pet)) + '</button>'
                                             : kinds.length ? '<span class="dim">All your pets have run their 1v1 races today.</span>' : '') +
    '<button type="button" class="btn muted small" data-act="pass">Decline</button></div>');
}

let duelBusy = false;
async function duelAct(act) {
  if (duelBusy || !hooks.guard()) return;
  const p = shopFor();
  if (!p) return;
  duelBusy = true;
  let ok = false, why = "";
  try {
    await store.serial(async () => {
      const q = fresh(p);
      if (act === "ask") {
        why = duelAskBlock(q, pick.who, pick.pet);
        ok = !why && !!(await duelAsk(q, pick.who, pick.pet));
      } else if (act === "drop") {
        const mine = asksBy(q)[0];
        ok = !!mine && !!(await duelDrop(q, mine.id));
      } else {
        const first = asksFor(q.name)[0];
        if (!first) return;
        if (act === "take") why = duelTakeBlock(q, first.from, first.ask, askPick.pet);
        ok = !why && !!(await (act === "take" ? duelTake(q, first.from, first.ask, askPick.pet) : duelPass(q, first.ask, first.from)));
      }
      if (ok) { nudge(); await hooks.settle(); }
    });
  } finally { duelBusy = false; }
  if (!ok) setMsg(why || "That didn't save.", false);
  render();
}

/* Called after every render: starts any 1v1 race this page has not shown, and keeps
   the challenge prompt right. */
export function watchDuels() {
  if (!STAGE) return;
  const now = Date.now();
  if (!duel) for (const { take, p } of duelsNow(now)) {
    if (duelSeen.has(take.id)) continue;
    duelSeen.add(take.id);
    startDuel(take, p, now);
    break;
  }
  renderAsk();
}

function startDuel(take, p, now) {
  const field = duelField(take, p), lead = duelLead(take) * 1000;    /* rev 1.60.0: a race with bets starts after its window */
  let start = Number(take.t) + lead;
  if (start - now > lead + 2000) start = now + lead;                 /* the accepter's clock runs ahead of this one */
  duel = { take, field, res: runRace(field, Number(take.seed), true), start, done: false, setup: { field }, out: {} };
  ensureIcons();
  $("duelTitle").innerHTML = '<i class="dot" style="background:' + field[0].tint + '"></i>' + whoOf(field[0]) + '<span class="vs">vs</span>' +
                             '<i class="dot" style="background:' + field[1].tint + '"></i>' + whoOf(field[1]);
  $("duelResult").textContent = "";
  $("duelStage").hidden = false;
  chatShow(take.id);
  $("duelAsk").hidden = true;
  duel.p = p; duel.sec = -1;
  if (betPick.take !== take.id) Object.assign(betPick, { take: take.id, on: -1 });
  renderBets();
  requestAnimationFrame(duelTick);
}

/* ---- 1v1 bets (rev 1.60.0): a window before the start; anyone backs either pet at the booker's odds ---- */
const betPick = { take: "", on: -1, stake: 10 };
let betBusy = false;
function renderBets(typing) {
  const el = $("duelBets");
  if (!duel || !(Number(duel.take.lead) > 0)) { el.hidden = true; return; }
  el.hidden = false;
  const { take, p: taker, field } = duel, me = shopFor(), now = Date.now(), open = now < betsClose(take);
  const odds = duelOdds(take, taker), mine = me ? duelBetOf(me, take.id) : null, all = duelBets(take.id);
  const name = i => esc(field[i].who) + '&rsquo;s ' + esc(petLabel(field[i].kind));
  const pool = all.reduce((a, b) => a + (Number(b.s.bet) || 0), 0);
  const crowd = all.length ? all.length + ' bet' + (all.length === 1 ? '' : 's') + ' &middot; ' + pool + ' shells' : 'No bets yet';
  if (mine) {
    const i = Number(mine.on), done = duel.done;
    setHtml("duelBets", '<p class="db-head"><b>Your bet:</b> ' + mine.bet + ' shells on ' + name(i) + ' &middot; pays ' + mine.pay +
      (done ? (Number(mine.won) ? ' <span class="pill good">+' + mine.won + ' shells</span>' : ' <span class="dim">&middot; lost</span>') : '') +
      '<span class="dim db-crowd">' + crowd + (open && !done ? ' &middot; closes in ' + Math.ceil((betsClose(take) - now) / 1000) + ' s' : '') + '</span></p>');
    return;
  }
  if (!open) { setHtml("duelBets", '<p class="db-head dim">Bets are closed &middot; ' + crowd + '</p>'); return; }
  const stake = betPick.stake, why = !me ? "Set your glass to bet." : betPick.on < 0 ? "" : duelBetBlock(me, take, taker, betPick.on, stake, now);
  const side = i => {
    const pay = duelPay(take, taker, i, stake || 1);
    return '<button type="button" class="db-side' + (betPick.on === i ? ' on' : '') + '" data-bon="' + i + '"' + (pay ? '' : ' disabled') + '>' +
      '<i class="dot" style="background:' + field[i].tint + '"></i><b>' + name(i) + '</b><small>' + pct(odds[i]) + ' to win &middot; ' +
      (pay ? 'x' + (Math.floor(Math.min(C.RACE.maxMult, C.RACE.edge / odds[i]) * 100) / 100).toFixed(2) : 'no bets') + '</small></button>';
  };
  const html = '<p class="db-head"><b>Place your bets</b><span class="dim db-crowd">' + crowd + ' &middot; closes in ' + Math.ceil((betsClose(take) - now) / 1000) + ' s</span></p>' +
    '<div class="db-sides">' + side(0) + side(1) + '</div>' +
    '<div class="db-stake"><label for="betAmt">Shells</label><input id="betAmt" type="number" min="1" max="' + C.DUEL.betMax + '" step="1" inputmode="numeric" value="' + (stake || '') + '">' +
    '<span class="seg-group">' + C.STAKES.map(v => '<button type="button" class="seg' + (v === stake ? ' on' : '') + '" data-bamt="' + v + '">' + v + '</button>').join("") + '</span>' +
    '<button type="button" class="btn primary small" data-act="bet"' + (betPick.on < 0 || why || betBusy ? ' disabled' : '') + '>' +
      (betPick.on < 0 ? 'Pick a pet' : 'Bet ' + (stake || 0) + ' &middot; pays ' + (duelPay(take, taker, betPick.on, stake) || 0)) + '</button></div>' +
    (why ? '<p class="dim db-why">' + esc(why) + '</p>' : '');
  if (typing) {                                                     /* keep the box being typed in: change only the rest */
    const keep = $("betAmt"), focus = document.activeElement === keep, at = keep ? keep.selectionStart : 0;
    setHtml("duelBets", html);
    if (focus && $("betAmt")) { $("betAmt").focus(); try { $("betAmt").setSelectionRange(at, at); } catch (e) { /* number inputs */ } }
  } else setHtml("duelBets", html);
}
async function placeBet() {
  if (!duel || betBusy || betPick.on < 0 || !hooks.guard()) return;
  const me = shopFor();
  if (!me) return;
  const { take, p: taker } = duel, on = betPick.on, stake = betPick.stake;
  betBusy = true; renderBets();
  let ok = false, why = "";
  try {
    await store.serial(async () => {
      const q = fresh(me);
      why = duelBetBlock(q, take, taker, on, stake);
      ok = !why && !!(await duelBet(q, take, taker, on, stake));
      if (ok) await hooks.settle();
    });
  } finally { betBusy = false; }
  setMsg(ok ? "Bet placed." : why || "That didn't save.", ok);
  render();
  renderBets();
}

function drawDuel() {
  const t = (Date.now() - duel.start) / 1000, rt = Math.max(0, t) * RATE, at = frameAt(duel.res, rt);
  drawTrack(duel, at.x, at.f, at.sp, t < 0 ? -1 : rt, performance.now() / 1000, t < 0 ? (t > -3 ? String(Math.ceil(-t)) : "") : t < 0.7 ? "Go" : "", STAGE);
  return rt;
}

function duelTick() {
  if (!duel) return;
  const sec = Math.floor(Date.now() / 1000);
  if (sec !== duel.sec) { duel.sec = sec; if (document.activeElement !== $("betAmt")) renderBets(); }
  const rt = drawDuel();
  if (rt < duel.res.secs) { requestAnimationFrame(duelTick); return; }
  if (duel.done) return;
  duel.done = true;
  raceDone.add(duel.take.id);                                         /* bets on it may show now (reveal.js) */
  const w = duel.field[duel.res.place[0] === 1 ? 0 : 1], id = duel.take.id, me = shopFor(), mine = me ? duelBetOf(me, id) : null;
  $("duelResult").innerHTML = whoOf(w) + " wins.";
  renderBets();
  setMsg(w.who + "'s " + petLabel(w.kind) + " won the race." + (mine ? Number(mine.won) ? " Your bet paid " + mine.won + " shells." : " Your bet lost." : ""), true);
  render();                                                           /* the activity line and the records show now */
  setTimeout(() => { if (duel && duel.take.id === id) closeDuel(); }, C.DUEL.endSecs * 1000);
}

function closeDuel() {
  if (duel && duel.done) raceDone.add(duel.take.id);
  duel = null;
  chatShow(null);
  $("duelStage").hidden = true;
  $("duelBets").hidden = true;
  watchDuels();                                                       /* another race may be waiting, or a challenge */
}

function tick(now) {
  if (!run) return;
  drawRun(now);
  if (((now - run.t0) / 1000 - R.countSecs) * RATE >= run.res.secs + R.endSecs) finish();
  else requestAnimationFrame(tick);
}

/* ---- the winner laughs (rev 1.50.5) ---------------------------------------------- */
/* Your own pet finished out of the first three: the winner pops up from the bottom of
   the pool, shakes with laughter and sinks back. None under reduced motion. */
let laugh = null;                 /* { t0, f: the winner's racer, id } */
const easeOut = x => 1 - (1 - x) * (1 - x) * (1 - x);
function drawLaugh(now) {
  const t = (now - laugh.t0) / 1000, T = R.laughSecs;
  if (t >= T) return false;
  const pr = LH * 0.82 * 2.1, cut = cutout(laugh.f, LH * 0.82), size = cut.size * 2.1;
  const up = t < 0.38 ? easeOut(t / 0.38) : t > T - 0.42 ? 1 - easeOut((t - (T - 0.42)) / 0.42) : 1;
  const laughing = t > 0.3 && t < T - 0.35, beat = Math.sin(t * 19);
  const x = W * 0.5, rest = H - pr * 1.05, y = H + size * 0.55 + (rest - H - size * 0.55) * up + (laughing ? Math.abs(beat) * -pr * 0.07 : 0);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(laughing ? beat * 0.06 : 0);
  ctx.drawImage(cut.img, -size / 2, -size / 2 - cut.foot * 2.1, size, size);
  ctx.restore();
  if (laughing) {                                                   /* HA HA, a word at a time, bouncing */
    const n = Math.min(3, 1 + Math.floor((t - 0.3) / 0.35)), fs = Math.round(Math.max(14, LH * 0.62));
    ctx.save();
    ctx.font = "900 " + fs + "px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.lineWidth = Math.max(3, fs * 0.2); ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(10,30,55,.85)"; ctx.fillStyle = "#fff";
    for (let i = 0; i < n; i++) {
      const wx = x + size * 0.42 + i * fs * 1.7, wy = rest - size * 0.32 - i * fs * 0.55 + Math.sin(t * 14 + i * 1.7) * fs * 0.12;
      ctx.strokeText("HA", wx, wy); ctx.fillText("HA", wx, wy);
    }
    ctx.restore();
  }
  return true;
}
function laughTick(now) {
  if (!laugh || !shown || shown.id !== laugh.id) { laugh = null; return; }
  drawTrack(shown, shown.res.frames.at(-1).x, null, null, shown.res.secs + 9, 0, "");
  if (drawLaugh(now)) requestAnimationFrame(laughTick);
  else { laugh = null; paint(); }
}

function finish() {
  const o = run.out;
  raceDone.add(run.id);
  shown = run; run = null; busy = false;
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (o.kind !== HOUSE && o.place > 3 && !reduce) {
    laugh = { t0: performance.now() + 350, f: o.field[o.places.indexOf(1)], id: shown.id };
    requestAnimationFrame(laughTick);
  }
  render();                                          /* balances, the Pets tab, the activity list */
  const who = o.kind === HOUSE ? o.name + " backed the " + petLabel(o.field[o.bet.on].kind) + ", which" : o.name + "'s " + petLabel(o.kind);
  setMsg(who + " finished " + ORD[(o.kind === HOUSE ? o.places[o.bet.on] : o.place) - 1] + (o.cls ? " in the " + o.cls.name : "") + (o.won ? ": +" + money(o.won, o.bet.cur) + "." : "."), !!o.won);
}

/* ---- the race button ------------------------------------------------------------ */
async function go() {
  if (run || busy) return;
  if (shown) { shown = null; laugh = null; renderCasino(); return; }
  if (!hooks.guard()) return;
  const p = shopFor();
  if (!p) return;
  const k = pick.pet, bet = betOf(), house = k === HOUSE, cls = house ? null : clsFor(p, k), dist = pick.dist;
  busy = true;
  $("raceGo").disabled = true;
  let out = null, why = "";
  await store.serial(async () => {
    const q = fresh(p), setup = house ? raceSetup(q, k) : raceSetup(q, k, todayKey(), cls.key, dist);
    if (setup.key !== pick.key) { why = "The field changed. Look again."; return; }    /* another page raced this pet meanwhile */
    why = house ? raceBlock(q, k, bet) : classBlock(q, k, cls.key, dist);
    if (why) return;
    out = house ? await racePlay(q, k, bet) : await classPlay(q, k, cls.key, dist);
    if (!out) { why = "That didn't save."; return; }
    run = { id: out.id, out, setup, res: runRace(out.field, out.seed, true, out.len), t0: performance.now() };
    await hooks.settle();
  });
  if (!out) { busy = false; renderCasino(); $("raceNote").textContent = why; return; }
  renderCasino();
  requestAnimationFrame(tick);
  /* the next field's odds take a moment to work out: do it under the countdown, not at "Next race" */
  setTimeout(() => { const q = shopFor(); if (q && (house || has(q.pets, k))) { if (house) raceSetup(q, k); else raceSetup(q, k, todayKey(), clsFor(q, k).key, dist); } }, 600);
}

/* The track is sized to its column when the tab opens. */
export function casinoTabChanged(active) { if (active) paint(); }
