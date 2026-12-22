/* Rendering. Everything here reads state and writes DOM; nothing saves.
   Panels are built as strings and written only when they change (setHtml),
   so a 6-second poll with no news costs almost nothing. */

import * as C from "./config.js";
import { S, personalGoal, capFor, totalOn, metGoal, pastCap, atCap, dayScoreFor, streaks,
         standingsFor, winnerOf, orderedBy, activeParticipants, isActive, findParticipant,
         currentGoal, currentGoalFor, currentAnnualGoal, currentIdleMax, goalTunables, legacyFlat,
         challengeStart, challengeEnd, yearElapsed, teamYearTotal, yearTargets, seasonStats,
         recentDays, topOf, dayRec, dayLeaders, dayResult, wonDay, satOut,
         duplicateNames, isAway, openAwaySince, goalForDate, petEventTimes, allDateKeys, dayWinners, wearsMedal } from "./model.js";
import { petKindFor, isGrave, gravesOf,
         graveLine, petLabel, petName, petRarityOf, petBinIndex, petGridOrder, penFound,
         penOf, penKinds, pensOf, penAlive, penBuried, pen3Earned, pen3Open, PEN3_CLOSED,
         hashHue, hueOf, rarityLabel, undoEffect, rollOdds, isReward, rewardPen, dragonInfo } from "./pets.js";
import { crownSvg, jesterSvg, hatSvg, drawPortrait, drawCritter, drawHeadstone, drawCoin, hatKeyFor, drawMedal, holidayOn, glassHatSvg, EVENTS, eventRange, eventDefault, setEventRanges } from "./art.js";
import * as G from "./glass.js";
import { diag, dir, cloud, sourceName } from "./store.js";
import { defs as petDefs, bodyBox, hats as petHats, petSource, setLineArt, lineArt } from "./petdefs.js";
import { shownKind, hiddenPets, shownBalance, shownShells, hiddenIds, rollHoldLeft, rollCardDone } from "./reveal.js";
import { undoneIds } from "./adjust.js";
import { spendsOn, shopDay, lookOf, hatOf, winShare, casinoOn, addCasino, petRanking, whiners } from "./shop.js";
import { COSMETICS, drawShell } from "./cosmetics.js";
import { applyPrices, priceList, cleanPrices } from "./prices.js";
import { isHydrationDay, teamSplash } from "./hydration.js";
import { setHydrationDay } from "./hydfx.js";
import { setHolidayTheme, seasonsOn, seasonOf } from "./themefx.js";
import { setWaterDither } from "./dither.js";
import { MONSTERS, devBoss, setMonsterHp } from "./monsterfx.js";
import { monsterNow, fight, rulesOf } from "./monster.js";
import { holdsDragon } from "./dragon.js";
import { rankOf, statsOf } from "./race.js";

import { msgOf, isNew, openMsgs, whenText, mentionsMe, msgHtml, pingsAll } from "./msg.js";
import { offerState, findOffer, amountText, gives, asks } from "./trade.js";
import { $, esc, fmt, fmtOz, fmtGal, todayKey, dateKey, prettyTime, has, parseKey, shiftKey, aAn } from "./util.js";

/* Set by app.js: the Shop tab renders from shopui.js, which imports this module. */
export const uiHooks = { renderShop: null, renderCasino: null, renderMarket: null, renderTrain: null, duels: null, bottle: null, tape: null, bank: null, chest: null, pings: null, trades: null };

export const ui = { tab: "today", amount: C.DEFAULT_AMOUNT, connected: false, lastSync: "", petPen: {}, shopPen: 0,
                    armed: "",     /* eid of the pour whose undo is waiting for a second click */
                    admin: true }; /* false for a cloud code without admin: roster and settings are read-only */

/* ---- DOM helpers -------------------------------------------------------- */
const htmlCache = {};
export function setHtml(id, html) {
  if (htmlCache[id] === html) return false;
  const el = $(id);
  if (!el) return false;
  el.innerHTML = html;
  htmlCache[id] = html;
  return true;
}
function setEl(id, html, cls) {
  const el = $(id);
  if (!el) return;
  if (html !== null && el.innerHTML !== html) el.innerHTML = html;
  if (cls !== null && el.className !== cls) el.className = cls;
}
function setTitle(id, t) { const el = $(id); if (el && el.title !== t) el.title = t; }
function show(id, on) { const el = $(id); if (el) el.hidden = !on; }
const ja = s => esc(s);        /* attribute-safe name for data-* */

export function setMsg(text, good) {
  const el = $("msg");
  el.textContent = text;
  el.className = "status-message" + (good ? " ok" : "");
  el.classList.remove("flash");
  void el.offsetWidth;
  if (text) el.classList.add("flash");
}

export function showBanner(text) {
  const b = $("banner");
  b.textContent = text;
  b.hidden = !text;
}

/* ---- masks: past the cap, your own figure is unreadable ----------------- */
let maskEls = [];
function maskSeed(id, len) {
  let h = 5381, out = "";
  for (let i = 0; i < id.length; i++) h = ((h * 33) + id.charCodeAt(i)) % 100003;
  for (let i = 0; i < len; i++) { h = (h * 131 + 7) % 100003; out += C.MASK_POOL.charAt(h % C.MASK_POOL.length); }
  return out;
}
function maskSpan(id, real) {
  const len = Math.max(2, String(real).length);
  maskEls.push({ id, len });
  return '<span class="oz-mask' + (C.MASK_STYLE === "symbols" ? " symbols" : "") + '" id="' + id + '">' +
         maskSeed(id, len) + '</span>';
}
const maskChar = () => C.MASK_POOL.charAt(Math.floor(Math.random() * C.MASK_POOL.length));
export function tickMasks() {
  for (const m of maskEls) {
    const el = $(m.id);
    if (!el) continue;
    let chars = el.textContent.split("");
    if (chars.length !== m.len) chars = Array.from({ length: m.len }, maskChar);
    for (let j = 0; j < chars.length; j++) if (Math.random() < C.MASK_CHURN) chars[j] = maskChar();
    el.textContent = chars.join("");
  }
}

/* ---- streak pips -------------------------------------------------------- */
function streakPips(s, brief) {
  const bits = [];
  if (s.win > 0) bits.push(brief ? '<span class="pip pip-win">' + s.win + 'W</span>'
                                  : '<span class="tone-win">' + s.win + ' win streak</span>');
  if (s.goal > 0) bits.push(brief ? '<span class="pip pip-goal">' + s.goal + 'G</span>'
                                   : '<span class="tone-goal">' + s.goal + ' goal streak</span>');
  if (!bits.length) return brief ? "" : '<span class="none">no streak yet</span>';
  return bits.join(brief ? "" : "<br>");
}


/* "Oct 15" from a day key. */
function prettyDate(key) {
  const d = parseKey(key);
  return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : String(key || "");
}

/* ---- glasses ------------------------------------------------------------ */
let ordered = [], renderedSig = "";

/* Measured on the section, not the grid: the grid's own width is set from the layout. */
/* The screen's width less the page padding (clientWidth leaves out the scrollbar),
   not the page column: the glasses may reach past it on a big screen. */
function wrapWidth() {
  return Math.max(240, Math.min(C.WRAP_MAX, document.documentElement.clientWidth - C.SHELL_PAD * 2));
}

export function relayout() {
  if (G.applyLayout(G.pickLayout(activeParticipants().length, wrapWidth()))) { renderedSig = ""; return true; }
  return false;
}

function buildGlasses() {
  const T = G.dims;
  const gridW = T.cols * (T.card + C.CARD_GAP * 2), grid = $("glasses");
  grid.style.width = gridW + "px";                                     /* wrap at exactly cols */
  grid.style.marginLeft = "calc(50% - " + gridW / 2 + "px)";          /* centred on the page, even when wider than its column */
  const rTop = Math.round(T.gw * 0.106), rBot = Math.round(T.gw * 0.212);
  const radius = rTop + "px " + rTop + "px " + rBot + "px " + rBot + "px";
  const compact = T.card < C.COMPACT_UNDER;
  const h = [];
  ordered.forEach((p, i) => {
    const n = ja(p.name);
    h.push('<div class="participant-card' + (compact ? " compact" : "") + '" style="width:' + T.card + 'px" data-name="' + n + '">');
    h.push('<button type="button" class="trash-button" title="Remove ' + n + '" data-act="remove">&times;</button>');
    h.push('<canvas class="decorc" id="de_' + i + '" hidden aria-hidden="true"></canvas>');      /* the cup decoration (glass.js) */
    h.push('<div class="crown-wrap" id="cr_' + i + '">' + glassHatSvg(false) + '</div>');
    h.push('<div class="gwrap" style="width:' + T.gw + 'px;height:' + T.gh + 'px" tabindex="0" role="button"' +
           ' aria-label="' + n + ': Enter to log water" title="Right-click to log water">');
    h.push('<div class="halo" id="ha_' + i + '" style="border-radius:' + radius + '"></div>');
    h.push('<div class="glass" id="gl_' + i + '" style="width:' + T.gw + 'px;height:' + T.gh + 'px;border-radius:' + radius + '">');
    h.push('<canvas id="cv_' + i + '"></canvas>');
    h.push('<div class="overflow-glow" id="go_' + i + '" hidden></div>');
    const sk = Math.round(T.gw * 0.56);
    h.push('<img class="skull" id="sku_' + i + '" src="img/skull.png" alt="past the cap" hidden ' +
           'style="width:' + sk + 'px;height:' + sk + 'px;margin-left:-' + (sk / 2) + 'px;margin-top:-' + (sk / 2) + 'px">');
    h.push('</div><canvas class="pilec" id="pc_' + i + '" aria-hidden="true" style="border-radius:' + radius + '"></canvas>');   /* the bank pile, under the edge */
    h.push('<div class="glass-edge" style="width:' + T.gw + 'px;height:' + T.gh + 'px;border-radius:' + radius + '"><div class="shine"></div></div>');
    h.push('<canvas class="duckc" id="dc_' + i + '" style="top:-' + G.dims.head + 'px"></canvas>');
    h.push('<div class="pile-hit" id="pt0_' + i + '" hidden></div><div class="pile-hit" id="pt1_' + i + '" hidden></div>');   /* hover boxes: tokens, shells */
    h.push('<button type="button" class="msg-pin" id="mp_' + i + '" data-act="msg" hidden></button>');
    h.push('<div class="msg-bubble" id="mb_' + i + '" data-act="msg" hidden></div>');
    h.push('</div>');
    h.push('<h2 class="pick" title="Click to change colour" data-act="swatches">' + esc(p.name) +
           (p.name === S.mine ? '<span class="you" title="This browser&rsquo;s glass">you</span>' : '') + '</h2>');
    h.push('<p class="sub" id="sb_' + i + '">&nbsp;</p>');
    h.push('<p class="streak pick" id="sk_' + i + '" title="Click for a day-by-day breakdown" data-act="audit">&nbsp;</p>');
    h.push('<div class="swatches" id="sw_' + i + '" hidden>');
    for (const col of C.PARTICIPANT_COLORS) {
      h.push('<span class="swatch' + (String(p.color).toLowerCase() === col ? " on" : "") +
             '" style="background:' + col + '" title="' + col + '" data-act="color" data-color="' + col + '"></span>');
    }
    if (p.name === S.mine) h.push('<button type="button" class="pile-tog" id="pt_' + i + '" data-act="pile"></button>');
    h.push('</div></div>');
  });
  $("glasses").innerHTML = h.join("");
  G.unbindAll();
  ordered.forEach((p, i) => {
    G.bindCanvases(p.name, $("cv_" + i), $("dc_" + i), T.gw, T.gh, $("de_" + i));
    G.bindPin(p.name, $("mp_" + i), $("mb_" + i));
    G.bindPile(p.name, $("pc_" + i), $("pt0_" + i), $("pt1_" + i));
    G.animState(p.name).hatIs = "";
  });
  G.startAnim();
}

function renderGlasses() {
  ordered = orderedBy(C.CARD_ORDER);
  G.setOrder(ordered.map(p => p.name));
  relayout();
  if (!S.participants.length) {
    $("glasses").innerHTML = '<p class="empty-state">Add a participant to begin.</p>';
    renderedSig = "";
    return;
  }
  const sig = G.dims.card + "x" + G.dims.cols + "\u0002" + S.mine + "\u0002" + hatKeyFor(false) + "\u0002" + ordered.map(p => p.name + "\u0003" + p.color).join("\u0001");
  if (sig !== renderedSig) { buildGlasses(); renderedSig = sig; }
  updateGlasses();
}

export function forceRebuild() { renderedSig = ""; }

function petVisual(p, st, danger, key, total) {
  let ds = st.duckState;
  const worn = shownKind(p);                     /* a Plinko win shows once its ball lands */
  if (st.shownKind !== worn) {
    if (st.shownKind !== undefined && worn >= 0) st.wantDrop = true;   /* not on first load */
    st.shownKind = worn;
    if (ds === 4) ds = 0;
  }
  if ((ds === 2 || ds === 3) && p.graveDay === key) return;      /* the body stays all day */
  const prev = ds;
  if (!C.EGG_ENABLED) ds = 0;
  else if (danger && p.graveDay === key && Number(p.deadKind) >= 0) {
    st.critterKind = Number(p.deadKind);
    st.critterHue = hueOf(p, Number(p.deadKind));
    ds = prev === 1 ? 2 : 3;                                     /* seen live: watch it go under */
    if (ds === 2) st.duckT = 0;
  } else if (worn >= 0 && has(p.pets, worn)) ds = 1;
  else if (worn >= 0 && isGrave(p, worn)) ds = 4;
  else ds = 0;
  if (ds === 1 || ds === 4) {
    st.critterKind = worn;
    st.critterHue = hueOf(p, worn);
  }
  /* an empty glass has no pet in it; the first water of the day drops it in */
  if (ds === 1 && !(total > 0)) { ds = 0; st.dry = true; }
  else if (ds === 1 && st.dry) { st.dry = false; st.wantDrop = true; }
  st.duckState = ds;
  st.look = lookOf(p);
  if (st.wantDrop) {                                 /* a newly worn pet falls into the glass */
    st.wantDrop = false;
    if (ds === 1 && !G.dropping(p.name)) G.dropIn(p.name, 0);
  }
}

/* The message pin over a pet ("!" until read here, then a dim bubble) and its bubble. */
const BUBBLE_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8l-3.2 2.4V12H3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="currentColor"/></svg>';
function msgView(p, i) {
  const m = msgOf(p), fresh = isNew(p), open = !!m && openMsgs.has(p.name);
  if (!m) openMsgs.delete(p.name);
  show("mp_" + i, !!m);
  show("mb_" + i, open);
  if (!m) return;
  const ping = fresh && mentionsMe(p);                     /* it names you: "@" (rev 1.63.0) */
  setEl("mp_" + i, ping ? "@" : fresh ? "!" : BUBBLE_SVG, "msg-pin" + (ping ? " new ping" : fresh ? " new" : " seen") + (open ? " open" : ""));
  setTitle("mp_" + i, open ? "Hide " + p.name + "'s message" : ping ? p.name + (pingsAll(p) ? " pinged everyone" : " mentioned you") : (fresh ? "New message from " : "Message from ") + p.name);
  if (open) setEl("mb_" + i, '<b>' + esc(p.name) + '</b> <span class="when">' + esc(whenText(m.at)) + '</span><p>' + msgHtml(m.text, esc) + '</p>', "msg-bubble");
}

function updateGlasses() {
  const key = todayKey(), hol = holidayOn(key), holidayHats = !!hol;
  const gfx = hol ? C.GOAL_FX[hol.theme || (isHydrationDay() ? "hydration" : "")] : null;   /* event-day goal glasses */
  let best = 0;
  for (const p of ordered) best = Math.max(best, dayScoreFor(totalOn(p, key), p, key));
  ordered.forEach((p, i) => {
    const st = G.animState(p.name), total = totalOn(p, key), goal = personalGoal(p, key);
    const over = metGoal(total, goal), danger = pastCap(total, p, key);
    petVisual(p, st, danger, key, total);
    st.target = Math.min(Math.max(total / goal * 100, 0), 100) / 100;
    const fx = over && !danger && gfx ? gfx : null;
    st.color = danger ? C.DANGER_COLOR : (over ? (fx ? fx.color : C.OVERFILL_COLOR) : p.color);
    st.goalFx = fx ? fx.fx : "";
    setEl("gl_" + i, null, danger ? "glass glass-danger" : (over ? "glass glass-overfill" + (fx ? " fx-" + fx.fx : "") : "glass"));
    setEl("ha_" + i, null, danger ? "halo red" : (over ? "halo gold" + (fx ? " fx-" + fx.fx : "") : "halo"));
    show("go_" + i, over || danger);
    show("sku_" + i, danger);
    /* The leader wears the crown (goal met) or the jester hat (still under goal). On a
       holiday with its own hats, every other pet wears that holiday's jester hat too; the
       icon over the glass still marks only the leader. */
    const lead = best > 0 && dayScoreFor(total, p, key) >= best - C.RATIO_EPSILON, leadJester = lead && !over;
    /* when no other hat is on: a personal hat from Settings, else one bought in the Hat shop */
    const own = hatOf(p);
    st.duckCrown = lead || holidayHats || !!own;
    st.duckJester = lead ? leadJester : holidayHats ? true : own || false;
    st.duckMedal = wearsMedal(p, key);
    const hat = leadJester ? "j" : "c";
    if (st.hatIs !== hat) { st.hatIs = hat; setEl("cr_" + i, glassHatSvg(leadJester), null); }
    setEl("cr_" + i, null, lead ? "crown-wrap on" : "crown-wrap");
    setTitle("cr_" + i, leadJester ? "Leading, but still short of your goal" : "Leading the day, goal met");
    const real = fmt(total) + " / " + fmt(goal) + " fl oz";
    if (danger) {
      setEl("sb_" + i, maskSpan("ozm_" + i, fmt(total)) + " / " + fmt(goal) + " fl oz", "sub");
      setTitle("sb_" + i, "Past your " + fmt(capFor(p, key)) + " oz cap - " + real);
    } else {
      setEl("sb_" + i, real, "sub");
      setTitle("sb_" + i, "");
    }
    const s = streaks(p);
    setEl("sk_" + i, streakPips(s, false), (s.win || s.goal) ? "streak pick" : "streak pick none");
    msgView(p, i);
    const pileOn = p.pile !== false, t = Math.max(0, shownBalance(p)), sh = Math.max(0, shownShells(p));
    st.bank = pileOn ? [t, sh] : null;
    const tips = [t + " token" + (t === 1 ? "" : "s"), sh + " shell" + (sh === 1 ? "" : "s")];
    tips.forEach((tip, j) => { const hit = $("pt" + j + "_" + i); if (hit && hit.dataset.tip !== tip) hit.dataset.tip = tip; });
    if (p.name === S.mine) setEl("pt_" + i, pileOn ? "Hide my bank pile" : "Show my bank pile", "pile-tog");
  });
}

export function toggleSwatches(card) {
  const el = card.querySelector(".swatches");
  if (el) el.hidden = !el.hidden;
}

/* ---- buttons, leaderboard, activity ------------------------------------- */
function renderLeaderboard() {
  const key = todayKey(), rows = standingsFor(key);
  let capBest = 0;
  for (const r of rows) capBest = Math.max(capBest, r.score);
  const h = rows.map((r, i) => {
    const w = Math.min(100, (r.total / r.goal) * 50);
    const lead = capBest > 0 && r.score >= capBest - C.RATIO_EPSILON;
    const pp = findParticipant(r.name), sk = pp ? streaks(pp) : { win: 0, goal: 0 };
    const hit = metGoal(r.total, r.goal);
    const val = (pp && pastCap(r.total, pp, key))
      ? '<span class="lb-val" title="Past their ' + fmt(r.cap) + ' oz cap - ' + fmt(r.total) + ' fl oz">' +
        maskSpan("ozl_" + i, fmt(r.total)) + ' <em>/ ' + fmt(r.goal) + '</em></span>'
      : '<span class="lb-val" title="' + fmt(r.total) + ' of a ' + fmt(r.goal) + ' oz goal">' +
        Math.round(r.total / r.goal * 100) + '%<em> ' + fmt(r.total) + ' / ' + fmt(r.goal) + '</em></span>';
    return '<li><span class="rank' + (lead ? " lead" : "") + '">' + (i + 1) + '</span>' +
      (lead ? hatSvg(20, 13, "lb-crown", !hit) : "") +
      '<span class="lb-name">' + esc(r.name) + '</span>' +
      (hit ? '<span class="pip pip-goal" title="Reached their daily goal today">goal</span>' : "") +
      streakPips(sk, true) + val +
      '<div class="lb-bar"><span style="width:' + w + '%;background:' + r.color + '"></span></div></li>';
  });
  setHtml("leaderboard", h.length ? h.join("") : '<p class="empty-state">No participants yet.</p>');
  const win = winnerOf(rows);
  setEl("leaderBadge", win === "-" ? "Nobody has poured yet" : win === "Tie" ? "It is currently a tie" : esc(win) + " is leading", null);
}

/* Pet events stay pinned at the top so everyone sees who got what; each carries the
   time of the pour that caused it. Every pour below has its own undo, which asks
   for a second click and says what it does to the pets first. */
let rollTimer = 0;
function renderActivity() {
  const key = todayKey(), pets = [], pours = [], won = dayWinners(shiftKey(key, -1));
  let holdFor = Infinity;                          /* a roll held by time alone: render again when it shows */
  const atOf = ts => (ts && new Date(ts).getTime()) || 0;
  for (const p of S.participants) {
    for (const e of p.entries) if (e.date === key) pours.push({ p, e, at: atOf(e.ts) });
    if (won.includes(p.name)) pets.push({ kind: "medal", p, n: winShare(won.length), ts: "" });
    const t = petEventTimes(p, key), held = rollHoldLeft(p);
    if (held && held !== Infinity) holdFor = Math.min(holdFor, held);
    const goal = goalRollOn(p, key);
    if (goal && !(held && !goal.rerolled)) {                     /* a reroll's card never hides the goal's own roll */
      pets.push({ kind: "roll", p, pet: goal.k, fresh: goal.fresh, ts: t.roll });
    }
    if (p.graveDay === key && Number(p.deadKind) >= 0) pets.push({ kind: "grave", p, pet: Number(p.deadKind), ts: t.grave });
    /* buys and rerolls one row each; Plinko folded to one row per person (a ball
       still falling stays out until it lands) */
    const hid = hiddenIds(p), drops = [], sdrops = [], races = [], tosses = [], hands = [], spins = [], trades = [], trains = [];
    for (const s of spendsOn(p, key)) {
      if (hid.has(s.id)) continue;
      if (held && s.kind === "reroll" && Number(s.pet) === Number(p.rollKind)) continue;   /* its card is still turning */
      if (s.kind === "plinko") drops.push(s);
      else if (s.kind === C.SPLINKO_KIND) sdrops.push(s);
      else if (s.kind === C.RACE_KIND) races.push(s);
      else if (s.kind === C.TOSS.kind) tosses.push(s);
      else if (s.kind === C.BJ.kind) hands.push(s);
      else if (s.kind === C.SLOT.kind) spins.push(s);
      else if (s.kind === C.MARKET.kind) trades.push(s);
      else if (s.kind === C.TRAIN.kind) trains.push(s);
      else if (s.kind === C.TRAIN.crewKind) continue;                /* a crew change says nothing to the others */
      else if (s.kind === C.GRIPE.kind) continue;                    /* complaints only show in the recap (Whiners) */
      else if (s.kind === C.ADMIN.kind) continue;                    /* admin changes show in the Admin view's log (rev 1.65.0) */
      else if (s.kind === C.BANK.kind && undoneIds(p).has(s.id)) continue;   /* a bank change the admin took back */
      else if (s.kind === C.TRADE.kind) {                            /* rev 1.64.0: gifts, offers and trades that went through */
        const st = (offerState(s.role === "offer" ? s.id : s.offer) || {}).state;           /* a trade that went through shows once, as the accept */
        if (s.role === "gift" || (s.role === "offer" && st !== "taken") || (s.role === "accept" && st === "taken")) pets.push({ kind: "spend", p, s, ts: s.at });
      }
      else if (s.kind === C.DUEL.kind) { if (s.role === "take") pets.push({ kind: "spend", p, s, ts: s.at }); }   /* only a race that was run */
      else pets.push({ kind: "spend", p, s, ts: s.at });
    }
    if (races.length) {                                              /* races: one row per person as well */
      races.sort((a, b) => atOf(a.at) - atOf(b.at));
      pets.push({ kind: "races", p, races, ts: races[races.length - 1].at, from: races[0].at });
    }
    if (trains.length) {                                             /* training (rev 1.57.0): one row per person */
      trains.sort((a, b) => atOf(a.at) - atOf(b.at));
      pets.push({ kind: "train", p, trains, ts: trains[trains.length - 1].at });
    }
    if (hands.length) {                                              /* blackjack: one row per person */
      hands.sort((a, b) => atOf(a.at) - atOf(b.at));
      pets.push({ kind: "bj", p, hands, ts: hands[hands.length - 1].at, from: hands[0].at });
    }
    if (spins.length) {                                              /* slots (rev 1.66.0): one row per person */
      spins.sort((a, b) => atOf(a.at) - atOf(b.at));
      pets.push({ kind: "slots", p, spins, ts: spins[spins.length - 1].at });
    }
    if (trades.length) {                                             /* the exchange: one row per person */
      trades.sort((a, b) => atOf(a.at) - atOf(b.at));
      pets.push({ kind: "stocks", p, trades, ts: trades[trades.length - 1].at });
    }
    if (tosses.length) {                                             /* shell tosses: one row per person */
      tosses.sort((a, b) => atOf(a.at) - atOf(b.at));
      pets.push({ kind: "tosses", p, tosses, ts: tosses[tosses.length - 1].at, from: tosses[0].at });
    }
    if (sdrops.length) {                                             /* shell drops: one row per person too */
      sdrops.sort((a, b) => atOf(a.at) - atOf(b.at));
      pets.push({ kind: "splinko", p, drops: sdrops, ts: sdrops[sdrops.length - 1].at, from: sdrops[0].at });
    }
    if (drops.length === 1) pets.push({ kind: "spend", p, s: drops[0], ts: drops[0].at });
    else if (drops.length) {
      drops.sort((a, b) => atOf(a.at) - atOf(b.at));
      pets.push({ kind: "plinko", p, drops, ts: drops[drops.length - 1].at, from: drops[0].at });
    }
  }
  const fightNow = monsterNow(key);                                 /* monster week: the last hit, on its day */
  if (fightNow && fightNow.beaten && fightNow.beaten.day === key) pets.push({ kind: "boss", f: fightNow, ts: fightNow.beaten.ts });
  clearTimeout(rollTimer);
  if (holdFor !== Infinity) rollTimer = setTimeout(render, holdFor + 50);
  pets.sort((a, b) => (a.kind === "medal") - (b.kind === "medal") || atOf(b.ts) - atOf(a.ts));   /* medals last */
  pours.sort((a, b) => b.at - a.at);
  if (ui.armed && !pours.some(x => x.e.eid === ui.armed)) ui.armed = "";

  const groups = { all: pets.length, pets: 0, casino: 0, training: 0, shop: 0 };
  for (const a of pets) { a.group = hapGroup(a); groups[a.group]++; }
  if (hapFilter !== "all" && !groups[hapFilter]) hapFilter = "all";        /* a chip with nothing left falls back */
  setHtml("hapChips", HAP_GROUPS.filter(g => g.key === "all" || groups[g.key]).map(g =>
    '<button type="button" class="hap-chip" data-hap="' + g.key + '" aria-pressed="' + (hapFilter === g.key) + '">' + g.name +
    ' <span class="n">' + groups[g.key] + '</span></button>').join(""));
  $("hapChips").hidden = pets.length === 0;
  const h = pets.filter(a => hapFilter === "all" || a.group === hapFilter).map(a => {
    const when = '<span class="t">' + (a.ts ? esc(prettyTime(a.ts)) : "today") + '</span>';
    if (a.kind === "medal") return '<li class="ev-pet"><span class="tag">medal</span><i class="medalico"></i><strong>' + esc(a.p.name) +
                                   '</strong> won yesterday: +' + a.n + ' shells and a medal for today</li>';
    if (a.kind === "spend") return '<li class="ev-shop">' + spendLine(a.p, a.s, when) + '</li>';
    if (a.kind === "plinko") return '<li class="ev-shop" title="' + a.drops.length + ' drops, ' + esc(prettyTime(a.from)) + ' to ' +
                                    esc(prettyTime(a.ts)) + '">' + plinkoLine(a.p, a.drops, key, when) + '</li>';
    if (a.kind === "splinko") return '<li class="ev-shop" title="' + a.drops.length + ' drop' + (a.drops.length === 1 ? '' : 's') + ', ' +
                                     esc(prettyTime(a.from)) + ' to ' + esc(prettyTime(a.ts)) + '">' + splinkoLine(a.p, a.drops, when) + '</li>';
    if (a.kind === "races") return '<li class="ev-shop">' + raceLine(a.p, a.races, when) + '</li>';
    if (a.kind === "bj") return '<li class="ev-shop">' + bjLine(a.p, a.hands, when) + '</li>';
    if (a.kind === "slots") return '<li class="ev-shop">' + slotLine(a.p, a.spins, when) + '</li>';
    if (a.kind === "train") return '<li class="ev-shop">' + trainLine(a.p, a.trains, when) + '</li>';
    if (a.kind === "tosses") return '<li class="ev-shop">' + tossLine(a.p, a.tosses, when) + '</li>';
    if (a.kind === "stocks") return '<li class="ev-shop">' + stockLine(a.p, a.trades, when) + '</li>';
    if (a.kind === "boss") return '<li class="ev-boss"><span class="tag">beaten</span>' + when + '<strong>' + esc(a.f.beaten.name) +
                                  '</strong> finished off ' + esc(MONSTERS[a.f.ev.key].name.replace(/^The /, "the ")) + '. +' + rulesOf(a.f.ev.start).shells +
                                  ' shells and ' + C.MONSTER.tokens + ' tokens for everyone who fought.</li>';
    if (a.kind === "roll") {
      return '<li class="ev-pet">' + '<span class="tag">' + (a.fresh ? "new pet" : "pet") + '</span>' + when +
             '<strong>' + esc(a.p.name) + '</strong> ' + rollVerb(a.fresh) + esc(petLabel(a.pet)) +
             ' <span class="rar">' + esc(rarityLabel(a.pet)) + '</span></li>';
    }
    return '<li class="ev-grave"><span class="tag">RIP</span>' + (key >= C.CAP_BONUS_SINCE ? '<span class="tag bonus">+' + C.CAP_BONUS + ' tokens</span>' : '') +
           when + '<strong>' + esc(a.p.name) + '</strong> drowned the ' +
           esc(petLabel(a.pet)) + '</li>';
  });
  setHtml("happenings", h.length ? h.join("") : '<p class="empty-state">' + (pets.length ? 'Nothing of that kind yet today.' : 'Quiet so far today.') + '</p>');
  const oz = pours.reduce((t, x) => t + (Number(x.e.oz) || 0), 0);
  setHtml("poursEyebrow", pours.length ? 'Today &middot; ' + pours.length + ' pour' + (pours.length === 1 ? '' : 's') + ' &middot; ' + fmt(oz) + ' fl oz' : 'Today');
  const hp = [];
  for (const { p, e } of pours.slice(0, C.ACTIVITY_LIMIT)) {
    const armed = ui.armed === e.eid, by = e.by === C.HIDRATE_TAG ? C.HIDRATE_LABEL : e.by;
    let note = "";
    if (armed) {
      const fx = undoEffect(p, e.eid);
      note = '<div class="undo-note">Remove ' + fmt(e.oz) + ' oz from ' + esc(p.name) + '?' + (fx ? ' ' + esc(fx[0].toUpperCase() + fx.slice(1)) + '.' : '') +
             ' Click again to confirm.</div>';
    }
    hp.push('<li class="pour' + (armed ? " armed" : "") + '" data-name="' + ja(p.name) + '" data-eid="' + esc(e.eid) + '">' +
           '<button type="button" class="undo-x" data-act="undo" title="Remove this pour">' + (armed ? "remove" : "undo") + '</button>' +
           (by ? '<span class="by" title="who logged it">' + esc(by) + '</span>' : '') +
           '<span class="t">' + esc(prettyTime(e.ts)) + '</span><strong>' + esc(p.name) + '</strong> added ' +
           fmt(e.oz) + ' fl oz' + note + '</li>');
  }
  setHtml("activity", hp.length ? hp.join("") : '<p class="empty-state">No pours yet today. Start drinking.</p>');
}

/* Happenings (rev 1.57.5): everything but pours, in its own panel, with a filter kept per browser. */
const HAP_GROUPS = [{ key: "all", name: "All" }, { key: "pets", name: "Pets" }, { key: "casino", name: "Casino" },
                    { key: "training", name: "Training" }, { key: "shop", name: "Shop" }];
const HAP_KEY = "awc-happenings";
let hapFilter = (() => { try { const v = localStorage.getItem(HAP_KEY); return HAP_GROUPS.some(g => g.key === v) ? v : "all"; } catch { return "all"; } })();
export function setHapFilter(key) {
  if (!HAP_GROUPS.some(g => g.key === key)) return;
  hapFilter = key;
  try { localStorage.setItem(HAP_KEY, key); } catch { }
  renderActivity();
}
const CASINO_KINDS = () => ["plinko", C.SPLINKO_KIND, C.RACE_KIND, C.TOSS.kind, C.BJ.kind, C.SLOT.kind, C.DUEL.kind, C.DUEL.betKind];
const TRAINING_KINDS = () => [C.TRAIN.kind, C.TRAIN.treatKind, C.TRICK_KIND];
function hapGroup(a) {
  if (a.kind === "medal" || a.kind === "roll" || a.kind === "grave" || a.kind === "boss") return "pets";
  if (a.kind === "plinko" || a.kind === "splinko" || a.kind === "races" || a.kind === "bj" || a.kind === "slots" || a.kind === "tosses") return "casino";
  if (a.kind === "train") return "training";
  if (a.kind === "spend") {
    if (CASINO_KINDS().includes(a.s.kind)) return "casino";
    if (TRAINING_KINDS().includes(a.s.kind)) return "training";
  }
  return "shop";                                                    /* buys, rerolls, shards, looks, the exchange */
}

export function renderActivityNow() { renderActivity(); }

/* ---- team bar ----------------------------------------------------------- */
function renderTeamBar() {
  const yt = yearTargets(), total = teamYearTotal();
  const pct = yt.target > 0 ? total / yt.target * 100 : 0, diff = total - yt.expected;
  $("tbFill").style.width = Math.max(0, Math.min(100, pct)) + "%";
  $("tbPace").style.left = Math.max(0, Math.min(100, yt.target > 0 ? yt.expected / yt.target * 100 : yearElapsed() * 100)) + "%";
  const t = yt.target > 0
    ? fmtOz(total) + " of " + fmtOz(yt.target) + " fl oz (" + (Math.round(pct * 10) / 10) + "%), " + fmtGal(total) + " gal, " +
      (Math.abs(diff) < 1 ? "on pace" : diff > 0 ? fmtOz(diff) + " oz ahead of pace" : fmtOz(-diff) + " oz behind pace") +
      "   [" + challengeStart() + " to " + challengeEnd() + "]"
    : "no participants yet";
  setTitle("teamBar", t);
  $("teamBar").setAttribute("aria-label", "Team year progress: " + t);
}

/* ---- warnings ----------------------------------------------------------- */
/* An old HTA still open somewhere rewrites files and erases their web-only history.
   One line naming whose copy wrote, while a file is still HTA-written, until this
   browser says "Got it"; a newer write brings it back. Past sightings stay in the log
   (_alerts/hta.json), listed in Diagnostics. */
const HTA_OK = "awc-hta-ok";
const htaWrites = () => S.htaWriters;
const newestWrite = list => list.reduce((a, e) => String(e.at || e.seen || "") > a ? String(e.at || e.seen || "") : a, "");
function htaWarning() {
  const list = htaWrites();
  let dismissed = "";
  try { dismissed = localStorage.getItem(HTA_OK) || ""; } catch { }
  if (!list.length || newestWrite(list) <= dismissed) return "";
  const users = [...new Set(list.map(e => e.user))];
  return '<b>Old HTA writing to this folder:</b> ' + esc(users.join(", ")) + '. Please close all HTA windows. ' +
         '<button type="button" class="btn small" data-act="hta-ok">Got it</button>';
}
export function htaDismiss() {
  try { localStorage.setItem(HTA_OK, newestWrite(htaWrites())); } catch { }
  renderStaleWarning();
}

/* National Hydration Day: the water background and the banner with the rules and
   the team goal (hydration.js, hydfx.js). */
let evHtml = "", evTimer = 0;
/* The theme this page wears (rev 1.39.0): one being tried in the Style shop, else, while a
   dragon stays with this browser's glass, its surprise Dragon's hoard theme (rev 1.56.0: put on
   by itself, never in the shop), else the one this glass wears. A holiday still wins
   (renderEventBanner). */
function wornTheme() {
  const t = COSMETICS[ui.styleTry];
  if (t && t.slot === "theme" && ui.tab === "shop") return t.key;
  const p = S.mine && findParticipant(S.mine);
  if (p && holdsDragon(p)) return "hoard";
  return p ? lookOf(p).theme || "" : "";
}

function renderEventBanner() {
  const boss = devBoss(), fightNow = isHydrationDay() ? null : monsterNow();
  if (boss || fightNow) { renderBossBanner(boss, fightNow); return; }       /* monster week wins over holidays and themes */
  const on = isHydrationDay(), el = $("eventBanner"), hol = holidayOn();
  el.classList.remove("boss"); evEnd = null;
  setHydrationDay(on);
  /* a holiday's theme, else a bought theme this glass wears (or one being tried in the
     Style shop), else (unless this browser turned seasons off) the season's */
  const worn = wornTheme(), name = on ? "" : hol && hol.theme ? hol.theme : worn || (seasonsOn() ? seasonOf(todayKey()) : "");
  setHolidayTheme(name);
  setWaterDither(name === "dither");
  const la = name === "hairline" || name === "blueprint" ? name : "";
  if ((lineArt.on ? lineArt.style : "") !== la) { setLineArt(la); resetIcons(); }   /* pet icons redraw as lines, or back */
  if (!on) { el.hidden = true; evHtml = ""; clearInterval(evTimer); evTimer = 0; return; }
  ensureIcons();
  const H = C.HYD_DAY, t = teamSplash(), pct = t.goal ? Math.min(100, Math.round(t.total / t.goal * 100)) : 0;
  const html = '<div class="ev-head"><b><span class="ev-fav" aria-hidden="true">🎉💧</span> ' + esc(H.name) + ' <span class="ev-fav" aria-hidden="true">💧🥳</span></b>' +
    '<span class="ev-clock" id="evClock"></span><span>In celebration, every ' + H.ozPerShell + ' oz earns a <span class="shellico sm"></span>shell, every ' +
    H.ozPerToken + ' oz earns a <span class="coin sm"></span>token. Reach your goal today for an extra bonus!</span></div>' +
    '<div class="ev-team"><span>' + (t.met ? 'Team Goal reached: +' + H.teamShells + ' shells for everyone who poured today.'
      : 'Team Goal: ' + fmtOz(t.total) + ' of ' + fmtOz(t.goal) + ' oz together for +' + H.teamShells + ' shells each') + '</span>' +
    '<i class="ev-bar"><b style="width:' + pct + '%"></b></i></div>';
  if (evHtml !== html) { el.innerHTML = evHtml = html; tickEventClock(); }
  if (!evTimer) evTimer = setInterval(tickEventClock, 1000);
  el.hidden = false;
}
/* Monster week (monster.js rules, monsterfx.js looks): the monster's banner and health
   bar. Localhost ?boss=<key>&hp=<0..100> shows any monster at any health (preview only). */
let bossPrev = { key: "", pct: 100 };
function renderBossBanner(boss, f) {
  const key = boss ? boss.key : f.ev.key, M = MONSTERS[key], el = $("eventBanner");
  setHydrationDay(false);
  setHolidayTheme("m-" + key);
  if (lineArt.on) { setLineArt(""); resetIcons(); }
  const max = f && !boss ? f.max : Math.max(1, Math.round(teamSplash().goal * 5 * C.MONSTER.hpShare));
  const hp = boss ? boss.hp : f.hp / f.max, pct = Math.max(0, Math.min(100, hp * 100));
  setMonsterHp(hp, boss ? "dev" : f.beaten ? f.ev.start : "");             /* beaten: the kill plays once per browser */
  const prev = bossPrev.key === key ? bossPrev.pct : pct;                    /* the last hit, shown falling away */
  bossPrev = { key, pct };
  const sum = o => Object.values(o || {}).reduce((a, b) => a + b, 0);
  const top = Object.entries(f ? f.dealt : {}).sort((a, b) => b[1] - a[1])[0];
  const won = f && !boss ? f.beaten : null, mine = S.mine || "";
  evEnd = f ? parseKey(shiftKey(f.ev.end, 1)) : null;
  const lines = won
    ? [esc(won.name) + " landed the last hit on " + esc(weekday(won.day)) + ".",
       "+" + rulesOf(f.ev.start).shells + " shells and " + C.MONSTER.tokens + " tokens for everyone who fought."]
    : M.flavor.split(/(?<=[.!?])\s+/).map(esc);
  const html = '<div class="boss-head"><span class="boss-kick">' + (won ? "Beaten" : "Monster week &middot; " + esc(M.tag)) + '</span>' +
    '<b class="boss-name">' + esc(M.name) + '</b>' + (won ? '' : '<span class="ev-clock" id="evClock"></span>') + '</div>' +
    '<p class="boss-flavor">' + lines.join("<br>") + '</p>' +
    '<div class="boss-hp" role="img" aria-label="' + esc(M.name) + ' health ' + Math.round(pct) + '%">' +
    '<i class="boss-bar"><s style="width:' + Math.max(prev, pct).toFixed(1) + '%"></s><b style="width:' + pct.toFixed(1) +
      '%;--hp-k:' + (100 / Math.max(pct, 0.5)).toFixed(3) + ';--hp-h:' + Math.round(pct * 1.3) + '"></b></i>' +
    '<span class="boss-num">' + Math.ceil(max * hp).toLocaleString() + ' / ' + max.toLocaleString() + '</span></div>' +
    '<div class="boss-foot"><span>Today: <b>' + fmtOz(Math.round(sum(f && f.today))) + '</b> damage</span>' +
    (top && top[1] > 0 ? '<span>Hardest hitter: <b>' + esc(top[0]) + '</b></span>' : '') +
    (f && f.soaked.includes(mine) && !won ? '<span class="boss-soak">You drowned a pet. Half damage till ' + (parseKey(f.ev.end) || new Date()).toLocaleDateString(undefined, { weekday: "long" }) + '.</span>' : '') +
    (won ? '' : '<span class="boss-twist">' + esc(M.twist) + ' A drowned pet feeds it.</span>') + '</div>';
  el.classList.add("boss");
  if (evHtml !== html) {
    el.innerHTML = evHtml = html;
    tickEventClock();
    if (prev > pct) setTimeout(() => { const c = el.querySelector(".boss-bar s"); if (c) c.style.width = pct.toFixed(1) + "%"; }, 700);
  }
  if (!evTimer && evEnd) evTimer = setInterval(tickEventClock, 1000);
  el.hidden = false;
}

/* Time left in the day, to local midnight. */
let evEnd = null;                                                          /* a monster week's end, else today's */
function tickEventClock() {
  const el = $("evClock");
  if (!el) return;
  const now = new Date(), end = evEnd || new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const s = Math.max(0, Math.floor((end - now) / 1000)), p = n => String(n).padStart(2, "0");
  const d = Math.floor(s / 86400);
  el.textContent = "⏳ " + (d ? d + "d " : "") + Math.floor(s / 3600) % (d ? 24 : 1e9) + "h " + p(Math.floor(s / 60) % 60) + "m " + p(s % 60) + "s left";
}

function renderStaleWarning() {
  const el = $("staleBanner"), dup = duplicateNames();
  let html = "";
  if (dup.length) {
    html = "<b>Duplicate names:</b> " + esc(dup.join(", ")) + ". Streaks will be wrong until one of each is renamed or removed.";
  } else if (S.newerRevSeen) {
    html = "The folder was written by a newer version. Reload before logging.";
  } else {
    html = htaWarning();
  }
  if (html) { if (el.innerHTML !== html) el.innerHTML = html; el.hidden = false; }
  else el.hidden = true;
}

/* ---- pets tab ----------------------------------------------------------- */
/* Icons are drawn once into a generated stylesheet; cells only carry a class,
   so the Pets tab stays a few KB of markup however big the roster gets. */
let iconsReady = false;
const ICON_CELL = 120;                             /* px per icon: a 60 x 60 drawing at 2x */
let iconCanvas = null;
function iconUrl(draw) {
  try {
    const c = iconCanvas || (iconCanvas = document.createElement("canvas"));
    c.width = ICON_CELL; c.height = ICON_CELL;      /* setting the size also clears it */
    const ctx = c.getContext("2d");
    ctx.scale(2, 2);
    draw(ctx);
    return c.toDataURL("image/png");
  } catch { return ""; }
}
/* Pet art changed: the icon sheet is built again on next use. */
export function resetIcons() {
  iconsReady = false; iconJob = null;
  const el = $("petIcons");
  if (el) el.remove();
  for (const k of Object.keys(htmlCache)) delete htmlCache[k];
}

/* Every pet icon goes on one sprite sheet (a square grid of ICON_CELL cells): the page
   encodes one PNG, not one per pet (rev 1.44.0: about 80 encodes and 350 KB of CSS before).
   Each .pi-<key> only picks its cell; .pi elements are square, so percentages place it. */
export function ensureIcons() {
  if (iconsReady) return;
  const job = iconJob || (iconJob = iconStart());
  iconStep(job, null);
  iconFinish(job, job.sheet ? job.sheet.toDataURL("image/png") : "");
}
/* The sheet is drawn a few cells at a time in idle time and encoded off the main thread (rev 1.63.0: the
   first tab with icons spent ~66 ms on it at once, the worst click on the page). ensureIcons() finishes it. */
let iconJob = null;
function drawFilled(ctx, k) {
  const def = petDefs[k] || petDefs[0], b = bodyBox({ swim: def.portrait || def.swim }), w = b.x1 - b.x0, h = b.bottom - b.top;
  const s = Math.min(1, 2.8 / w, 2.6 / h), r = Math.min(56 / (w * s), 50 / (h * s));      /* s: what drawPortrait shrinks it by */
  drawPortrait(ctx, 30, 30 + 0.6 * r, r, k, hashHue(C.PET_BASE_NAMES[k] + k));
}
function iconStart() {
  const cells = [
    ...[1, 2, 3].flatMap(penKinds).map(k => ["pi-" + k, ctx => drawPortrait(ctx, 30, 42, 20, k, hashHue(C.PET_BASE_NAMES[k] + k))]),
    ["pi-grave", ctx => drawHeadstone(ctx, 30, 50, 26, 210)],
    ["pi-rw1", ctx => drawCritter(ctx, 30, 50, 17, 0, false, false, C.HOMUNCULUS_KIND, 210)],
    ["pi-rw2", ctx => drawPortrait(ctx, 30, 42, 20, C.AUTOMATON_KIND, C.PEN_REWARDS[2].hue)],
    /* the kinds outside the pens, by number: racers are listed by kind (rev 1.49.1) */
    ["pi-" + C.HOMUNCULUS_KIND, ctx => drawCritter(ctx, 30, 50, 17, 0, false, false, C.HOMUNCULUS_KIND, 210)],
    ["pi-" + C.MYSTERY_KIND, ctx => drawPortrait(ctx, 30, 42, 20, C.MYSTERY_KIND, hashHue(C.PET_BASE_NAMES[C.MYSTERY_KIND] + C.MYSTERY_KIND))],
    ["pi-" + C.AUTOMATON_KIND, ctx => drawPortrait(ctx, 30, 42, 20, C.AUTOMATON_KIND, C.PEN_REWARDS[2].hue)],
    /* the slot reels: the same pets, each grown to fill its cell (rev 1.66.0) */
    ...C.SLOT.reel.filter(r => r.pet !== null).map(r => ["pi-s" + r.pet, ctx => drawFilled(ctx, r.pet)])];
  const job = { cells, i: 0, css: [], sheet: null, ctx: null, cols: Math.ceil(Math.sqrt(cells.length)) };
  job.rows = Math.ceil(cells.length / job.cols);
  try {
    job.sheet = document.createElement("canvas");
    job.sheet.width = job.cols * ICON_CELL; job.sheet.height = job.rows * ICON_CELL;
    job.ctx = job.sheet.getContext("2d");
  } catch { job.sheet = null; }
  return job;
}
function iconStep(job, deadline) {
  const pct = (i, n) => (n > 1 ? i / (n - 1) * 100 : 0).toFixed(3) + "%", { cols, rows, ctx } = job;
  while (job.i < job.cells.length && (!deadline || deadline.timeRemaining() > 3)) {
    const [cls, draw] = job.cells[job.i], cx = job.i % cols, cy = Math.floor(job.i / cols);
    job.i++;
    if (ctx) {
      ctx.save();
      ctx.beginPath(); ctx.rect(cx * ICON_CELL, cy * ICON_CELL, ICON_CELL, ICON_CELL); ctx.clip();   /* nothing spills into the next cell */
      ctx.translate(cx * ICON_CELL, cy * ICON_CELL); ctx.scale(2, 2);
      try { draw(ctx); } catch { }
      ctx.restore();
    }
    job.css.push("." + cls + "{background-position:" + pct(cx, cols) + " " + pct(cy, rows) + "}");
  }
  return job.i >= job.cells.length;
}
function iconFinish(job, url) {
  if (iconsReady || job !== iconJob) return;
  iconsReady = true; iconJob = null;
  const css = job.css.slice();
  if (url) css.unshift(".pi{background-image:url(" + url + ");background-size:" + job.cols * 100 + "% " + job.rows * 100 + "%}");
  /* the coin, shell and medal keep their own small images (the medal's box is not square) */
  css.push(".coin{background:center/contain no-repeat url(" + iconUrl(ctx => drawCoin(ctx, 30, 30, 58)) + ");box-shadow:none}");
  css.push(".shellico{background:center/contain no-repeat url(" + iconUrl(ctx => drawShell(ctx, 30, 30, 58)) + ")}");
  css.push(".medalico{background:center/contain no-repeat url(" + iconUrl(ctx => drawMedal(ctx, 30, 42, 70)) + ")}");
  const old = $("petIcons");
  if (old) old.remove();
  const el = document.createElement("style");
  el.id = "petIcons";
  el.textContent = css.join("\n");
  document.head.appendChild(el);
}

/* ---- idle warm-up (rev 1.63.0) ---------------------------------------------------------
   After a render, idle time builds what a first click would otherwise wait for: the icon sheet, then
   the History tab for the current data (it was 30 ms + 27 ms of season stats on its first open). */
const idle = (fn, ms) => window.requestIdleCallback ? requestIdleCallback(fn, { timeout: ms }) : setTimeout(() => fn(null), 200);
let warming = false;
function warmUp() {
  if (warming || !S.participants.length) return;
  if (iconsReady && historyKey === S.dataVer + "|" + todayKey()) return;
  warming = true;
  idle(function step(dl) {
    if (!iconsReady) {
      const job = iconJob || (iconJob = iconStart());
      if (!iconStep(job, dl && dl.timeRemaining ? dl : null)) { idle(step, 3000); return; }
      if (job.sheet && job.sheet.toBlob) {
        job.sheet.toBlob(b => { iconFinish(job, b ? URL.createObjectURL(b) : job.sheet.toDataURL("image/png")); }, "image/png");
      } else iconFinish(job, job.sheet ? job.sheet.toDataURL("image/png") : "");
      idle(step, 3000); return;
    }
    if (ui.tab !== "history" && historyKey !== S.dataVer + "|" + todayKey()) {
      if (dl && dl.timeRemaining && dl.timeRemaining() < 15 && !dl.didTimeout) { idle(step, 4000); return; }
      try { renderHistory(); } catch (e) { console.warn("history warm-up", e); }
    }
    warming = false;
  }, 3000);
}

/* Pets tab cards fold to their header line, per person, in this browser only
   (localStorage awc-pets-folded {name: true}); nothing is saved to the challenge. */
const PET_FOLD_KEY = "awc-pets-folded";
let petFolds = {};
try { petFolds = JSON.parse(localStorage.getItem(PET_FOLD_KEY)) || {}; } catch { petFolds = {}; }
export function togglePetFold(name) {
  if (petFolds[name]) delete petFolds[name]; else petFolds[name] = true;
  try { localStorage.setItem(PET_FOLD_KEY, JSON.stringify(petFolds)); } catch { }
}

function renderPets() {
  if (!S.participants.length) { setHtml("pets", '<p class="empty-state">Nobody on the roster yet.</p>'); return; }
  ensureIcons();
  const h = [];
  h.push('<div class="pet-legend">');
  const odds = rollOdds();
  C.PET_BINS.forEach((b, i) => h.push('<span><i class="pl r' + i + '"></i>' + esc(b.name) + ' &middot; ' + odds.bins[i].toFixed(1) + '%</span>'));
  h.push('<span><i class="pl grave"></i>Buried &middot; bring it back with shards or win it on Plinko</span>');
  h.push('<span class="pl-note">Reach your goal to roll. Click a pet to wear it; click again to take it off.</span></div>');
  h.push('<div class="pet-cards">');
  for (const p of S.participants) {
    const mine = shownKind(p), n = ja(p.name), held = hiddenPets(p);
    /* each pen gets a tab once a second one is open; until then a card shows one pen */
    /* a closed third pen keeps its tab, greyed, with its pets out of reach */
    const pens = pen3Earned(p) && !pen3Open(p) ? [...pensOf(p), 3] : pensOf(p), open = pens.length > 1;
    const pen = pens.includes(ui.petPen[p.name]) ? ui.petPen[p.name] : pensOf(p).at(-1), order = petGridOrder(pen), shut = pen === 3 && !pen3Open(p);
    const inPen = k => penOf(k) === pen, heldHere = [...held.keys()].filter(inPen);
    const alive = penAlive(p, pen) - heldHere.length, buried = penBuried(p, pen) + heldHere.filter(k => held.get(k)).length;
    const folded = !!petFolds[p.name];
    h.push('<div class="pet-card' + (folded ? ' folded' : '') + '" data-name="' + n + '">');
    h.push('<button type="button" class="pet-head" data-act="petfold" aria-expanded="' + !folded + '" title="' + (folded ? 'Show' : 'Hide') + ' ' + n + '&rsquo;s pets">' +
           '<i class="fold-chev" aria-hidden="true"></i><i class="dot" style="background:' + p.color + '"></i>' + esc(p.name) +
           '<span class="pet-count"><span class="pen-no">Pen ' + pen + '</span>' + alive + ' / ' + C.PET_COUNT +
           (buried ? '<b class="graven"> &middot; ' + buried + ' buried</b>' : '') + '</span></button>');
    if (folded) { h.push('</div>'); continue; }
    if (has(p.pets, C.MYSTERY_KIND) && !held.has(C.MYSTERY_KIND) && !(Number(p.rollKind) === C.MYSTERY_KIND && rollHoldLeft(p))) h.push(dragonRow(p, mine));
    if (open) {
      h.push('<div class="pen-tabs" role="tablist">' + pens.map(x =>
        '<button type="button" role="tab" class="pen-tab' + (x === pen ? ' on' : '') + (x === 3 && !pen3Open(p) ? ' closed' : '') +
        '" aria-selected="' + (x === pen) + '" data-act="pen" data-pen="' + x + '"' + (x === 3 && !pen3Open(p) ? ' title="Closed"' : '') + '>' +
        C.PEN_LABELS[x] + ' <b>' + penAlive(p, x) + '</b></button>').join("") + '</div>');
    }
    h.push('<div class="pet-grid' + (shut ? ' closed' : '') + '">');
    for (const k of order) {
      const rar = petRarityOf(k), buried = isGrave(p, k) || held.get(k) === true, owned = !buried && has(p.pets, k) && !held.has(k);
      const cls = "pc r" + petBinIndex(k) + (buried ? " buried" : owned ? "" : " locked") +
                  (mine === k && (owned || buried) ? " equipped" : "");
      const title = buried ? esc(C.PET_NAMES[k]) + " &middot; " + esc(graveLine(k))
                  : owned ? esc(C.PET_NAMES[k]) + " &middot; " + esc(rar.name) : "Locked &middot; " + esc(rar.name);
      h.push('<div class="' + cls + '"' + ((owned || buried) && !shut ? ' data-act="equip" data-kind="' + k + '" role="button" tabindex="0"' : '') +
             ' title="' + title + '"><i class="pi pi-' + (buried ? "grave" : k) + '"></i>' +
             '<span class="pn">' + (buried || owned ? esc(C.PET_NAMES[k]) : "???") + '</span></div>');
    }
    h.push('</div>');
    if (pen > 1) {
      h.push('<p class="pen-note' + (shut ? ' closed' : '') + '">' + (shut ? esc(PEN3_CLOSED) + ' Its pets wait here.'
        : 'Opened ' + esc(prettyDate(pen === 3 ? p.pen3 : p.pen2)) + '.' + (pen === pensOf(p).at(-1) ? ' New pets come from here now.' : '')) + '</p>');
    }
    const rw = C.PEN_REWARDS[pen];                          /* the full-pen reward, under its pen */
    if (rw) {
      const got = has(p.pets, rw.kind);
      h.push('<div class="pet-reward' + (got ? ' won" data-act="equip" data-kind="' + rw.kind + '" role="button" tabindex="0"' : '"') +
             ' title="' + (got ? esc(C.PET_NAMES[rw.kind]) + ' &middot; ' + (pen === 1 ? 'every one of them at once' : 'built from the second pen&rsquo;s spare parts')
                               : 'Have all ' + C.PET_COUNT + ' alive to find out') + '">' +
             (got ? '<i class="pi pi-rw' + pen + '"></i>' : '<span class="q">?</span>') +
             '<span class="rl">' + (got ? esc(C.PET_NAMES[rw.kind]) : penFound(p, pen) + ' / ' + C.PET_COUNT + ' alive') + '</span></div>');
    }
    h.push('</div>');
  }
  h.push('</div>');
  setHtml("pets", h.join(""));
}

/* The dragon on its owner's pet card (rev 1.53.0): wear it from here, the day it came, and
   "Send it away" on its owner's page only. */
function dragonRow(p, mine) {
  const info = dragonInfo(p), worn = mine === C.MYSTERY_KIND;
  return '<div class="dragon-row">' +
    '<div class="pc dragon' + (worn ? ' equipped' : '') + '" data-act="equip" data-kind="' + C.MYSTERY_KIND + '" role="button" tabindex="0" title="' +
      esc(C.PET_NAMES[C.MYSTERY_KIND]) + ' &middot; click to ' + (worn ? 'take it off' : 'wear it') + '"><i class="pi pi-' + C.MYSTERY_KIND + '"></i></div>' +
    '<div class="dr-text">' + (info ? '<b>Arrived ' + esc(prettyDate(info.since)) + '</b><br>' : '') + 'No new goal pets</div>' +
    (p.name === S.mine ? '<button type="button" class="btn small muted" data-act="dismiss">Send it away</button>' : '') + '</div>';
}

/* ---- history tab -------------------------------------------------------- */
let historyKey = "";

/* Season standings sort by any column: click a header, click again to turn it round.
   The choice is kept in this browser. */
const SEASON_COLS = [
  { key: "name", label: "Who" }, { key: "wins", label: "Days won" }, { key: "goalDays", label: "Goal days" },
  { key: "capDays", label: "Cap days" }, { key: "bestWinStreak", label: "Longest win run" },
  { key: "bestGoalStreak", label: "Longest goal run" }, { key: "best", label: "Best day" },
  { key: "total", label: "Total" }, { key: "avg", label: "Avg per day" },
  { key: "raceWins", label: "Races won" }, { key: "duelWins", label: "1v1 wins" }, { key: "played", label: "Days played" }];
let seasonSort = { key: "wins", dir: -1 };
try { const s = JSON.parse(localStorage.getItem("awc-season-sort")); if (s && SEASON_COLS.some(c => c.key === s.key)) seasonSort = { key: s.key, dir: s.dir === 1 ? 1 : -1 }; } catch { }
/* "played" sorts by the share of active days played, then by days played */
const seasonVal = (st, key) => key === "avg" ? (st.logged ? st.total / st.logged : 0) : key === "played" ? (st.active ? st.logged / st.active : 0) + st.logged * 1e-6 : st[key];
function seasonOrder(stats) {
  const { key, dir } = seasonSort, P = stats.people;
  return stats.order.slice().sort((x, y) => {
    const A = P[x], B = P[y];
    const main = key === "name" ? (x.toLowerCase() < y.toLowerCase() ? -1 : x.toLowerCase() > y.toLowerCase() ? 1 : 0) * dir
                                : (seasonVal(A, key) - seasonVal(B, key)) * dir;
    return main || (B.wins - A.wins) || (B.goalDays - A.goalDays) || (x < y ? -1 : 1);
  });
}
function onHistoryClick(e) {
  const b = e.target.closest("[data-sort]");
  if (!b) return;
  const key = b.dataset.sort;
  seasonSort = seasonSort.key === key ? { key, dir: -seasonSort.dir } : { key, dir: key === "name" ? 1 : -1 };
  try { localStorage.setItem("awc-season-sort", JSON.stringify(seasonSort)); } catch { }
  historyKey = "";
  renderHistory();
}
function statTile(v, l) { return '<div class="tile"><div class="tv">' + v + '</div><div class="tl">' + l + '</div></div>'; }
function recordCard(title, st, field, unit) {
  if (!st) return '<div class="rec empty"><div class="rec-t">' + title + '</div><div class="rec-v">&mdash;</div></div>';
  return '<div class="rec"><div class="rec-t">' + title + '</div><div class="rec-v">' + fmtOz(st[field]) +
         '<span class="u">' + unit + '</span></div><div class="rec-w"><i class="dot" style="background:' + st.color +
         '"></i>' + esc(st.name) + '</div></div>';
}

function renderHistory() {
  const k = S.dataVer + "|" + todayKey();
  if (k === historyKey) return;
  historyKey = k;
  const stats = seasonStats(), days = recentDays(C.CHART_DAYS), h = [];
  if (!stats.days) { $("history").innerHTML = '<p class="empty-state">Nothing logged yet.</p>'; return; }
  const casino = {};                                                   /* every day's casino, per person (rev 1.50.3) */
  for (const name of stats.order) {
    const p = findParticipant(name), c = p ? casinoOn(p) : null;
    casino[name] = c;
    stats.people[name].raceWins = c ? c.raceWins : 0;
    stats.people[name].duelWins = c ? c.duelWins : 0;
  }

  h.push(monsterRecapHtml());                                          /* monster week only, on top (rev 1.62.0) */
  h.push((parseKey(todayKey()).getDay() === 1 && weekRecapHtml()) || recapHtml());   /* Mondays: the week */
  h.push('<div class="season-strip">');
  h.push(statTile(fmtOz(stats.totalOz) + '<span class="u">fl oz</span>', 'poured all together'));
  h.push(statTile(fmtGal(stats.totalOz) + '<span class="u">gal</span>', 'which is this many gallons'));
  h.push(statTile(String(stats.days), 'days on the board'));
  h.push(statTile(esc(stats.first) + ' <span class="u">to</span> ' + esc(stats.last), 'covering'));
  h.push('</div>');

  h.push('<div class="panel-title">Star chart<span class="sub-note"> &middot; last ' + days.length + ' logged days</span></div>');
  h.push('<div class="chart-legend"><span><i class="sw goal"></i>reached the goal</span>' +
         '<span><i class="sw crown">' + crownSvg(18, 12, "lc") + '</i>won the day</span>' +
         '<span><i class="sw crown">' + jesterSvg(18, 12, "lc") + '</i>led, but under goal</span>' +
         '<span><i class="sw cap"></i>hit the cap</span><span><i class="sw over"></i>went past it</span>' +
         '<span><i class="sw some"></i>logged something</span></div>');
  h.push('<div class="chart-scroll"><table class="star-chart"><tr><th class="who"></th>');
  for (const d of days) h.push('<th title="' + esc(d) + '">' + esc(d.substring(8)) + '</th>');
  h.push('<th class="tally">&#9733;</th><th class="tally">&#9819;</th></tr>');

  const ranked = stats.order.slice().sort((x, y) => {
    const A = stats.people[x], B = stats.people[y];
    return (B.wins - A.wins) || (B.goalDays - A.goalDays) || (x < y ? -1 : 1);
  });
  for (const name of ranked) {
    const st = stats.people[name], pp = findParticipant(name);
    h.push('<tr><th class="who"><i class="dot" style="background:' + st.color + '"></i>' + esc(st.name) + '</th>');
    for (const key of days) {
      const rec = dayRec(key), tot = rec ? (rec.by[name] || 0) : 0, won = dayLeaders(key).includes(name);
      let cls = "c", glyph = "";
      if (tot <= 0) cls += " none";
      else if (pastCap(tot, pp, key)) { cls += " over"; glyph = "&#9760;"; }
      else if (atCap(tot, pp, key)) cls += " cap";
      else if (metGoal(tot, personalGoal(pp, key))) cls += " goal";
      else cls += " some";
      if (won && tot > 0 && !pastCap(tot, pp, key)) glyph = hatSvg(18, 12, "lc", !metGoal(tot, personalGoal(pp, key)));
      h.push('<td class="' + cls + '" title="' + esc(name) + ' &middot; ' + esc(key) + ' &middot; ' + fmt(tot) + ' fl oz' +
             (won ? ' &middot; won the day' : '') + '">' + glyph + '</td>');
    }
    h.push('<td class="tally">' + st.goalDays + '</td><td class="tally">' + st.wins + '</td></tr>');
  }
  h.push('</table></div>');

  h.push('<div class="panel-title">Season standings</div><div class="chart-scroll"><table class="stats-table season-table">');
  h.push('<tr><th></th>' + SEASON_COLS.map(c => {
    const on = c.key === seasonSort.key;
    return '<th' + (c.key === "name" ? ' class="l"' : '') + (on ? ' aria-sort="' + (seasonSort.dir < 0 ? "descending" : "ascending") + '"' : '') + '>' +
           '<button type="button" class="th-sort' + (on ? ' on' : '') + '" data-sort="' + c.key + '">' + c.label +
           '<i aria-hidden="true">' + (on ? (seasonSort.dir < 0 ? "&#9660;" : "&#9650;") : "&#9662;") + '</i></button></th>';
  }).join("") + '</tr>');
  const order = seasonOrder(stats), ranks = seasonSort.key !== "name" && seasonSort.dir < 0;
  order.forEach((name, i) => {
    const st = stats.people[name];
    const medal = (ranks && seasonVal(st, seasonSort.key) > 0 && i < 3) ? '<span class="medal m' + (i + 1) + '">' + (i + 1) + '</span>' : '';
    h.push('<tr><td class="rankcell">' + medal + '</td><td class="l"><i class="dot" style="background:' + st.color + '"></i>' +
           esc(st.name) + '</td><td class="big">' + st.wins + '</td><td>' + st.goalDays + '</td><td>' + st.capDays +
           (st.overDays ? ' <span class="warn-mini" title="' + st.overDays + ' day(s) past the cap">&#9760;' + st.overDays + '</span>' : '') +
           '</td><td>' + st.bestWinStreak + '</td><td>' + st.bestGoalStreak + '</td><td title="' + esc(st.bestDay) + '">' +
           fmt(Math.round(st.best * 10) / 10) + '</td><td>' + fmtOz(st.total) + '</td><td>' +
           (st.logged ? fmt(Math.round(st.total / st.logged * 10) / 10) : "0") + '</td><td>' + st.raceWins + '</td><td>' + st.duelWins + '</td>' +
           '<td title="' + st.logged + ' days with a pour out of ' + st.active + ' active days: ' + st.weekdaysPlayed + ' of ' + st.weekdays +
           ' weekdays on the roster (away days left out), plus ' + (st.logged - st.weekdaysPlayed) + ' other day' + (st.logged - st.weekdaysPlayed === 1 ? '' : 's') + ' with a pour">' +
           st.logged + ' <span class="dim">/ ' + st.active + '</span></td></tr>');
  });
  h.push('</table></div>');

  h.push('<div class="panel-title">Records</div><div class="records">');
  h.push(recordCard("Most days won", topOf(stats, "wins"), "wins", "days"));
  h.push(recordCard("Most goal days", topOf(stats, "goalDays"), "goalDays", "days"));
  h.push(recordCard("Longest winning run", topOf(stats, "bestWinStreak"), "bestWinStreak", "days"));
  h.push(recordCard("Longest goal run", topOf(stats, "bestGoalStreak"), "bestGoalStreak", "days"));
  const best = topOf(stats, "best");
  if (best) h.push('<div class="rec"><div class="rec-t">Biggest single day</div><div class="rec-v">' + fmt(Math.round(best.best * 10) / 10) +
                   '<span class="u">fl oz</span></div><div class="rec-w">' + esc(best.name) + ' &middot; ' + esc(best.bestDay) + '</div></div>');
  h.push(recordCard("Most poured overall", topOf(stats, "total"), "total", "fl oz"));
  h.push(recordCard("Most days played", topOf(stats, "logged"), "logged", "days"));
  const racer = topOf(stats, "raceWins");
  if (racer && racer.raceWins > 0) h.push(recordCard("Most races won", racer, "raceWins", "races"));
  const duel = topOf(stats, "duelWins");
  if (duel && duel.duelWins > 0) h.push(recordCard("Most 1v1 wins", duel, "duelWins", "wins"));
  for (const [k, title, one, many] of [["bestShell", "Biggest shell win", "shell", "shells"], ["bestToken", "Biggest token win", "token", "tokens"]]) {
    const big = stats.order.map(n => ({ n, b: casino[n] && casino[n][k] })).filter(x => x.b).reduce((a, x) => !a || x.b.won > a.b.won ? x : a, null);
    if (big) h.push('<div class="rec"><div class="rec-t">' + title + '</div><div class="rec-v">' + big.b.won + '<span class="u">' + (big.b.won === 1 ? one : many) + '</span></div>' +
                    '<div class="rec-w"><i class="dot" style="background:' + stats.people[big.n].color + '"></i>' + esc(big.n) + ' &middot; ' + esc(big.b.day) + '</div></div>');
  }
  h.push('</div>');
  $("history").innerHTML = h.join("");
  $("history").onclick = onHistoryClick;
}

/* ---- status bar --------------------------------------------------------- */
/* The sync pill alone, for a poll that found nothing new. */
export function renderSync() {
  const pill = $("syncPill");
  if (pill) pill.hidden = !!ui.connected;
}
function renderStatus() {
  const pill = $("syncPill");
  pill.hidden = !!ui.connected;                          /* the "synced" clock was taken out (rev 1.62.0, user): only offline shows */
  setEl("sbFolder", sourceName() ? esc(sourceName()) : "not connected", null);
  setEl("petArtNote", cloud ? "Redraw the pets and hats. A save goes to the cloud, and everyone sees it on their next refresh."
    : petSource.from === "folder"
    ? "This folder uses its own art (" + esc(C.FOLDER_PETS_FILE) + "). Delete that file to go back to the site&rsquo;s art."
    : "Redraw the pets, the crown and the jester hat.", null);
  setEl("sbMe", S.me ? esc(S.me) + (S.mine ? ' &middot; ' + esc(S.mine) : '') : "set your name", null);
  const mine = S.mine && findParticipant(S.mine), q = $("quickPour");
  q.hidden = !mine || !ui.connected;
  $("msgBtn").hidden = q.hidden;
  if (mine) {
    setEl("quickPour", '+ ' + fmtOz(ui.amount) + ' oz for ' + esc(mine.name), null);
    q.style.setProperty("--pc", mine.color);
  }
}

/* ---- shop lines (activity and recap) ----------------------------------- */
/* "the Crab", "the Crab and the Seal", "the Crab, the Seal and the Hippo", then "... and N more". */
function petList(ks) {
  const l = ks.map(k => "the " + esc(petLabel(k)));
  if (l.length <= 2) return l.join(" and ");
  if (l.length === 3) return l[0] + ", " + l[1] + " and " + l[2];
  return l.slice(0, 3).join(", ") + " and " + (l.length - 3) + " more";
}

/* A person's Plinko drops for the day as one line: what they won, then the rest in counts. */
function plinkoLine(p, drops, key, when) {
  const d = shopDay({ spends: drops }, key), bits = [];
  if (d.fresh.length) bits.push('won ' + petList(d.fresh));
  if (d.revived.length) bits.push('won ' + petList(d.revived) + ' back from the grave');
  if (d.chestWon) bits.push('won the Community Chest <span class="rar chest">' + d.chestWon + ' tokens</span>');
  if (d.chestIn - (d.chestWon ? 1 : 0) > 0) bits.push((d.chestIn - (d.chestWon ? 1 : 0)) + ' into the chest');
  if (d.repeats) bits.push(d.repeats + ' repeat' + (d.repeats === 1 ? '' : 's') + ' (+' + d.repeats + ' shard' + (d.repeats === 1 ? '' : 's') + ')');
  if (d.empty) bits.push(d.empty + ' returned');
  return '<span class="tag">plinko</span>' + when + '<strong>' + esc(p.name) + '</strong> dropped ' + d.drops + ' tokens' +
         (bits.length ? ': ' + bits.join(' &middot; ') : '');
}
/* A person's shell drops as one line: what went in, what came back. */
function splinkoLine(p, drops, when) {
  const bet = drops.reduce((a, s) => a + (Number(s.bet) || 0), 0), won = drops.reduce((a, s) => a + (Number(s.won) || 0), 0);
  const best = drops.reduce((a, s) => Math.max(a, C.splinkoMult(Number(s.bin))), 0);
  return '<span class="tag">plinko</span>' + when + '<strong>' + esc(p.name) + '</strong> dropped ' + bet + ' shell' + (bet === 1 ? '' : 's') +
         (drops.length > 1 ? ' in ' + drops.length + ' drops' : '') + ' and got ' + won + ' back' +
         (best > 1 ? ' <span class="rar mult">best &times;' + best + '</span>' : '');
}
/* A person's shell tosses as one line: one says how it fell, more are summed. */
const SIDE = { shell: "Shell up", pearl: "Pearl up" };
function tossLine(p, tosses, when) {
  const head = '<span class="tag">toss</span>' + when + '<strong>' + esc(p.name) + '</strong> ';
  if (tosses.length === 1) {
    const s = tosses[0], won = Number(s.won) || 0;
    return head + 'called ' + esc(SIDE[s.call] || "?") + ' for ' + coins(Number(s.bet) || 0, "shell") +
           (won ? ' <span class="pill good">+' + coins(won, "shell") + '</span>' : ' <span class="dim">&middot; ' + esc(SIDE[s.side] || "?") + ', lost</span>');
  }
  const bet = tosses.reduce((a, s) => a + (Number(s.bet) || 0), 0), won = tosses.reduce((a, s) => a + (Number(s.won) || 0), 0);
  const right = tosses.filter(s => Number(s.won) > 0).length;
  return head + 'tossed ' + tosses.length + ' times, ' + right + ' right <span class="dim">&middot; ' + coins(bet, "shell") + ' in, ' + won + ' back</span>';
}
/* A person's blackjack as one line: one hand says how it ended, more are summed. A deal with
   no end (still on the table, or left unfinished) counts its stake as in. */
const BJ_RES = { bj: "blackjack", five: "five cards, won", win: "won", push: "push", lose: "lost", bust: "bust" };
/* The exchange (rev 1.56.0): "Ada listed the Otter, put 10 shells in Ben's Crab, cashed out of Cy's Seal for 14". */
function stockLine(p, trades, when) {
  const pet = s => esc(String(s.owner)) + "&rsquo;s " + esc(petLabel(Number(s.pet)));
  const bit = s => s.role === "list" ? "listed the " + esc(petLabel(Number(s.pet)))
    : s.role === "unlist" ? "took the " + esc(petLabel(Number(s.pet))) + " off the board"
    : s.role === "buy" ? "put " + plural(Number(s.amt) || 0, "shell") + " in " + pet(s)
    : "cashed out of " + pet(s) + " for " + plural(Number(s.got) || 0, "shell");
  const shown = trades.slice(-3).map(bit), more = trades.length - shown.length;
  return '<span class="tag">exchange</span>' + when + '<strong>' + esc(p.name) + '</strong> ' + shown.join(", ") +
         (more > 0 ? ' <span class="dim">and ' + more + ' more</span>' : '');
}
function bjLine(p, hands, when) {
  const head = '<span class="tag">blackjack</span>' + when + '<strong>' + esc(p.name) + '</strong> ';
  const deals = hands.filter(s => s.role === "deal"), ends = hands.filter(s => s.role === "end");
  const bet = hands.reduce((a, s) => a + (Number(s.bet) || 0), 0), won = ends.reduce((a, s) => a + (Number(s.won) || 0), 0);
  if (deals.length === 1 && ends.length === 1) {
    const e = ends[0], w = Number(e.won) || 0;
    return head + 'played a hand of blackjack: ' + esc(BJ_RES[e.res] || "?") + (w > bet ? ' <span class="pill good">+' + coins(w - bet, "shell") + '</span>'
      : w === bet ? ' <span class="dim">&middot; stake back</span>' : ' <span class="dim">&middot; lost ' + coins(bet, "shell") + '</span>');
  }
  const wins = ends.filter(s => s.res === "bj" || s.res === "win" || s.res === "five").length;
  return head + 'played ' + plural(deals.length || ends.length, "hand") + ' of blackjack, won ' + wins + ' <span class="dim">&middot; ' + coins(bet, "shell") + ' in, ' + won + ' back</span>';
}
/* A person's slots as one line (rev 1.66.0). */
function slotLine(p, spins, when) {
  const sum = k => spins.reduce((a, s) => a + (Number(s[k]) || 0), 0), best = spins.reduce((a, s) => Math.max(a, Number(s.won) || 0), 0);
  return '<span class="tag">slots</span>' + when + '<strong>' + esc(p.name) + '</strong> spun the reels ' + (spins.length === 1 ? 'once' : plural(spins.length, "time")) +
         ' <span class="dim">&middot; ' + coins(sum("bet"), "shell") + ' in, ' + sum("won") + ' back' + (best && spins.length > 1 ? ', best ' + best : '') + '</span>';
}
/* A person's training today as one line (rev 1.57.0): sessions, points gained, great ones. */
function trainLine(p, trains, when) {
  const effs = {}, effOf = s => { const k = Number(s.pet); if (!effs[k]) effs[k] = statsOf(p, k).eff; return effs[k][s.id] || s.gain; };   /* rev 1.62.0: what it really did */
  const gain = Math.round(trains.reduce((a, s) => a + (Array.isArray(s.gain) ? effOf(s).reduce((x, v) => x + (Number(v) > 0 ? Number(v) : 0), 0) : 0), 0) * 10) / 10;
  const pets = [...new Set(trains.map(s => Number(s.pet)))], great = trains.filter(s => s.hit).length;
  return '<span class="tag">training</span>' + when + '<strong>' + esc(p.name) + '</strong> trained ' +
         (pets.length === 1 ? 'the ' + esc(petLabel(pets[0])) : plural(pets.length, "pet")) + ' ' + (trains.length === 1 ? 'once' : plural(trains.length, "time")) +
         ' <span class="pill good">+' + gain + ' stat point' + (gain === 1 ? '' : 's') + '</span>' + (great ? ' <span class="dim">&middot; ' + plural(great, "great session") + '</span>' : '');
}
/* A person's races as one line: one race says how it went, more are summed. */
const PLACES = ["1st", "2nd", "3rd", "4th", "5th", "6th"];
const coins = (n, cur) => n + ' ' + (cur === "token" ? 'token' : 'shell') + (n === 1 ? '' : 's');
function raceLine(p, races, when) {
  const head = '<span class="tag">races</span>' + when + '<strong>' + esc(p.name) + '</strong>';
  if (races.length === 1) {
    const s = races[0], won = Number(s.won) || 0;
    return head + (s.house ? ' backed the ' + esc(petLabel(Number(s.on))) + ', which' : '&rsquo;s ' + esc(petLabel(Number(s.pet)))) +
           ' finished ' + (PLACES[Number(s.place) - 1] || '?') + (s.cls ? ' in the ' + esc((C.RACE_CLASSES.find(c => c.key === s.cls) || { name: "race" }).name) : '') +
           (won ? ' <span class="pill good">+' + coins(won, s.cur) + '</span>' : ' <span class="dim">&middot; lost ' + coins(Number(s.bet) || 0, s.cur) + '</span>') + forgotText(races);
  }
  const wins = races.filter(s => !s.house && Number(s.place) === 1).length, bits = [];
  for (const cur of ["shell", "token"]) {
    const mine = races.filter(s => s.cur === cur);
    if (mine.length) bits.push(coins(mine.reduce((a, s) => a + (Number(s.bet) || 0), 0), cur) + ' in, ' + mine.reduce((a, s) => a + (Number(s.won) || 0), 0) + ' back');
  }
  return head + ' ran ' + races.length + ' races' + (wins ? ', won ' + wins : '') + ' <span class="dim">&middot; ' + bits.join(' &middot; ') + '</span>' + forgotText(races);
}
/* A trade record as a line (rev 1.64.0). */
function tradeLine(p, s, when) {
  const head = '<span class="tag">trade</span>' + when + '<strong>' + esc(p.name) + '</strong> ';
  if (s.role === "gift") return head + 'sent <strong>' + esc(String(s.to || "?")) + '</strong> ' + esc(amountText(gives(s)));
  if (s.role === "offer") {
    const st = (offerState(s.id) || {}).state;
    return head + 'offered <strong>' + esc(String(s.to || "?")) + '</strong> ' + esc(amountText(gives(s))) + ' for ' + esc(amountText(asks(s))) +
           (st === "open" ? ' <span class="dim">&middot; waiting</span>' : ' <span class="dim">&middot; no deal</span>');
  }
  const o = findOffer(s.offer);
  return head + 'took <strong>' + esc(String(s.from || "?")) + '</strong>&rsquo;s trade' + (o ? ': ' + esc(amountText(gives(o.s))) + ' for ' + esc(amountText(asks(o.s))) : '');
}
/* Tricks forgotten in Legend runs (rev 1.60.0). */
function forgotText(races) {
  const f = races.filter(s => (s.forgot === 0 || s.forgot === 1) && s.trick);
  return f.length ? ' <span class="pill">the ' + f.map(s => esc(petLabel(Number(s.pet))) + ' forgot ' + esc((C.TRICKS.find(t => t.key === s.trick) || { name: "a trick" }).name)).join(', the ') + '</span>' : '';
}
const tierLabel = t => (C.PET_BINS[Number(t)] || { name: "?" }).name;
/* What a "shard" spend paid: "a Rare shard", "2 Rare shards". */
const shardWords = s => { const n = Number(s.cost) || 1; return n === 1 ? aAn(tierLabel(s.tier)) + " shard" : n + " " + tierLabel(s.tier) + " shards"; };
function spendLine(p, s, when) {
  const k = Number(s.pet), name = '<strong>' + esc(p.name) + '</strong> ';
  if (s.kind === "buy") return '<span class="tag">shop</span>' + when + name + 'bought the ' + esc(petLabel(k)) +
                               ' <span class="rar">' + s.cost + ' tokens</span>';
  if (s.kind === "plinko" && s.chest) return '<span class="tag">plinko</span>' + when + name +
    (s.chest.won ? 'won the Community Chest <span class="rar chest">' + s.chest.won + ' tokens</span>' : 'put a token in the Community Chest');
  if (s.kind === "plinko") return '<span class="tag">plinko</span>' + when + name + (k < 0 ? 'landed on an empty rarity' :
                                  'won ' + (s.fresh ? "the " : "another ") + esc(petLabel(k)) + (s.revived ? ' back from the grave' : '') +
                                  ' <span class="rar">' + esc(rarityLabel(k)) + '</span>' + (s.fresh ? '' : ' <span class="dim">+1 shard</span>'));
  if (s.kind === "shard") return '<span class="tag">shards</span>' + when + name + 'used ' + esc(shardWords(s)) + ' on the ' +
                                 esc(petLabel(k)) + (s.revived ? ' (back from the grave)' : '');
  if (s.kind === "fuse") return '<span class="tag">shards</span>' + when + name + 'combined ' + C.SHARD_FUSE + ' ' + esc(tierLabel(s.tier)) +
                                ' shards into 1 ' + esc(tierLabel(Number(s.tier) + 1));
  if (s.kind === "reroll") return '<span class="tag">reroll</span>' + when + name + 'rerolled the ' + esc(petLabel(Number(s.from))) +
                                  ' into ' + (k >= 0 ? (s.fresh ? "the " : "another ") + esc(petLabel(k)) : "nothing");
  if (s.kind === C.SPLINKO_KIND) return splinkoLine(p, [s], when);
  if (s.kind === C.DUEL.betKind) {                                  /* rev 1.60.0 */
    const won = Number(s.won) || 0;
    return '<span class="tag">1v1</span>' + when + name + 'bet ' + coins(Number(s.bet) || 0, "shell") + ' on ' + (s.of ? '<strong>' + esc(String(s.of)) + '</strong>&rsquo;s ' : 'the ') + esc(petLabel(k)) + ' in a 1v1' +
           (won ? ' <span class="pill good">+' + coins(won, "shell") + '</span>' : ' <span class="dim">&middot; lost</span>');
  }
  if (s.kind === C.TRADE.kind) return tradeLine(p, s, when);
  if (s.kind === C.SWAP.kind) return '<span class="tag">shop</span>' + when + name + 'converted ' + (Number(s.shells) || 0).toLocaleString() + ' shells to ' + (Number(s.tokens) || 1) + ' token';
  if (s.kind === C.RACE_KIND) return raceLine(p, [s], when);
  if (s.kind === C.TOSS.kind) return tossLine(p, [s], when);
  if (s.kind === C.BJ.kind) return bjLine(p, [s], when);
  if (s.kind === C.SLOT.kind) return slotLine(p, [s], when);
  if (s.kind === C.MARKET.kind) return stockLine(p, [s], when);
  if (s.kind === C.DUEL.kind) return '<span class="tag">1v1</span>' + when + '<strong>' + esc(p.name) + '</strong>&rsquo;s ' + esc(petLabel(k)) + (s.win ? ' beat ' : ' lost to ') +
                                     '<strong>' + esc(String(s.from || "?")) + '</strong>&rsquo;s ' + esc(petLabel(Number(s.vs)));
  if (s.kind === "cosmetic") return '<span class="tag">style</span>' + when + name + 'bought ' + esc((COSMETICS[s.item] || { name: "a look" }).name) +
                                    ' <span class="rar">' + s.cost + ' shells</span>';
  if (s.kind === C.BANK.kind) {                                     /* an admin's change (rev 1.58.0) */
    const bits = [[Number(s.tokens), "token"], [Number(s.shells), "shell"], ...C.PET_BINS.map((b, i) => [Array.isArray(s.shards) ? Number(s.shards[i]) : 0, b.name + " shard"])].filter(x => x[0]).map(([n, u]) => (n > 0 ? 'got ' : 'lost ') + Math.abs(n) + ' ' + u + (Math.abs(n) === 1 ? '' : 's'));
    return '<span class="tag">bank</span>' + when + name + esc(bits.join(" and ")) + ' from the bank' + (s.note ? ' <span class="dim">&middot; ' + esc(s.note) + '</span>' : '');
  }
  if (s.kind === C.TRAIN.treatKind) return '<span class="tag">training</span>' + when + name + 'gave the ' + esc(petLabel(k)) + ' a treat';
  if (s.kind === C.TRICK_KIND) return '<span class="tag">training</span>' + when + name + 'taught the ' + esc(petLabel(k)) + ' ' +
                                      esc((C.TRICKS.find(t => t.key === s.trick) || { name: "a trick" }).name);
  if (s.kind === "paint") return '<span class="tag">style</span>' + when + name + 'recoloured the ' + esc(petLabel(k)) +
                                 ' <i class="dot" style="background:hsl(' + Number(s.hue) + ',62%,58%)"></i>';
  return '<span class="tag">shop</span>' + when + name + 'spent ' + s.cost;
}

/* ---- the last day, in short (top of History) ---------------------------- */
/* Rolls and drownings come from the day logs (format 22). Before those existed,
   petRollDay / graveDay still name the day if nothing has replaced them since. */
/* The goal's own roll that day. A reroll replaces the day's roll in the record, but its
   spend keeps what it replaced (from, fromFresh), so the goal line stays what it was. */
function goalRollOn(p, day) {
  const rr = spendsOn(p, day).filter(s => s.kind === "reroll").sort((a, b) => String(a.at).localeCompare(String(b.at)))[0];
  if (rr) return Number(rr.from) >= 0 ? { k: Number(rr.from), fresh: rr.fromFresh, rerolled: true } : null;
  return rollOn(p, day);
}
/* fresh: true, false, or unknown (a reroll saved before fromFresh was kept) */
const rollVerb = fresh => fresh === true ? "unlocked the " : fresh === false ? "rolled another " : "rolled the ";

function rollOn(p, day) {
  const log = p.rollLog && p.rollLog[day];
  if (log) return Number(log.k) >= 0 ? { k: Number(log.k), fresh: !!log.n } : null;
  return p.petRollDay === day && Number(p.rollKind) >= 0 ? { k: Number(p.rollKind), fresh: !!p.rollWasNew } : null;
}
function graveOn(p, day) {
  if (p.graveLog && has(p.graveLog, day)) return Number(p.graveLog[day]) >= 0 ? Number(p.graveLog[day]) : null;
  return p.graveDay === day && Number(p.deadKind) >= 0 ? Number(p.deadKind) : null;
}
const dayTotal = d => { const r = dayRec(d); return r ? Object.values(r.by).reduce((a, b) => a + b, 0) : 0; };

function recapHtml() {
  const today = todayKey(), keys = allDateKeys(), day = keys.find(d => d < today);
  if (!day) return "";
  ensureIcons();
  const yest = shiftKey(today, -1) === day, rows = standingsFor(day), played = rows.filter(r => r.total > 0);
  const leaders = dayLeaders(day), team = dayTotal(day), winners = dayWinners(day);
  const before = keys.filter(d => d < day).slice(0, 7);
  const avg = before.length ? before.reduce((a, d) => a + dayTotal(d), 0) / before.length : 0;
  const goalers = played.filter(r => metGoal(r.total, r.goal));
  const satOut = rows.filter(r => r.total <= 0);
  const date = parseKey(day).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  const head = !leaders.length ? "Nobody poured"
             : leaders.length > 1 ? esc(leaders.join(" & ")) + " tied for the day" : esc(leaders[0]) + " won the day";
  const h = ['<section class="recap"><div class="recap-head"><p class="eyebrow">' + (yest ? "Yesterday" : "Last day played") +
             ' &middot; ' + esc(date) + '</p><h3>' + (leaders.length ? hatSvg(32, 21, "rc-crown", !goalers.some(g => leaders.includes(g.name))) : "") +
             head + '</h3>' + (winners.length ? '<p class="recap-prize"><i class="medalico"></i>' + esc(winners.join(" & ")) + ' ' +
             (winners.length > 1 ? 'take ' + winShare(winners.length) + ' shells each' : 'takes ' + winShare(1) + ' shells') +
             (yest ? ' and wear' + (winners.length > 1 ? '' : 's') + ' the medal today' : '') + '</p>' : '') + '<p class="recap-sub">' + played.length + ' played &middot; ' + goalers.length + ' reached their goal &middot; ' +
             fmtOz(team) + ' fl oz together' +
             (avg > 0 ? ' <span class="' + (team >= avg ? "up" : "down") + '">' + (team >= avg ? "&#9650; " : "&#9660; ") +
                        Math.abs(Math.round((team / avg - 1) * 100)) + '% on the week before</span>' : '') + '</p></div>'];

  h.push('<ol class="recap-podium">');
  played.slice(0, 3).forEach((r, i) => {
    const lead = leaders.includes(r.name), p = findParticipant(r.name), over = p && pastCap(r.total, p, day);
    h.push('<li class="pod p' + (i + 1) + '" style="--pc:' + r.color + '"><span class="medal m' + (i + 1) + '">' + (i + 1) + '</span>' +
           '<span class="pn">' + esc(r.name) + (lead ? ' ' + hatSvg(18, 12, "lc", !metGoal(r.total, r.goal)) : '') + '</span>' +
           '<span class="pv">' + (over ? '&#9760; past the cap' : Math.round(r.total / r.goal * 100) + '%') + '</span>' +
           '<span class="po">' + fmt(r.total) + ' / ' + fmt(r.goal) + ' oz</span></li>');
  });
  h.push('</ol><div class="recap-cols">');

  h.push('<div><h4>Reached the goal</h4>' + (goalers.length ? goalers.map(r => {
    const p = findParticipant(r.name), g = yest && p ? streaks(p).goal : 0;
    return '<span class="rc-chip"><i class="dot" style="background:' + r.color + '"></i>' + esc(r.name) +
           (g >= 2 ? ' <b class="pip pip-goal">' + g + 'G</b>' : '') + '</span>';
  }).join("") : '<p class="dim">Nobody this time.</p>') + '</div>');

  /* Pets: what changed in each pen. Plinko is folded to one line per person (new
     pets only); every drop is counted in the shop strip below instead. */
  const ev = [], shop = [], casino = [];
  const icon = k => penOf(k) > 0 ? '<i class="pi pi-' + k + '"></i>' : '';
  const names = petList;
  for (const p of S.participants) {
    const r = goalRollOn(p, day), g = graveOn(p, day), d = shopDay(p, day), who = '<strong>' + esc(p.name) + '</strong> ';
    const line = (ic, text) => '<li>' + ic + '<span class="rc-t">' + who + text + '</span></li>';   /* name and text wrap as one */
    if (r) ev.push(line(icon(r.k), rollVerb(r.fresh) + esc(petLabel(r.k))));
    if (g !== null) ev.push(line('<i class="pi pi-grave"></i>', 'drowned the ' + esc(petLabel(g))));
    for (const s of d.rerolls) ev.push('<li class="rc-shop">' + spendLine(p, s, "") + '</li>');
    for (const s of d.buys) ev.push(line(icon(Number(s.pet)), 'bought the ' + esc(petLabel(Number(s.pet))) + (s.revived ? ' back from the grave' : '')));
    for (const s of d.picks) ev.push(line(icon(Number(s.pet)), 'used ' + esc(shardWords(s)) + ' on the ' + esc(petLabel(Number(s.pet))) +
                                          (s.revived ? ' (back from the grave)' : '')));
    if (d.fresh.length) ev.push(line(icon(d.fresh[0]), 'won ' + names(d.fresh) + ' on Plinko'));
    if (d.revived.length) ev.push(line(icon(d.revived[0]), 'won ' + names(d.revived) + ' back from the grave on Plinko'));
    if (d.drops || d.buys.length || d.picks.length || d.fuses.length || d.rerolls.length) shop.push({ p, d });
    const c = casinoOn(p, day);
    if (c.any) casino.push({ p, c });
  }
  h.push('<div><h4>Pets</h4>' + (ev.length ? '<ul class="rc-pets">' + ev.join("") + '</ul>' : '<p class="dim">No pet news.</p>') + '</div>');

  h.push('<div><h4>Sat out</h4>' + (satOut.length ? satOut.map(r => '<span class="rc-chip dim"><i class="dot" style="background:' + r.color +
         '"></i>' + esc(r.name) + '</span>').join("") : '<p class="dim">Everyone played.</p>') + '</div>');
  h.push('</div>');
  h.push(recapRanking(day, shiftKey(day, -1), "the day before"));
  if (shop.length) h.push(recapShop(shop));
  if (casino.length) h.push(recapCasino(casino));
  h.push(recapWhiners(whiners(day)));
  h.push('</section>');
  return h.join("");
}

/* Mondays: the week just gone, Monday to Sunday, in place of the day card. Who won
   the most days, the week's highlights, every new pet and drowning, and the shop. */
const WEEK_RARITY = k => k === C.MYSTERY_KIND ? 7 : isReward(k) ? 6 : petBinIndex(k);
const shortDate = k => parseKey(k).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const weekday = k => parseKey(k).toLocaleDateString("en-US", { weekday: "long" });
const plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");

export function weekStats(today = todayKey()) {
  const start = shiftKey(today, -7), days = [0, 1, 2, 3, 4, 5, 6].map(i => shiftKey(start, i));
  const prevDays = days.map(d => shiftKey(d, -7));
  const team = days.reduce((a, d) => a + dayTotal(d), 0), prevTeam = prevDays.reduce((a, d) => a + dayTotal(d), 0);
  const rows = S.participants.map(p => {
    const r = { p, name: p.name, color: p.color, total: 0, goalDays: 0, won: 0, played: 0, here: 0, avg: 0, prevAvg: 0,
                prevPlayed: 0, best: { oz: 0, day: "" }, found: [], revived: [], drowned: [], shop: null, casino: null };
    let share = 0, prevShare = 0;
    for (const d of days) {
      if (isAway(p, d)) continue;
      r.here++;
      const t = totalOn(p, d), g = personalGoal(p, d);
      if (t > 0) { r.played++; r.total += t; share += Math.min(t / g, 2); }
      if (t > 0 && metGoal(t, g)) r.goalDays++;
      if (t > r.best.oz) r.best = { oz: t, day: d };
      if (dayLeaders(d).includes(p.name)) r.won++;
      const roll = goalRollOn(p, d), grave = graveOn(p, d), sd = shopDay(p, d);
      if (roll && roll.fresh === true) r.found.push(roll.k);
      for (const s of sd.rerolls) if (s.fresh && Number(s.pet) >= 0) r.found.push(Number(s.pet));
      r.found.push(...sd.fresh);
      for (const s of [...sd.buys, ...sd.picks]) (s.revived ? r.revived : r.found).push(Number(s.pet));
      r.revived.push(...sd.revived);
      if (grave !== null) r.drowned.push(grave);
      const cd = casinoOn(p, d);
      if (cd.any) r.casino = r.casino ? addCasino(r.casino, cd) : cd;
      if (sd.drops || sd.buys.length || sd.picks.length || sd.fuses.length || sd.rerolls.length) {
        if (!r.shop) r.shop = { drops: 0, spent: 0, fresh: [], revived: [], repeats: 0, empty: 0, chestIn: 0, chestWon: 0, buys: [], picks: [], fuses: [], rerolls: [], sDrops: 0, sBet: 0, sWon: 0, races: [] };
        for (const f of ["drops", "spent", "repeats", "empty", "chestIn", "chestWon", "sDrops", "sBet", "sWon"]) r.shop[f] += sd[f];
        for (const f of ["fresh", "revived", "buys", "picks", "fuses", "rerolls", "races"]) r.shop[f].push(...sd[f]);
      }
    }
    for (const d of prevDays) {
      const t = totalOn(p, d);
      if (t > 0 && !isAway(p, d)) { r.prevPlayed++; prevShare += Math.min(t / personalGoal(p, d), 2); }
    }
    r.avg = r.played ? share / r.played : 0;
    r.prevAvg = r.prevPlayed ? prevShare / r.prevPlayed : 0;
    return r;
  });
  rows.sort((a, b) => (b.won - a.won) || (b.goalDays - a.goalDays) || (b.total - a.total) || (a.name < b.name ? -1 : 1));
  return { start, end: days[6], days, team, prevTeam, rows };
}

/* The names that share the top value, joined: "Ann", "Ann & Bo", "Ann, Bo & Cy". */
function topBy(rows, val, min = 1e-9) {
  const best = Math.max(0, ...rows.map(val));
  if (best < min) return null;
  const who = rows.filter(r => Math.abs(val(r) - best) < 1e-9);
  const names = who.map(r => esc(r.name));
  return { best, who, label: names.length > 1 ? names.slice(0, -1).join(", ") + " &amp; " + names[names.length - 1] : names[0] };
}

/* Monster week in History (rev 1.62.0, user): the fight so far, day by day and person by person. "" outside it. */
function monsterRecapHtml() {
  const f = monsterNow(), M = f && MONSTERS[f.ev.key];
  if (!M) return "";
  const today = todayKey(), last = f.beaten ? f.beaten.day : today < f.ev.end ? today : f.ev.end, md = d => parseKey(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const sum = o => Object.values(o || {}).reduce((a, b) => a + b, 0), days = [];
  for (let d = f.ev.start, prev = 0; d <= last; d = shiftKey(d, 1)) {
    const g = fight(f.ev, d), dealt = sum(g.dealt);
    days.push({ d, dmg: dealt - prev, hp: g.hp, max: g.max }); prev = dealt;
  }
  const total = sum(f.dealt), rows = Object.entries(f.dealt).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const left = Math.ceil(f.hp), pct = Math.round(f.hp / f.max * 100);
  const head = f.beaten ? esc(M.name) + ' is beaten' : esc(M.name) + ': ' + pct + '% health left';
  const sub = f.beaten ? esc(f.beaten.name) + ' landed the last hit on ' + esc(weekday(f.beaten.day)) + '. Everyone who hit it gets ' + rulesOf(f.ev.start).shells + ' shells and ' + C.MONSTER.tokens + ' tokens.'
    : left.toLocaleString() + ' of ' + f.max.toLocaleString() + ' to go. It leaves when ' + esc(weekday(f.ev.end)) + ' ends.';
  const h = ['<section class="recap recap-monster"><div class="recap-head"><p class="eyebrow">Monster week &middot; ' + esc(md(f.ev.start)) + ' to ' + esc(md(f.ev.end)) + '</p>' +
             '<h3>' + head + '</h3><p class="mr-sub">' + sub + '</p></div><ol class="mr-days">'];
  for (const x of days) {
    const w = Math.max(0, Math.min(100, x.hp / x.max * 100));
    h.push('<li><span class="mr-wd">' + esc(parseKey(x.d).toLocaleDateString("en-US", { weekday: "short" })) + '</span><b>' + fmtOz(Math.round(x.dmg)) + '</b><span class="mr-u">damage</span>' +
           '<i class="mr-bar"><i style="width:' + w.toFixed(1) + '%"></i></i><span class="mr-left">' + (x.hp <= 0 ? 'beaten' : Math.ceil(x.hp).toLocaleString() + ' left') + '</span></li>');
  }
  h.push('</ol><div class="recap-shop"><h4>Who hit it</h4><p class="rc-shop-sum">' + plural(rows.length, "fighter") + ' &middot; ' + fmtOz(Math.round(total)) + ' damage</p><ul class="rc-shop-list">');
  for (const [name, v] of rows) {
    const p = findParticipant(name);
    h.push('<li><i class="dot" style="background:' + (p ? p.color : "var(--muted)") + '"></i><strong>' + esc(name) + '</strong><span class="rc-net">' + fmtOz(Math.round(v)) + '</span>' +
           '<span class="dim">' + Math.round(v / Math.max(1, total) * 100) + '%' + (f.beaten && f.beaten.name === name ? ' &middot; last hit' : '') + (f.soaked.includes(name) ? ' &middot; drowned a pet, half damage' : '') + '</span></li>');
  }
  if (!rows.length) h.push('<li class="dim">Nobody has hit it yet.</li>');
  h.push('</ul><p class="mr-twist">' + esc(M.twist) + ' A drowned pet feeds it.</p></div></section>');
  return h.join("");
}

function weekRecapHtml() {
  const w = weekStats();
  if (w.team <= 0) return "";
  ensureIcons();
  const played = w.rows.filter(r => r.played > 0), lead = played[0];
  const champs = played.filter(r => r.won === lead.won && r.goalDays === lead.goalDays && r.total === lead.total);
  const goalDays = played.reduce((a, r) => a + r.goalDays, 0);
  const head = champs.length > 1 ? esc(champs.map(r => r.name).join(" & ")) + " shared the week" : esc(lead.name) + " won the week";
  const h = ['<section class="recap week"><div class="recap-head"><p class="eyebrow">Last week &middot; ' + esc(shortDate(w.start)) +
             ' &ndash; ' + esc(shortDate(w.end)) + '</p><h3>' + hatSvg(32, 21, "rc-crown", false) + head +
             '</h3><p class="recap-sub">' + played.length + ' played &middot; ' + plural(goalDays, "goal day") + ' &middot; ' +
             fmtOz(w.team) + ' fl oz together' +
             (w.prevTeam > 0 ? ' <span class="' + (w.team >= w.prevTeam ? "up" : "down") + '">' + (w.team >= w.prevTeam ? "&#9650; " : "&#9660; ") +
                               Math.abs(Math.round((w.team / w.prevTeam - 1) * 100)) + '% on the week before</span>' : '') + '</p></div>'];

  h.push('<ol class="recap-podium">');
  played.slice(0, 3).forEach((r, i) => {
    h.push('<li class="pod p' + (i + 1) + '" style="--pc:' + r.color + '"><span class="medal m' + (i + 1) + '">' + (i + 1) + '</span>' +
           '<span class="pn">' + esc(r.name) + '</span><span class="pv">' + plural(r.won, "day") + ' won</span>' +
           '<span class="po">' + r.goalDays + ' of ' + r.here + ' goal days &middot; ' + fmt(r.total) + ' oz</span></li>');
  });
  h.push('</ol><div class="recap-cols">');

  /* Highlights: one line each, only when somebody earned it. */
  const hl = [], line = (k, v) => hl.push('<li><span class="k">' + k + '</span><span class="v">' + v + '</span></li>');
  const most = topBy(played, r => r.total);
  if (most) line("Most water", most.label + ' &middot; ' + fmt(most.best) + ' oz');
  const steady = topBy(played, r => r.goalDays);
  if (steady) line("Most goal days", steady.label + ' &middot; ' + plural(steady.best, "day"));
  const improved = topBy(played.filter(r => r.played >= 3 && r.prevPlayed >= 3), r => r.avg - r.prevAvg, 0.05);
  if (improved) line("Most improved", improved.label + ' &middot; +' + Math.round(improved.best * 100) + ' points of goal a day');
  const big = topBy(played, r => r.best.oz);
  if (big) line("Biggest day", big.label + ' &middot; ' + fmt(big.best) + ' oz on ' + esc(weekday(big.who[0].best.day)));
  const streak = topBy(w.rows.filter(r => isActive(r.p)), r => streaks(r.p).goal, 2);
  if (streak) line("Goal streak", streak.label + ' &middot; ' + plural(streak.best, "day") + ' and counting');
  const rare = topBy(w.rows.filter(r => r.found.length), r => Math.max(...r.found.map(WEEK_RARITY)), 0);
  if (rare) {
    const k = rare.who[0].found.reduce((a, b) => WEEK_RARITY(b) > WEEK_RARITY(a) ? b : a);
    line("Rarest find", rare.label + ' &middot; the ' + esc(petLabel(k)) + ' <span class="rar">' + esc(rarityLabel(k)) + '</span>');
  }
  const chest = topBy(w.rows.filter(r => r.shop), r => r.shop.chestWon);
  if (chest) line("Chest", chest.label + ' won ' + plural(chest.best, "token"));
  const sunk = topBy(w.rows, r => r.drowned.length);
  if (sunk) line("Most drownings", sunk.label + ' &middot; ' + plural(sunk.best, "pet"));
  /* the casino: fastest pets, 1v1 wins, the biggest payout, the luckiest purse */
  const cas = w.rows.filter(r => r.casino);
  const racer = topBy(cas, r => r.casino.raceWins);
  if (racer) line("Fastest pets", racer.label + ' &middot; ' + plural(racer.best, "race") + ' won');
  const dueller = topBy(cas, r => r.casino.duelWins);
  if (dueller) line("1v1 champion", dueller.label + ' &middot; ' + plural(dueller.best, "win"));
  for (const [k, cur, label] of [["bestShell", "shell", "Biggest shell win"], ["bestToken", "token", "Biggest token win"]]) {
    const top = topBy(cas.filter(r => r.casino[k]), r => r.casino[k].won);
    if (top) line(label, top.label + ' &middot; ' + coinsText(top.best, cur) + ' on ' + esc(weekday(top.who[0].casino[k].day)));
  }
  const lucky = topBy(cas, r => r.casino.shellBack - r.casino.shellIn);
  if (lucky) line("Up at the casino", lucky.label + ' &middot; +' + plural(lucky.best, "shell"));
  h.push('<div><h4>Highlights</h4>' + (hl.length ? '<ul class="rc-hl">' + hl.join("") + '</ul>' : '<p class="dim">A quiet week.</p>') + '</div>');

  /* Pets: new finds and drownings, one line per person. */
  const ev = [], icon = k => penOf(k) > 0 ? '<i class="pi pi-' + k + '"></i>' : '';
  for (const r of w.rows) {
    const who = '<strong>' + esc(r.name) + '</strong> ', li = (ic, text) => '<li>' + ic + '<span class="rc-t">' + who + text + '</span></li>';
    const found = [...new Set(r.found)];
    if (found.length) ev.push(li(icon(found[0]), 'found ' + (found.length > 1 ? found.length + ' new: ' : '') + petList(found)));
    if (r.revived.length) ev.push(li(icon(r.revived[0]), 'brought back ' + petList([...new Set(r.revived)])));
    if (r.drowned.length) ev.push(li('<i class="pi pi-grave"></i>', 'drowned ' + petList(r.drowned)));
  }
  h.push('<div><h4>Pets</h4>' + (ev.length ? '<ul class="rc-pets">' + ev.join("") + '</ul>' : '<p class="dim">No pet news.</p>') + '</div>');

  const out = w.rows.filter(r => !r.played && r.here > 0);
  h.push('<div><h4>Sat out</h4>' + (out.length ? out.map(r => '<span class="rc-chip dim"><i class="dot" style="background:' + r.color +
         '"></i>' + esc(r.name) + '</span>').join("") : '<p class="dim">Everyone played.</p>') + '</div>');
  h.push('</div>');
  h.push(recapRanking(w.end, shiftKey(w.start, -1), "last week"));
  const shop = w.rows.filter(r => r.shop).map(r => ({ p: r.p, d: r.shop }));
  if (shop.length) h.push(recapShop(shop));
  const casino = w.rows.filter(r => r.casino).map(r => ({ p: r.p, c: r.casino }));
  if (casino.length) h.push(recapCasino(casino));
  h.push(recapWhiners(whiners(w.start, w.end)));
  h.push('</section>');
  return h.join("");
}

/* The complaints box (rev 1.62.0): who complained and how often. Nothing they wrote was kept. */
const WHINE_TITLES = [[10, "needs a nap"], [5, "professional complainer"], [2, "squeaky wheel"], [1, "mild grumble"]];
function recapWhiners(list) {
  if (!list.length) return "";
  const total = list.reduce((a, x) => a + x.n, 0), top = list[0].n;
  const h = ['<div class="recap-shop recap-whine"><h4>Whiners</h4><p class="rc-shop-sum">' + plural(total, "complaint") +
             ' filed &middot; every one shredded</p><ul class="rc-shop-list">'];
  for (const { p, n } of list) {
    const title = n === top && list.length > 1 ? "chief whiner" : WHINE_TITLES.find(([at]) => n >= at)[1];
    h.push('<li><i class="dot" style="background:' + p.color + '"></i><strong>' + esc(p.name) + '</strong>' +
           '<span class="rc-spent">&times;' + n + '</span><span class="dim">' + title + '</span></li>');
  }
  h.push('</ul></div>');
  return h.join("");
}

/* The purse on the Shop, Casino and Exchange tabs (rev 1.56.0): your tokens and shells as
   they show now (a ball still falling or a race still running is held back), or a way to
   pick your glass. */
export function purseHtml(p) {
  if (!p) return S.participants.length ? 'Set <b>your glass</b> to play. <button type="button" class="btn primary small" data-act="whoami">Pick your glass</button>'
                                       : "Nobody on the roster yet.";
  const t = shownBalance(p), s = shownShells(p);
  return '<span class="purse-chip" title="Tokens: rerolls, Plinko, races"><span class="coin"></span><b>' + t + '</b>token' + (t === 1 ? '' : 's') + '</span>' +
         '<span class="purse-chip" title="Shells: the Style and Hat shops, the casino, the exchange"><span class="shellico"></span><b>' + s + '</b>shell' + (s === 1 ? '' : 's') + '</span>';
}

/* Pet power ranking (rev 1.56.0): the team's strongest racing pets at the end of `day`,
   with how far each moved since `prev` ("new" when it was not ranked then). */
const RANK_TOP = 5;
function recapRanking(day, prev, since) {
  const now = petRanking(day).slice(0, RANK_TOP);
  if (!now.length) return "";
  const before = petRanking(prev), at = new Map(before.map((r, i) => [r.p.name + "|" + r.k, i + 1]));
  const rows = now.map((r, i) => {
    const was = at.get(r.p.name + "|" + r.k), move = was === undefined ? '<span class="rk-mv new">new</span>'
      : was > i + 1 ? '<span class="rk-mv up">&#9650;' + (was - i - 1) + '</span>'
      : was < i + 1 ? '<span class="rk-mv down">&#9660;' + (i + 1 - was) + '</span>' : '<span class="rk-mv">&ndash;</span>';
    return '<li><span class="rk-n">' + (i + 1) + '</span>' + (penOf(r.k) > 0 ? '<i class="pi pi-' + r.k + '"></i>' : '') +
           '<span class="rk-who"><strong>' + esc(r.p.name) + '&rsquo;s ' + esc(petLabel(r.k)) + '</strong>' +
           '<span class="rk-sub">Rank ' + rankOf(r.power) + ' &middot; ' + plural(r.wins, "win") + '</span></span>' +
           '<span class="rk-pw" title="Power: the average of its five race stats">' + r.power + '</span>' + move + '</li>';
  });
  return '<div class="recap-rank"><h4>Pet power ranking <span class="dim">&middot; moves since ' + since + '</span></h4><ol class="rk-list">' + rows.join("") + '</ol></div>';
}

/* The casino on the recap day or week: totals, then one line per person (what they
   played, 1v1 record, shells and tokens net, biggest single win). */
const coinsText = (n, cur) => plural(n, cur === "token" ? "token" : "shell");
const net = (back, inn, cur) => { const d = back - inn; return '<span class="rc-net ' + (d > 0 ? 'up' : d < 0 ? 'down' : '') + '">' + (d > 0 ? '+' : d < 0 ? '&minus;' : '&plusmn;') +
  Math.abs(d) + (cur === "token" ? '<span class="coin sm"></span>' : '<span class="shellico sm"></span>') + '</span>'; };
function recapCasino(list) {
  const t = list.reduce((a, x) => addCasino(a, x.c), { races: 0, raceWins: 0, house: 0, drops: 0, tosses: 0, tossWins: 0, hands: 0, handWins: 0, spins: 0, spinWins: 0, duelWins: 0, duelLosses: 0, shellIn: 0, shellBack: 0, tokenIn: 0, tokenBack: 0, bestShell: null, bestToken: null });
  const duels = list.reduce((a, x) => a + x.c.duelWins, 0), sum = [];
  if (t.races) sum.push(plural(t.races, "race"));
  if (t.house) sum.push(plural(t.house, "house race"));
  if (duels) sum.push(plural(duels, "1v1 race"));
  if (t.drops) sum.push(plural(t.drops, "shell drop"));
  if (t.tosses) sum.push(t.tosses + (t.tosses === 1 ? " shell toss" : " shell tosses"));
  if (t.hands) sum.push(plural(t.hands, "blackjack hand"));
  if (t.spins) sum.push(plural(t.spins, "slot spin"));
  if (t.shellIn) sum.push(t.shellIn + ' shells in, ' + t.shellBack + ' back');
  if (t.tokenIn) sum.push(t.tokenIn + ' token' + (t.tokenIn === 1 ? '' : 's') + ' in, ' + t.tokenBack + ' back');
  const h = ['<div class="recap-shop recap-casino"><h4>Casino</h4><p class="rc-shop-sum">' + sum.join(' &middot; ') + '</p><ul class="rc-shop-list">'];
  list.sort((a, b) => (b.c.shellBack - b.c.shellIn) - (a.c.shellBack - a.c.shellIn) || (a.p.name < b.p.name ? -1 : 1));
  for (const { p, c } of list) {
    const bits = [];
    if (c.races) bits.push(plural(c.races, "race") + (c.raceWins ? ', ' + c.raceWins + ' won' : ''));
    if (c.house) bits.push(plural(c.house, "house race"));
    if (c.duelWins + c.duelLosses) bits.push('1v1 ' + c.duelWins + '&ndash;' + c.duelLosses);
    if (c.drops) bits.push(plural(c.drops, "shell drop"));
    if (c.tosses) bits.push(c.tosses + (c.tosses === 1 ? ' toss' : ' tosses') + ', ' + c.tossWins + ' right');
    if (c.hands) bits.push(plural(c.hands, "blackjack hand") + ', ' + c.handWins + ' won');
    if (c.spins) bits.push(plural(c.spins, "slot spin") + ', ' + c.spinWins + ' won');
    if (c.bestShell) bits.push('best win ' + coinsText(c.bestShell.won, "shell"));
    if (c.bestToken) bits.push('best win ' + coinsText(c.bestToken.won, "token"));
    h.push('<li><i class="dot" style="background:' + p.color + '"></i><strong>' + esc(p.name) + '</strong>' +
           (c.shellIn || c.shellBack ? net(c.shellBack, c.shellIn, "shell") : '') + (c.tokenIn || c.tokenBack ? net(c.tokenBack, c.tokenIn, "token") : '') +
           '<span class="dim">' + bits.join(' &middot; ') + '</span></li>');
  }
  h.push('</ul></div>');
  return h.join("");
}

/* The token shop on the recap day: a total, then one line per person. */
function recapShop(shop) {
  const sum = (f) => shop.reduce((a, x) => a + f(x.d), 0);
  const drops = sum(d => d.drops), spent = sum(d => d.spent), winners = shop.filter(x => x.d.chestWon > 0);
  const h = ['<div class="recap-shop"><h4>Token shop</h4><p class="rc-shop-sum">' +
             drops + ' Plinko drop' + (drops === 1 ? '' : 's') + ' &middot; ' + spent + ' token' + (spent === 1 ? '' : 's') + ' spent' +
             (sum(d => d.chestIn) ? ' &middot; ' + sum(d => d.chestIn) + ' into the Community Chest' : '') +
             winners.map(x => ' &middot; <b class="rc-win">' + esc(x.p.name) + ' won the chest: ' + x.d.chestWon + ' tokens</b>').join("") +
             '</p><ul class="rc-shop-list">'];
  shop.sort((a, b) => b.d.spent - a.d.spent || (a.p.name < b.p.name ? -1 : 1));
  for (const { p, d } of shop) {
    const bits = [];
    if (d.drops) bits.push(d.drops + ' drop' + (d.drops === 1 ? '' : 's'));
    if (d.fresh.length + d.revived.length) bits.push((d.fresh.length + d.revived.length) + ' new');
    if (d.repeats) bits.push(d.repeats + ' repeat' + (d.repeats === 1 ? '' : 's'));
    if (d.chestIn) bits.push(d.chestIn + ' into the chest');
    if (d.empty) bits.push(d.empty + ' returned');
    if (d.buys.length) bits.push(d.buys.length + ' bought');
    if (d.picks && d.picks.length) bits.push(d.picks.length + ' from shards');
    if (d.fuses && d.fuses.length) bits.push(d.fuses.length + ' combine' + (d.fuses.length === 1 ? '' : 's'));
    if (d.rerolls.length) bits.push('rerolled');
    if (d.style && d.style.length) bits.push(d.style.length + ' style');
    h.push('<li><i class="dot" style="background:' + p.color + '"></i><strong>' + esc(p.name) + '</strong>' +
           '<span class="rc-spent"><span class="coin sm"></span>' + d.spent + '</span>' +
           '<span class="dim">' + bits.join(' &middot; ') + '</span>' +
           (d.chestWon ? '<span class="pill good">won ' + d.chestWon + '</span>' : '') + '</li>');
  }
  h.push('</ul></div>');
  return h.join("");
}

/* ---- the whole page ----------------------------------------------------- */
/* The folder's own heading, tagline and tab title. */
function renderBrand() {
  const t = S.settings.title || C.DEFAULT_TITLE, g = S.settings.tagline || C.DEFAULT_TAGLINE;
  if ($("appTitle").textContent !== t) $("appTitle").textContent = t;
  if ($("appTagline").textContent !== g) $("appTagline").textContent = g;
  if (document.title !== t) document.title = t;
}

export function render() {
  maskEls = [];
  setEventRanges(S.settings.events);
  applyPrices(S.settings.prices);
  renderBrand();
  renderEventBanner();
  G.setActive(ui.tab === "today");
  if (ui.tab === "today") {
    renderGlasses(); renderLeaderboard(); renderActivity();
  } else if (ui.tab === "pets") renderPets();
  else if (ui.tab === "shop") { if (uiHooks.renderShop) uiHooks.renderShop(); }
  else if (ui.tab === "casino") { if (uiHooks.renderCasino) uiHooks.renderCasino(); }
  else if (ui.tab === "market") { if (uiHooks.renderMarket) uiHooks.renderMarket(); }
  else if (ui.tab === "train") { if (uiHooks.renderTrain) uiHooks.renderTrain(); }
  else if (ui.tab === "admin") { if (uiHooks.renderAdmin) uiHooks.renderAdmin(); }
  else renderHistory();
  renderTeamBar();
  if (uiHooks.tape) uiHooks.tape();
  renderStaleWarning();
  renderStatus();
  if (uiHooks.bottle) uiHooks.bottle();
  if (uiHooks.duels) uiHooks.duels();
  if (uiHooks.chest) uiHooks.chest();                                       /* a Community Chest win pops up */
  if (uiHooks.pings) uiHooks.pings();                                       /* an @ mention pops up (rev 1.63.0) */
  if (uiHooks.trades) uiHooks.trades();                                     /* a trade offer pops up (rev 1.64.0) */
  warmUp();
}

export function setTab(name) {
  ui.tab = name;
  for (const t of ["today", "history", "pets", "shop", "train", "casino", "market", "admin"]) {
    $("view-" + t).hidden = t !== name;
    if ($("tab-" + t)) $("tab-" + t).setAttribute("aria-selected", String(t === name));
  }
  if ($("adminBtn")) $("adminBtn").classList.toggle("on", name === "admin");
  if (name === "pets") htmlCache.pets = "";
  render();
}

/* ---- the unlock card ---------------------------------------------------- */
/* Shown on the machine that made the roll. The rarity chip flashes through the
   tiers, slowing, lands on the real one, and the pet appears. The pet stays out of
   its glass until the card closes, then drops in. */
const unlockQueue = [];
let unlockBusy = false;

export function showUnlock(info) {
  unlockQueue.push(info);
  if (!unlockBusy) nextUnlock();
}

async function nextUnlock() {
  const info = unlockQueue.shift();
  if (!info) { unlockBusy = false; return; }
  unlockBusy = true;
  try { await playUnlock(info); } catch { $("unlock").hidden = true; }
  G.releaseDrop(info.name);
  if (!info.bought) { rollCardDone(info.name); render(); }
  if (info.msg) setMsg(info.msg, true);
  nextUnlock();
}

function tierOf(kind) {
  if (kind === C.MYSTERY_KIND) return "rm";
  if (isReward(kind)) return "rh";
  return "r" + petBinIndex(kind);
}

function drawRevealPet(info) {
  const cv = $("ulPet"), dpr = Math.min(window.devicePixelRatio || 1, 3), size = 120;
  cv.width = size * dpr; cv.height = size * dpr;
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  if (info.kind === C.MYSTERY_KIND) drawCritter(ctx, 66, 104, 28, 0, false, false, info.kind, 0);
  else if (info.kind === C.HOMUNCULUS_KIND) drawCritter(ctx, 60, 98, 34, 0, false, false, info.kind, info.hue);
  else if (isReward(info.kind)) drawPortrait(ctx, 60, 80, 44, info.kind, info.hue);
  else drawPortrait(ctx, 60, 84, 40, info.kind, info.hue);
}

function confetti(n) {
  const cols = ["#facc15", "#38bdf8", "#f472b6", "#4ade80", "#c084fc", "#fb923c"], h = [];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * 110;
    h.push('<i style="--dx:' + Math.round(Math.cos(a) * d) + 'px;--dy:' + Math.round(Math.sin(a) * d - 40) +
           'px;--rot:' + Math.round(Math.random() * 720 - 360) + 'deg;--c:' + cols[i % cols.length] +
           ';animation-delay:' + Math.round(Math.random() * 120) + 'ms"></i>');
  }
  return h.join("");
}

function playUnlock(info) {
  return new Promise(resolve => {
    const box = $("unlock"), card = $("ulCard"), chip = $("ulRarity");
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tier = tierOf(info.kind), label = petLabel(info.kind);
    $("ulWho").textContent = info.title ? info.title : info.kind === C.MYSTERY_KIND ? "A dragon chose " + info.name : info.name + " reached the goal";
    $("ulName").innerHTML = "";
    $("ulBurst").innerHTML = "";
    $("ulQ").hidden = false;
    $("ulPet").getContext("2d").clearRect(0, 0, 9999, 9999);
    card.className = "ul-card spinning";
    box.hidden = false;

    let done = false, hold = 0;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(hold);
      card.classList.add("leaving");
      setTimeout(() => { box.hidden = true; resolve(); }, 320);
    };
    card.onclick = finish;

    const spins = reduce ? [] : C.REVEAL_SPIN, target = tier === "rm" || tier === "rh" ? 4 : petBinIndex(info.kind);
    let i = 0;
    const flash = () => {
      if (done) return;
      if (i < spins.length) {
        const b = ((target - (spins.length - i)) % C.PET_BINS.length + C.PET_BINS.length) % C.PET_BINS.length;
        chip.className = "ul-rarity r" + b;
        chip.textContent = C.PET_BINS[b].name;
        setTimeout(flash, spins[i++]);
        return;
      }
      chip.className = "ul-rarity " + tier;
      chip.textContent = rarityLabel(info.kind);
      $("ulQ").hidden = true;
      drawRevealPet(info);
      $("ulName").innerHTML = isReward(info.kind)
        ? 'All ' + C.PET_COUNT + (rewardPen(info.kind) > 1 ? ' of the second pen' : '') + ' found. The pen ' +
          C.PEN_REWARDS[rewardPen(info.kind)].verb + ' the <b>' + esc(label) + '</b>'
        : info.kind === C.MYSTERY_KIND
          ? '<b>' + esc(label) + '</b><small>It chose you, and brought its hoard.</small>'
          : info.fresh ? '<span class="ul-new">New</span> <b>' + esc(label) + '</b>'
                       : 'Another <b>' + esc(label) + '</b>';
      card.className = "ul-card revealed " + tier + (info.fresh ? " fresh" : "");
      if (info.fresh && !reduce) $("ulBurst").innerHTML = confetti(30);
      hold = setTimeout(finish, C.REVEAL_HOLD_MS);
    };
    flash();
  });
}

/* ---- overlays ----------------------------------------------------------- */
export function showReport(title, sub, html) {
  $("reportTitle").innerHTML = esc(title) + (sub ? '<span class="sub">' + esc(sub) + '</span>' : '');
  $("reportBody").innerHTML = html;
  $("report").hidden = false;
  $("report").querySelector(".report-x").focus();
}
export function closeOverlays() { $("report").hidden = true; }

const rRow = (label, value, cls) => '<tr><td class="k">' + esc(label) + '</td><td class="' + (cls || "wrap") + '">' + value + '</td></tr>';

/* Day by day, exactly what the streak walks saw. Away days are skipped here too,
   the same as in the live count. */
export function auditStreak(name) {
  const p = findParticipant(name);
  if (!p) return;
  const sk = streaks(p), dup = duplicateNames(), h = [], idle = currentIdleMax(), tieRule = C.STREAK_TIE_RULE;
  let wins = 0, goals = 0, winIdle = 0, goalIdle = 0, winStop = "", goalStop = "", winLive = true, goalLive = true;
  h.push('<h4>Streaks now</h4><table class="rt">');
  h.push(rRow("Win streak", '<span class="pill' + (sk.win ? ' good' : '') + '">' + sk.win + '</span>'));
  h.push(rRow("Goal streak", '<span class="pill' + (sk.goal ? ' good' : '') + '">' + sk.goal + '</span>'));
  h.push(rRow("Today's goal", fmt(currentGoalFor(p)) + ' oz &nbsp;<span class="dim">cap ' + fmt(capFor(p, todayKey())) + ' oz</span>'));
  h.push('</table>');
  if (dup.length) {
    h.push('<h4>Warning</h4><table class="rt">' + rRow("Duplicate names", '<span class="bad">' + esc(dup.join(", ")) +
           '</span> &mdash; two files share a name, so their water is pooled for streaks but split in History.') + '</table>');
  }
  const goalMet = d => { const rec = dayRec(d); return metGoal(rec ? (rec.by[p.name] || 0) : 0, personalGoal(p, d)); };
  if (goalMet(todayKey())) {
    goals = 1;
    h.push('<h4>Today</h4><table class="rt">' + rRow("Goal", '<span class="ok">already met today &mdash; counted</span>') + '</table>');
  }
  h.push('<h4>Day by day <span class="note">newest first &middot; a win only counts once the day ends</span></h4>');
  h.push('<table class="rt"><tr><th>Date</th><th class="n">Oz</th><th class="n">Goal</th><th class="n">Score</th>' +
         '<th class="n">Best</th><th>Led by</th><th>Win</th><th>Goal</th></tr>');
  const d = new Date();
  d.setDate(d.getDate() - 1);
  for (let guard = 0; guard < 60 && (winLive || goalLive); guard++, d.setDate(d.getDate() - 1)) {
    const key = dateKey(d);
    if (p.created && key < p.created) {
      if (winLive) winStop = "joined " + p.created;
      if (goalLive) goalStop = "joined " + p.created;
      break;
    }
    if (isAway(p, key)) {
      h.push('<tr><td>' + key.slice(5) + '</td><td colspan="7" class="dim">away &mdash; skipped</td></tr>');
      continue;
    }
    const rec = dayRec(key), mine = rec ? (rec.by[p.name] || 0) : 0, goal = personalGoal(p, key);
    const score = Math.round(dayScoreFor(mine, p, key) * 100), leaders = rec ? dayLeaders(key) : [], res = dayResult(p, key);
    let wCell, gCell, rowCls = "";
    if (!winLive) wCell = '<span class="dim">&middot;</span>';
    else if (wonDay(p, key)) { wins++; winIdle = 0; wCell = '<span class="ok">' + (res === "tie" ? "tie &rarr; " : "") + 'won ' + wins + '</span>'; }
    else if (tieRule === "hold" && res === "tie") { winIdle = 0; wCell = '<span class="dim">tie, held</span>'; }
    else if (C.STREAK_SKIP_IDLE_DAYS && satOut(p, key)) {
      winIdle++;
      if (winIdle > idle) { wCell = '<span class="bad">away too long</span>'; winStop = "idle more than " + idle + " days"; winLive = false; rowCls = "stop"; }
      else wCell = '<span class="dim">sat out ' + winIdle + '/' + idle + '</span>';
    } else { wCell = '<span class="bad">' + (res === "tie" ? "tie, ends" : "lost, ends") + '</span>'; winStop = (res === "tie" ? "tied " : "beaten ") + key; winLive = false; rowCls = "stop"; }
    if (!goalLive) gCell = '<span class="dim">&middot;</span>';
    else if (mine > 0 && metGoal(mine, goal)) { goals++; goalIdle = 0; gCell = '<span class="ok">met ' + goals + '</span>'; }
    else if (C.STREAK_SKIP_IDLE_DAYS && satOut(p, key)) {
      goalIdle++;
      if (goalIdle > idle) { gCell = '<span class="bad">away too long</span>'; goalStop = "idle more than " + idle + " days"; goalLive = false; rowCls = "stop"; }
      else gCell = '<span class="dim">sat out ' + goalIdle + '/' + idle + '</span>';
    } else { gCell = '<span class="bad">short, ends</span>'; goalStop = "missed " + key; goalLive = false; rowCls = "stop"; }
    h.push('<tr' + (rowCls ? ' class="stop"' : '') + '><td>' + key.slice(5) + '</td>' +
           '<td class="n">' + (mine > 0 ? fmt(mine) : '<span class="dim">&ndash;</span>') + '</td><td class="n">' + fmt(goal) + '</td>' +
           '<td class="n">' + (mine > 0 ? score + '%' : '<span class="dim">&ndash;</span>') + '</td>' +
           '<td class="n">' + (rec ? Math.round(rec.max * 100) + '%' : '<span class="dim">&ndash;</span>') + '</td>' +
           '<td>' + (leaders.length ? esc(leaders.join(", ")) : '<span class="dim">&ndash;</span>') + '</td>' +
           '<td>' + wCell + '</td><td>' + gCell + '</td></tr>');
  }
  h.push('</table><div class="report-foot">Win streak ' + wins + (winStop ? ' &mdash; stopped: ' + esc(winStop) : '') +
         '<br>Goal streak ' + goals + (goalStop ? ' &mdash; stopped: ' + esc(goalStop) : '') +
         '<br>Ties: ' + (tieRule === "win" ? "everyone tied is credited the win" : tieRule === "hold" ? "a tie neither extends nor ends it" : "a tie ends the streak") +
         '. Up to ' + idle + ' idle days in a row are skipped; days away are not counted at all.</div>');
  showReport("Streak audit", p.name, h.join(""));
}

export function showDiag() {
  const probs = [], t = goalTunables(), L = legacyFlat(), key = todayKey(), h = [];
  if (duplicateNames().length) probs.push("duplicate names: " + duplicateNames().join(", "));
  if (S.htaWriters.length) probs.push(S.htaWriters.length + " file(s) last written by an old HTA");
  if (S.loadFailed) probs.push(S.loadFailed + " unreadable file(s)");
  if (G.stats.errors) probs.push(G.stats.errors + " animation error(s)");
  if (diag.lastError) probs.push("last error: " + diag.lastError);

  h.push('<h4>Health</h4><table class="rt">');
  h.push(rRow("Status", probs.length ? '<span class="bad">' + esc(probs.join(" · ")) + '</span>' : '<span class="ok">all clear</span>'));
  h.push(rRow("Build", esc(C.REV) + ' <span class="dim">&middot; writes as "' + esc(C.APP_VERSION) + '", format ' + C.FORMAT_REV + '</span>'));
  if (cloud) {
    const cd = cloud.cdiag;
    h.push(rRow("Data", 'cloud <span class="dim">&middot; ' + esc(cd.url) + ' &middot; ' + esc(cd.rev) + '</span>'));
    h.push(rRow("Socket", (cd.state === "live" ? '<span class="ok">live</span>' : '<span class="bad">' + esc(cd.state) + '</span> <span class="dim">(polling)</span>') +
                ' <span class="dim">&middot; change ' + cd.seq + ' &middot; signed in ' + esc(cd.since) + '</span>'));
  } else h.push(rRow("Data folder", esc(dir ? dir.name : "(none)")));
  for (const e of S.htaLog.slice(-8).reverse()) {
    h.push(rRow("Old HTA write", '<span class="bad">' + esc(e.file) + '</span> by ' + esc(e.user) + ' (' + esc(e.ver) + ') at ' + esc(String(e.at).replace("T", " ")) +
                ' <span class="dim">&middot; seen ' + esc(String(e.seen || "").replace("T", " ")) + (e.by ? ' by ' + esc(e.by) : '') + '</span>'));
  }
  h.push(rRow("Files", S.participants.length + ' loaded' + (S.loadRecovered ? ' &middot; <span class="bad">' + S.loadRecovered + ' recovered</span>' : '')));
  h.push('</table>');

  h.push('<h4>People <span class="note">goal and cap are for today</span></h4><table class="rt"><tr><th>Name</th>' +
         '<th class="n">Goal</th><th class="n">Cap</th><th class="n">Today</th><th class="n">Pets</th><th>Wearing</th><th></th></tr>');
  for (const p of S.participants) {
    h.push('<tr><td>' + esc(p.name) + '</td><td class="n">' + fmt(currentGoalFor(p)) + '</td><td class="n">' + fmt(capFor(p, key)) +
           '</td><td class="n">' + fmt(totalOn(p, key)) + '</td><td class="n">' + pensOf(p).map(x => penAlive(p, x) + '/' + C.PET_COUNT).join(' + ') +
           (gravesOf(p) ? ' <span class="dim">+' + gravesOf(p) + '&dagger;</span>' : '') + '</td><td>' + esc(petName(petKindFor(p))) + '</td><td>' +
           (goalForDate(p, key) === null ? '<span class="pill">default goal</span> ' : '') +
           (p.petRollDay === key ? '<span class="pill good">rolled</span> ' : '') +
           (!isActive(p) ? '<span class="pill">away</span>' : '') + '</td></tr>');
  }
  h.push('</table>');

  h.push('<h4>Goals</h4><table class="rt">');
  h.push(rRow("How goals are set", Math.round(t.factor * 100) + '% of the average of the last ' + t.window + ' days, ending yesterday'));
  h.push(rRow("Ignored", 'days under ' + t.minOz + ' oz' + (t.dropTop ? ', and the single best day' : '')));
  h.push(rRow("Needs", 'at least ' + t.minDays + ' qualifying days, otherwise the default'));
  h.push(rRow("Default", fmt(currentGoal()) + ' oz'));
  h.push(rRow("Cap", 'twice the goal &mdash; reaching it wins outright, passing it drowns a pet'));
  h.push(rRow("History", L.until ? 'frozen per day; on or before ' + esc(L.until) + ' judged at the flat ' + fmt(L.goal) + ' oz' : 'frozen per day once each day ends'));
  h.push(rRow("Yearly target", fmt(currentAnnualGoal()) + ' oz a person'));
  h.push('</table>');

  h.push('<h4>Winning and streaks</h4><table class="rt">');
  h.push(rRow("Score", 'total &divide; your own goal; everyone at their cap ties for the win'));
  h.push(rRow("Crown", 'the leader, once their goal is met &mdash; a jester until then'));
  h.push(rRow("Ties", C.STREAK_TIE_RULE === "win" ? 'everyone tied is credited the win' : C.STREAK_TIE_RULE === "hold" ? 'a tie neither extends nor ends a streak' : 'a tie ends the streak'));
  h.push(rRow("Idle days", 'up to ' + currentIdleMax() + ' in a row are skipped'));
  h.push('</table>');

  const tw = C.PET_BINS.reduce((a, b) => a + b.weight, 0);
  h.push('<h4>Pets</h4><table class="rt">');
  h.push(rRow("Pen", C.PET_COUNT + ' species &middot; one roll a day at goal, pre-decided per person'));
  h.push(rRow("Odds", C.PET_BINS.map(b => esc(b.name) + ' ' + (Math.round(b.weight / tw * 1000) / 10) + '%').join(' &middot; ')));
  h.push(rRow("Extras", 'a reward for accounting for all ' + C.PET_COUNT + ', and something rarer that is not in the pen'));
  h.push('</table>');

  h.push('<h4>Connection <span class="note">for troubleshooting</span></h4><table class="rt">');
  h.push(rRow("Browser", esc(navigator.userAgent)));
  h.push(rRow("Origin", esc(location.origin) + (window.isSecureContext ? '' : ' <span class="bad">not a secure context</span>')));
  h.push(rRow("Folder API", typeof window.showDirectoryPicker === "function" ? '<span class="ok">available</span>' : '<span class="bad">missing &mdash; use Chrome or Edge</span>'));
  if (!cloud) h.push(rRow("Permission", esc(diag.permission || "(not checked)")));
  h.push(rRow("Signed in as", esc(S.me || "(not set)") + (S.mine ? ' &middot; glass: ' + esc(S.mine) : '') +
              (cloud ? ' <span class="dim">&middot; access code' + (cloud.isAdmin() ? ', admin' : '') + (cloud.canArt() && !cloud.isAdmin() ? ', pet art' : '') + '</span>' : '')));
  if (cloud) {
    const cd = cloud.cdiag;
    h.push(rRow("Writes", cd.writes + ' this session &middot; ' + cd.conflicts + ' merged again after a clash &middot; ' + cd.calls + ' calls' +
                (cd.lastError ? ' &middot; <span class="bad">last: ' + esc(cd.lastError) + '</span>' : '')));
    h.push(rRow("Backup", 'taken by the cloud each evening' + (cd.lastBackup ? ' &middot; last ' + esc(cd.lastBackup) : '')));
  } else {
    h.push(rRow("Writes", diag.writes + ' this session' + (diag.lockSteals ? ' &middot; ' + diag.lockSteals + ' stale lock(s) cleared' : '')));
    h.push(rRow("Backup", diag.lastBackup ? esc(C.BACKUP_SUBDIR + '/' + diag.lastBackup) + ' <span class="dim">&middot; ' + C.BACKUP_KEEP_DAYS + ' days kept</span>'
                                          : '<span class="bad">none yet this session</span>'));
  }
  h.push(rRow("Drawn pets", Object.keys(petDefs).length + Object.keys(petHats).length ? esc([...Object.keys(petDefs).map(k => C.PET_NAMES[k]), ...Object.keys(petHats)].join(", ")) + (petSource.from === "folder" ? '' : ' <span class="dim">from pets/pets.json</span>')
                                                       : '<span class="dim">none &middot; all built-in</span>') +
    (petSource.from === "folder" ? ' <span class="bad">from this folder&rsquo;s ' + esc(C.FOLDER_PETS_FILE) + ' (test art)</span>' : ''));
  h.push(rRow("Layout", G.dims.cols + ' per row &middot; ' + G.dims.card + 'px cards &middot; ' + G.dims.gw + '&times;' + G.dims.gh + 'px glasses'));
  h.push(rRow("Animation", G.stats.fps + ' fps &middot; ' + G.bubbleCount() + ' bubbles' +
              (G.stats.errors ? ' &middot; <span class="bad">' + G.stats.errors + ' errors, last: ' + esc(G.stats.lastError) + '</span>' : '')));
  h.push('</table>');
  if (diag.trail.length) h.push('<h4>Trail</h4><pre class="trail">' + esc(diag.trail.join("\n")) + '</pre>');
  showReport("Diagnostics", C.REV, h.join(""));
}

/* ---- settings panel ----------------------------------------------------- */
export function fillSettings() {
  $("titleVal").value = S.settings.title || "";
  $("taglineVal").value = S.settings.tagline || "";
  $("goalVal").value = currentGoal();
  $("annualVal").value = currentAnnualGoal();
  $("startVal").value = challengeStart();
  $("idleVal").value = currentIdleMax();
  renderEvents();
  renderHats();
  renderPrices();
  renderRoster();
}

/* Settings > Events: one row per themed holiday, its days as MM-DD (blank = the default). */
function renderEvents() {
  const now = holidayOn();
  $("eventList").innerHTML = EVENTS.map(h => {
    const r = eventRange(h), d = eventDefault(h), own = S.settings.events && S.settings.events[h.theme];
    return '<div class="ev-row" data-ev="' + esc(h.theme) + '">' +
      '<label class="ev-on"><input type="checkbox"' + (r.on ? ' checked' : '') + '> ' + esc(h.name) +
      (now === h ? ' <span class="ev-now">on now</span>' : '') + '</label>' +
      '<input class="txt md" type="text" maxlength="5" spellcheck="false" data-k="from" placeholder="' + d.from + '" value="' + (own ? esc(r.from) : '') + '" aria-label="' + esc(h.name) + ' from (MM-DD)">' +
      '<span class="unit">to</span>' +
      '<input class="txt md" type="text" maxlength="5" spellcheck="false" data-k="to" placeholder="' + d.to + '" value="' + (own ? esc(r.to) : '') + '" aria-label="' + esc(h.name) + ' to (MM-DD)"></div>';
  }).join("");
}

/* Settings > Shop prices: one box per price, blank = the usual price. */
export function renderPrices() {
  const own = cleanPrices(S.settings.prices), h = [];
  let group = "";
  for (const p of priceList()) {
    if (p.group !== group) { group = p.group; h.push('<div class="price-h">' + esc(group) + '</div>'); }
    h.push('<label class="price-row' + (own[p.key] ? ' changed' : '') + '" title="' + esc(p.name) + ' &middot; usually ' + p.base + ' ' + p.unit + '"><span>' + esc(p.name) + '</span>' +
           '<input class="txt" type="text" inputmode="numeric" maxlength="3" data-price="' + esc(p.key) + '" placeholder="' + p.base + '" value="' + (own[p.key] ?? '') + '"' +
           ' aria-label="' + esc(p.name) + ' price in ' + p.unit + '"></label>');
  }
  $("priceList").innerHTML = h.join("");
}

/* Settings > Personal hats: who has been given one. */
function renderHats() {
  const mine = S.settings.hats || {};
  $("hatList").innerHTML = S.participants.length ? S.participants.map(p =>
    '<div class="ev-row hat-row" data-name="' + ja(p.name) + '"><span><i class="dot" style="background:' + p.color + '"></i>' + esc(p.name) + '</span>' +
    '<select class="txt" aria-label="Hat for ' + esc(p.name) + '"><option value="">No hat</option>' +
    C.PERSONAL_HATS.map(h => '<option value="' + h.key + '"' + (mine[p.name] === h.key ? ' selected' : '') + '>' + esc(h.name) + '</option>').join("") +
    '</select></div>').join("") : '<p class="dim">Nobody on the roster yet.</p>';
}

export function renderRoster() {
  const h = S.participants.map(p => {
    const away = !isActive(p);
    return '<div class="roster-row' + (away ? ' away' : '') + '" data-name="' + ja(p.name) + '">' +
      '<i class="dot" style="background:' + p.color + '"></i><span class="rn">' + esc(p.name) + '</span>' +
      '<span class="rs">' + (away ? 'away since ' + esc(openAwaySince(p)) : 'playing') + '</span>' +
      (ui.admin || p.name === S.mine ? '<button type="button" class="btn small" data-act="away" data-away="' + (away ? "0" : "1") + '">' + (away ? 'Back' : 'Away') + '</button>' : '') + '</div>';
  });
  $("rosterList").innerHTML = h.length ? h.join("") : '<p class="hint">Nobody on the roster yet.</p>';
  const away = S.participants.filter(p => !isActive(p)).length;
  $("rosterCount").textContent = S.participants.length + (away ? " · " + away + " away" : "");
}
