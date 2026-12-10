/* Pet Studio: draw the Water Challenge pets as vector shapes with colour roles and
   save them to tools/water-challenge/pets/pets.json, which the page loads at start.
   Pets not saved there keep their built-in drawing. Work in progress is kept in this
   browser (IndexedDB) until it is saved. Reference images are never exported. */

import * as C from "../js/config.js";
import { defs, hats, HAT_KEYS, HOLIDAY_KEYS, PERSONAL_KEYS, SHOP_HAT_KEYS, CUP_KEYS, FX_KEYS, colourOf, PET_DEFS_FORMAT, fxSpot, medalSpot, drawShapes, ZONES, zoneOf,
         bodySpan, depthShare, opacityOf, ZONE_LABELS } from "../js/petdefs.js";
import { COSMETICS, decorLive } from "../js/cosmetics.js";
import { CUP_PLACE, CUP_H } from "../js/styleart.js";
import { drawPortrait, critterCrown, drawHeadstone, drawCoin, drawMedal, hatClock } from "../js/art.js";
import { HAT_MOTION } from "../js/propart.js";
import { importAll, importHat, basePalette } from "./importer.js";
import { Editor, TOOL_HINTS } from "./editor.js";
import { Preview } from "./preview.js";
import * as G from "./geom.js";
import { CloudDir, hello } from "../js/cloud.js";
import { kvGet } from "../js/store.js";

const REV = "studio 1.23.0";
/* parts are dragged while they move: measure their pivots every frame (art.js, cosmetics.js) */
hatClock.live = true; decorLive.on = true;
const PETS_URL = "../pets/pets.json";
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const KEY_OK = /^[A-Za-z][A-Za-z0-9_-]{0,15}$/;

/* ---- state ------------------------------------------------------------------ */
const W = {
  builtin: {},            /* kind -> imported built-in pet (never edited) */
  pets: {},               /* kind -> { def, edited } */
  kind: 0, pose: "swim", sel: new Set(), tab: "shape",
  hue: 205, dead: false, water: true, crown: false, fx: false, medal: false, snap: false, play: false,
  tool: "select", brush: 0.07, lastFill: "body", lastStroke: "dark",
  refs: {},               /* kind -> { swim: ref, portrait: ref }; ref = { src, x, y, w, op } */
  hist: {}, pending: null, clip: null,
  dirty: false, savedAt: "", dirHandle: null, refDrag: false,
  target: null,           /* { file, data }: what Save writes in dirHandle */
  base: {},               /* item -> its drawing in the file as last read or written (canon JSON) */
  baseSig: null,          /* that file's lastModified:size, to spot someone else's save */
  touched: new Set(),     /* items drawn or changed here since then (never set by a bulk load) */
  tryOn: 0,               /* the pet shown under a hat while it is edited */
  openGroups: new Set()   /* groups shown open in the shapes list (folded by default) */
};

/* Items are pet kinds and the hats and props ("crown", "jester", "grave", "coin"). A hat or
   prop has one drawing; only the hats are worn, and only the headstone takes a pet's hue. */
const HAT_NAMES = { crown: "Crown", jester: "Jester hat", grave: "Headstone", coin: "Token coin", medal: "Day-win medal",
                    santa: "Santa hat", elf: "Elf hat", witch: "Witch hat", pumpkin: "Pumpkin hat",
                    partyGold: "Party hat (gold)", partyStripe: "Party hat (stripes)",
                    dropCrown: "Droplet crown", splashHat: "Splash hat" };
/* holiday hat key -> { holiday, role } from config */
const HOLIDAY_OF = Object.fromEntries(C.HOLIDAY_HATS.flatMap(h => [[h.crown, { h, role: "crown" }], [h.jester, { h, role: "jester" }]]));
const isHat = k => HAT_KEYS.includes(k);
const wears = k => k === "crown" || k === "jester" || HOLIDAY_KEYS.includes(k) || PERSONAL_KEYS.includes(k) || SHOP_HAT_KEYS.includes(k);
const isCup = k => CUP_KEYS.includes(k), isFx = k => FX_KEYS.includes(k);
/* Something to play on the canvas (rev studio 1.23.0): an effect, a cup item that moves, a hat with moving parts. */
function canPlay(k) {
  if (isFx(k)) return true;
  if (isCup(k)) { const pl = CUP_PLACE[k.slice(6)] || {}; return !!(pl.wobble || pl.spin || pl.bob || pl.tilt); }
  return isHat(k) && !!HAT_MOTION[k];
}
const hued = k => !isHat(k) || k === "grave" || isFx(k);
for (const h of C.PERSONAL_HATS) HAT_NAMES[h.key] = h.name;
for (const k of SHOP_HAT_KEYS) HAT_NAMES[k] = COSMETICS[k].name;
for (const k of CUP_KEYS) HAT_NAMES[k] = COSMETICS[k].name;
for (const k of FX_KEYS) HAT_NAMES[k] = { "effect:sparkles": "Sparkle", "effect:hearts": "Heart", "effect:notes": "Music note",
                                          "effect:stars": "Orbiting star", "effect:rain": "Rain cloud" }[k];
/* Moving parts (studio 1.22.0): the groups the page moves, by item. The page finds them by group name,
   so the studio keeps those names when shapes are grouped again, and warns before one is lost. */
const MOTION = k => HAT_MOTION[k] || (k === "decor:sub" ? { tilt: { type: "tilt" } } : null);
const PART_NAMES = { prop: "Propeller", fish: "Fish", bub: "Bubble", flame: "Flame", bopL: "Left bopper", bopR: "Right bopper",
                     f1: "Flower 1", f2: "Flower 2", f3: "Flower 3", tw1: "Star 1", tw2: "Star 2", tw3: "Star 3", duck: "Duck",
                     tassel: "Tassel", tilt: "Submarine", stick: "Handle", tail: "Tail" };
const VERBS = { flip: "spins", sway: "sways", bob: "bobs", flicker: "flickers", swim: "swims", rise: "rises", twinkle: "twinkles", tilt: "rocks" };
const moving = (k, g) => { const m = MOTION(k); return !!(g && m && m[g]); };
const partLabel = (k, g) => (PART_NAMES[g] || g) + ' <span class="mv">' + (VERBS[MOTION(k)[g].type] || "moves") + '</span>';
const CUP_AT = { bottom: "the middle of the glass bottom", rim: "the middle of the rim", surface: "the water surface" };
/* The inside of the glass around a cup item's origin, in widths (surface items: water at 60%). */
function cupFrame(k) {
  const pl = CUP_PLACE[k.slice(6)] || { at: "bottom" };
  if (pl.at === "rim") return { x0: -0.5, x1: 0.5, y0: 0, y1: CUP_H };
  if (pl.at === "surface") return { x0: -pl.x, x1: 1 - pl.x, y0: -0.4 * CUP_H - (pl.dy || 0), y1: 0.6 * CUP_H - (pl.dy || 0) };
  return { x0: -0.5, x1: 0.5, y0: -CUP_H, y1: 0 };
}
const ITEMS = () => [...Array(C.PET_MAX).keys(), ...HAT_KEYS];
function baseName(k) { return isHat(k) ? HAT_NAMES[k] : C.PET_BASE_NAMES[k]; }
function itemName(k) { return isHat(k) ? HAT_NAMES[k] : C.PET_NAMES[k]; }
/* behind: a cup item the glass outline is drawn over (kept only for cup items, only when true). */
function hatDef(h) { return Object.assign({ name: "", crown: [0, 0], pal: h.pal, swim: h.shapes, portrait: null }, h.behind === true ? { behind: true } : {}); }
function resetItems() {
  for (const k of ITEMS()) W.pets[k] = { def: G.clone(W.builtin[k]), edited: false };
}
function rarityOf(k) {
  if (HOLIDAY_OF[k]) return { name: HOLIDAY_OF[k].h.name + ", " + (HOLIDAY_OF[k].role === "crown" ? "goal met" : "under goal"), i: 0 };
  if (isCup(k)) return { name: "Style shop, cup", i: 0 };
  if (isFx(k)) return { name: "Style shop, effect", i: 0 };
  if (SHOP_HAT_KEYS.includes(k)) return { name: "Hat shop", i: 0 };
  if (PERSONAL_KEYS.includes(k)) return { name: "Personal hat", i: 0 };
  if (isHat(k)) return { name: { crown: "leader, goal met", jester: "leader, under goal", grave: "a drowned pet", coin: "tokens", medal: "yesterday's winner" }[k], i: 0 };
  if (k === C.HOMUNCULUS_KIND) return { name: "Full-pen reward", i: 5 };
  if (k === C.AUTOMATON_KIND) return { name: "Full-pen reward · second pen", i: 5 };
  if (k === C.MYSTERY_KIND) return { name: "Secret", i: 6 };
  const pen = k >= C.PEN3_FIRST ? 3 : k >= C.PEN2_FIRST ? 2 : 1, base = k - C.PEN_STARTS[pen];
  const b = C.PET_BINS.findIndex(x => x.kinds.includes(base));
  return { name: (b >= 0 ? C.PET_BINS[b].name : "?") + (pen > 1 ? " · " + C.PEN_LABELS[pen].toLowerCase() : ""), i: b };
}
function iconHue(k) { let h = 0; const n = baseName(k) + k; for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) % 360; return h; }

/* ---- what the editor and preview see --------------------------------------- */
const app = {
  get kind() { return W.kind; },
  get def() { return W.pets[W.kind] && W.pets[W.kind].def; },
  get shapes() { const d = this.def; return !d ? null : W.pose === "portrait" ? d.portrait : d.swim; },
  get ghost() { const d = this.def; return d && W.pose === "portrait" && !d.portrait ? d.swim : null; },
  get isHat() { return isHat(W.kind); },
  get tryOn() { const p = (wears(W.kind) || W.kind === "medal") && W.pets[W.tryOn]; return p ? { def: p.def, kind: W.tryOn, medal: W.kind === "medal" } : null; },
  get isProp() { return isHat(W.kind) && !wears(W.kind); },
  get origin() {
    if (isCup(W.kind)) return { bottom: "glass bottom", rim: "rim", surface: "water surface" }[(CUP_PLACE[W.kind.slice(6)] || {}).at] || "glass bottom";
    if (isFx(W.kind)) return "centre";
    return { grave: "ground", coin: "centre", medal: "medal spot" }[W.kind] || "crown spot";
  },
  get cupFrame() { return isCup(W.kind) ? cupFrame(W.kind) : null; },
  get pose() { return W.pose; },
  get sel() { return W.sel; },
  get tool() { return W.tool; },
  get hue() { return W.hue; },
  get dead() { return W.dead; },
  get water() { return W.water; },
  get crown() { return W.crown && !isHat(W.kind); },
  get fx() { return W.fx && !isHat(W.kind); },
  get medal() { return W.medal && !isHat(W.kind); },
  get range() { const d = this.def; return d && d.range !== undefined ? d.range : 1; },
  get snap() { return W.snap; },
  get playing() { return W.play && canPlay(W.kind); },
  get pins() { const d = this.def; return d && !isHat(W.kind) ? pinsOf(d) : null; },
  get brush() { return W.brush; },
  get lastFill() { return this.def && this.def.pal[W.lastFill] ? W.lastFill : firstKey(); },
  get lastStroke() { return this.def && this.def.pal[W.lastStroke] ? W.lastStroke : firstKey(); },
  get ref() { const r = W.refs[W.kind]; return r && r[W.pose]; },
  get refDrag() { return W.refDrag; },
  begin, commit, cancel, live, add, groupOf,
  selChanged() { renderPanels(); editor.redraw(); },
  coords(w) { $("coords").textContent = w ? "x " + w[0].toFixed(3) + "  y " + w[1].toFixed(3) + " r  ·  " + Math.round(editor.view.z) + " px/r" : ""; },
  toast
};
function firstKey() { return Object.keys(app.def ? app.def.pal : { body: 1 })[0]; }

/* ---- history: snapshots of the current pet ----------------------------------- */
const snap = () => JSON.stringify(W.pets[W.kind]);
function hist() { return W.hist[W.kind] || (W.hist[W.kind] = { u: [], r: [] }); }
function begin() { if (W.pending === null) W.pending = snap(); }
function cancel() { W.pending = null; }
function commit() {
  if (W.pending === null) return;
  followPins();
  const before = W.pending;
  W.pending = null;
  if (before === snap()) { renderPanels(); return; }
  const h = hist();
  h.u.push(before); if (h.u.length > 200) h.u.shift();
  h.r.length = 0;
  W.pets[W.kind].edited = true;
  changed();
}
/* A change made in one step. */
function change(fn) { begin(); fn(); commit(); }
/* Mid-drag: draw, but no history or panels yet. */
function live() { followPins(); syncDefs(); editor.redraw(); }

/* ---- spots locked to a shape (rev studio 1.23.0, user 2026-12-10) ------------------------------
   The shape holds the lock: pin = ["crown", "fx", "medal"] (the page ignores it, as it does g).
   When that shape moves, turns, scales or flips in an edit, the spot goes with it: the move is fitted
   from the shape's old points to its new ones (shift, turn, size, mirror) and applied to the spot;
   the crown and medal tilt turn with it. A spot dragged on its own stays where it is put. */
const SPOT_NAMES = { crown: "Crown", fx: "Effect", medal: "Medal" };
const SPOTS = {
  crown: { at: d => d.crown, set: (d, p) => { d.crown = p; }, rot: "crownRot" },
  fx: { at: d => fxSpot(d), set: (d, p) => { d.fx = p; } },
  medal: { at: d => medalSpot(d), set: (d, p) => { d.medal = p; }, rot: "medalRot" }
};
const lockable = s => s && (s.t === "ell" || s.t === "path");
const pinIndex = (list, spot) => (list || []).findIndex(s => Array.isArray(s.pin) && s.pin.includes(spot));
function pinsOf(d) { const o = {}; for (const k in SPOTS) o[k] = pinIndex(d.swim, k); return o; }
function shapePts(s) {
  if (s.t === "ell") {
    const c = Math.cos(s.rot || 0), n = Math.sin(s.rot || 0);
    return [[s.x, s.y], [s.x + s.rx * c, s.y + s.rx * n], [s.x - s.ry * n, s.y + s.ry * c]];
  }
  const out = [];
  for (const c of s.d || []) for (let i = 1; i + 1 < c.length; i += 2) out.push([c[i], c[i + 1]]);
  return out;
}
/* The move that takes shape a to shape b: p -> mb + k R (p - ma), x mirrored first when flip. */
function fitMove(a, b) {
  const A = shapePts(a), B = shapePts(b);
  const mid = P => { const xs = P.map(p => p[0]), ys = P.map(p => p[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; };
  if (!A.length || !B.length) return { map: p => p, deg: 0, flip: false };
  if (A.length !== B.length || A.length < 2) {                 /* points added or taken away: just the shift */
    const ma = mid(A), mb = mid(B);
    return { map: p => [p[0] + mb[0] - ma[0], p[1] + mb[1] - ma[1]], deg: 0, flip: false };
  }
  const mean = P => P.reduce((m, p) => [m[0] + p[0] / P.length, m[1] + p[1] / P.length], [0, 0]);
  const ma = mean(A), mb = mean(B);
  let aa = 0;
  for (const p of A) aa += (p[0] - ma[0]) ** 2 + (p[1] - ma[1]) ** 2;
  if (aa < 1e-12) return { map: p => [p[0] + mb[0] - ma[0], p[1] + mb[1] - ma[1]], deg: 0, flip: false };
  const fit = flip => {
    let sx = 0, sy = 0;
    A.forEach((p, i) => {
      const ax = (flip ? -1 : 1) * (p[0] - ma[0]), ay = p[1] - ma[1], bx = B[i][0] - mb[0], by = B[i][1] - mb[1];
      sx += ax * bx + ay * by; sy += ax * by - ay * bx;
    });
    return { flip, th: Math.atan2(sy, sx), k: Math.hypot(sx, sy) / aa, score: Math.hypot(sx, sy) };
  };
  const f0 = fit(false), f1 = fit(true), f = f1.score > f0.score + 1e-9 ? f1 : f0;
  const c = Math.cos(f.th) * f.k, n = Math.sin(f.th) * f.k;
  return {
    map: p => { const x = (f.flip ? -1 : 1) * (p[0] - ma[0]), y = p[1] - ma[1]; return [mb[0] + c * x - n * y, mb[1] + n * x + c * y]; },
    deg: f.th * 180 / Math.PI, flip: f.flip
  };
}
let pinBase = { s: null, def: null };
function followPins() {
  if (W.pending === null || isHat(W.kind) || !app.def) return;
  if (pinBase.s !== W.pending) pinBase = { s: W.pending, def: JSON.parse(W.pending).def };
  const was = pinBase.def, d = app.def;
  for (const [spot, sp] of Object.entries(SPOTS)) {
    const i = pinIndex(d.swim, spot), j = pinIndex(was.swim, spot);
    if (i < 0 || j < 0) continue;
    const a = was.swim[j], b = d.swim[i];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;       /* the shape did not move */
    const m = fitMove(a, b);
    sp.set(d, m.map(sp.at(was)).map(G.R5));
    if (sp.rot) {
      const r0 = Number(was[sp.rot]) || 0;
      let r = (m.flip ? -r0 : r0) + m.deg;
      r = ((r + 540) % 360) - 180;
      if (Math.abs(r) > 1e-6) d[sp.rot] = Math.round(r * 10) / 10; else delete d[sp.rot];
    }
  }
}
/* Lock a spot to shape i of the swim drawing (-1 = free). An auto effect or medal spot is fixed first. */
function lockSpot(spot, i) {
  change(() => {
    const d = app.def;
    for (const s of d.swim) if (Array.isArray(s.pin)) { s.pin = s.pin.filter(p => p !== spot); if (!s.pin.length) delete s.pin; }
    if (i >= 0 && lockable(d.swim[i])) {
      const s = d.swim[i];
      s.pin = [...(s.pin || []), spot];
      if (spot === "fx" && !d.fx) d.fx = fxSpot(d).slice();
      if (spot === "medal" && !d.medal) d.medal = medalSpot(d).slice();
    }
  });
}

function undo(redo) {
  const h = hist(), from = redo ? h.r : h.u, to = redo ? h.u : h.r;
  if (!from.length) return;
  to.push(snap());
  W.pets[W.kind] = JSON.parse(from.pop());
  W.sel.clear();
  changed();
}

function changed() {
  W.dirty = true;
  W.touched.add(W.kind);
  syncDefs();
  autosave();
  renderAll();
}

/* The page's renderer draws a pet from defs; keep it in step with the work. */
function syncDefs() {
  for (let k = 0; k < C.PET_MAX; k++) {
    const p = W.pets[k];
    if (p && p.edited && p.def.swim.length) defs[k] = p.def;
    else if (W.builtin[k]) defs[k] = W.builtin[k];                      /* no pet has a code drawing */
    else delete defs[k];
    C.PET_NAMES[k] = (p && p.edited && p.def.name) || baseName(k);
  }
  for (const key of HAT_KEYS) {
    const p = W.pets[key];
    const b = p && p.edited && p.def.swim.length ? p.def : W.builtin[key];
    if (b) hats[key] = Object.assign({ pal: b.pal, shapes: b.swim }, isCup(key) && b.behind ? { behind: true } : {});
  }
}

function add(s) {
  change(() => {
    app.shapes.push(s);
    W.sel.clear(); W.sel.add(app.shapes.length - 1);
  });
}

/* ---- selection operations ---------------------------------------------------- */
const selIdx = () => [...W.sel].sort((a, b) => a - b);
function editSel(fn) {
  const list = app.shapes;
  if (!list || !W.sel.size) return;
  change(() => { for (const i of selIdx()) list[i] = fn(list[i], i) || list[i]; });
}
function deleteSel() {
  const list = app.shapes;
  if (!list || !W.sel.size) return;
  change(() => { const keep = list.filter((_, i) => !W.sel.has(i)); list.length = 0; list.push(...keep); W.sel.clear(); });
}
function duplicateSel(M) {
  const list = app.shapes;
  if (!list || !W.sel.size) return;
  change(() => {
    const copies = regroup(selIdx().map(i => G.mapShape(list[i], M || G.translateM(0.04, 0.04), false)), list);
    W.sel.clear();
    for (const c of copies) { list.push(c); W.sel.add(list.length - 1); }
  });
}

/* ---- groups ---------------------------------------------------------------------
   A group is the shapes sharing a "g" id, kept together in the list. The page draws
   them as before (it ignores g); the studio selects, moves and folds them as one. */
function groupOf(i) {
  const list = app.shapes, g = list && list[i] && list[i].g;
  return g ? list.map((s, j) => s.g === g ? j : -1).filter(j => j >= 0) : [i];
}
function newGroupId(list, taken = new Set()) {
  const used = new Set([...list.map(s => s.g).filter(Boolean), ...taken]);
  let n = 1;
  while (used.has("g" + n)) n++;
  return "g" + n;
}
/* Copies get their own group ids, so they never join the group they were copied from. */
function regroup(shapes, list) {
  for (const c of shapes) delete c.pin;                   /* a copy never holds a spot's lock */
  const map = {}, taken = new Set();
  for (const c of shapes) if (c.g) { if (!map[c.g]) { map[c.g] = newGroupId(list, taken); taken.add(map[c.g]); } c.g = map[c.g]; }
  return shapes;
}
function groupSel() {
  const list = app.shapes, idx = selIdx();
  if (!list || idx.length < 2) { toast("Select two or more shapes to group."); return; }
  const names = [...new Set(idx.map(i => list[i].g).filter(g => moving(W.kind, g)))];
  if (names.length > 1) { toast("Two moving parts can't share a group."); return; }
  change(() => {
    const id = names[0] || newGroupId(list.filter((_, i) => !W.sel.has(i))), picked = idx.map(i => list[i]);   /* a moving part keeps its name */
    const rest = list.filter((_, i) => !W.sel.has(i));
    rest.splice(idx[idx.length - 1] + 1 - idx.length, 0, ...picked);       /* together, where the top one was */
    list.length = 0; list.push(...rest);
    for (const sh of picked) sh.g = id;
    W.sel = new Set(picked.map(sh => list.indexOf(sh)));
  });
}
function ungroupSel() {
  if (!selIdx().some(i => app.shapes[i].g)) { toast("Nothing grouped is selected."); return; }
  const lost = [...new Set(selIdx().map(i => app.shapes[i].g).filter(g => moving(W.kind, g)))];
  if (lost.length && !confirm("Ungroup " + lost.map(g => PART_NAMES[g] || g).join(" and ") + "? It stops moving on the page.")) return;
  editSel(sh => { delete sh.g; return sh; });
}
function mirrorSel() {
  const b = G.bounds(selIdx().map(i => app.shapes[i]));
  if (b) editSel(s => G.mapShape(s, G.scaleM((b.x0 + b.x1) / 2, 0, -1, 1), false));
}
function reorder(dir) {           /* 1 forward, -1 back, 2 front, -2 back-most */
  const list = app.shapes;
  if (!list || !W.sel.size) return;
  change(() => {
    const picked = selIdx().map(i => list[i]);
    if (Math.abs(dir) === 2) {
      const rest = list.filter((_, i) => !W.sel.has(i));
      list.length = 0;
      list.push(...(dir > 0 ? [...rest, ...picked] : [...picked, ...rest]));
      W.sel = new Set(picked.map(s => list.indexOf(s)));
      return;
    }
    const idx = dir > 0 ? selIdx().reverse() : selIdx();
    for (const i of idx) {
      const j = i + dir;
      if (j < 0 || j >= list.length || W.sel.has(j)) continue;
      [list[i], list[j]] = [list[j], list[i]];
      W.sel.delete(i); W.sel.add(j);
    }
  });
}
/* Pathfinder (geom.js): the selected shapes and strokes become solid shapes. Unite
   (Combine, Ctrl+E) and Minus front (Cut out) were the first two. Results that come
   in pieces (Divide, Trim, Crop) are grouped. Eyes stay separate. */
const PF = {
  unite:      ["Unite", "Merge into one shape, in the lowest one's colour; strokes become solid (Ctrl+E)"],
  minusFront: ["Minus front", "Cut the upper shapes out of the lowest one"],
  minusBack:  ["Minus back", "Cut the lower shapes out of the top one"],
  intersect:  ["Intersect", "Keep only where they all overlap, in the top one's colour"],
  exclude:    ["Exclude", "Keep where they don't overlap: overlaps become holes, in the top one's colour"],
  divide:     ["Divide", "Split into every separate piece, each in the colour seen there"],
  trim:       ["Trim", "Remove the parts hidden behind others; each keeps its colour"],
  crop:       ["Crop", "Cut everything below to the top shape's outline; the top shape goes"]
};
function pathfinderSel(op) {
  const list = app.shapes;
  if (!list) return;
  const idx = selIdx().filter(i => list[i].t !== "eye");
  if (!idx.length) { toast("Select shapes or strokes first. Eyes stay separate."); return; }
  if (op !== "unite" && idx.length < 2) { toast("Select two or more shapes for " + PF[op][0] + "."); return; }
  const parts = idx.map(i => list[i]);
  let pieces;
  try { pieces = G.pathfinder(op, parts); }
  catch (e) { toast("Could not do " + PF[op][0] + ": " + (e.message || e)); return; }
  const shows = new Set(parts.map(p => p.show || "")), groups = new Set(parts.map(p => p.g || ""));
  const outs = pieces.map(pc => {
    const src = parts[pc.src], d = G.areaToPath(pc.mp);
    if (!d) return null;
    const o = { t: "path", d, fill: src.fill || src.stroke }, op1 = src.fill ? src.fo : src.so;
    if (op1 !== undefined && op1 < 1) o.fo = op1;
    const show = pieces.length === 1 ? (shows.size === 1 ? src.show : "") : src.show;
    if (show) o.show = show;
    return o;
  }).filter(Boolean);
  const keep = list.filter((_, i) => !idx.includes(i));
  const gid = outs.length > 1 ? newGroupId(keep) : groups.size === 1 && parts[0].g ? parts[0].g : "";
  for (const o of outs) if (gid) o.g = gid;
  change(() => {
    list.length = 0; list.push(...keep);
    list.splice(idx[0], 0, ...outs);                                   /* where the lowest one was */
    W.sel = new Set(outs.map((_, n) => idx[0] + n));
  });
  if (!outs.length) toast("Nothing was left, so the shapes were removed. Undo brings them back.");
  else if (outs.length > 1) toast(PF[op][0] + ": " + outs.length + " pieces, grouped.");
}

function nudge(dx, dy) { editSel(s => G.mapShape(s, G.translateM(dx, dy))); }
function copySel() {
  if (!app.shapes || !W.sel.size) return;
  const shapes = selIdx().map(i => G.clone(app.shapes[i])), pal = {};
  for (const s of shapes) for (const k of [s.fill, s.stroke]) if (k) pal[k] = G.clone(app.def.pal[k]);
  W.clip = { shapes, pal, kind: W.kind, pose: W.pose };
  toast(shapes.length + " copied");
}
function paste() {
  if (!W.clip || !app.shapes) return;
  const same = W.clip.kind === W.kind && W.clip.pose === W.pose;
  change(() => {
    for (const [k, v] of Object.entries(W.clip.pal)) if (!app.def.pal[k]) app.def.pal[k] = G.clone(v);
    W.sel.clear();
    const copies = regroup(W.clip.shapes.map(s => same ? G.mapShape(s, G.translateM(0.04, 0.04), false) : G.clone(s)), app.shapes);
    for (const c of copies) { app.shapes.push(c); W.sel.add(app.shapes.length - 1); }
  });
}

/* ---- persistence --------------------------------------------------------------- */
const idb = (() => {
  let db = null;
  const open = () => db || (db = new Promise((res, rej) => {
    const r = indexedDB.open("awc-pet-studio", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const run = (mode, fn) => open().then(d => new Promise((res, rej) => {
    const t = d.transaction("kv", mode), q = fn(t.objectStore("kv"));
    t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error);
  }));
  return { get: k => run("readonly", s => s.get(k)), set: (k, v) => run("readwrite", s => s.put(v, k)) };
})();

let saveTimer = 0;
function writeDraft() {
  const pets = {};
  for (const [k, p] of Object.entries(W.pets)) if (p.edited) pets[k] = p.def;
  return idb.set("draft", { pets, base: W.base, refs: W.refs, dirty: W.dirty, at: Date.now() }).catch(() => { });
}
function autosave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeDraft, 500);
  renderSaveState();
}

function normalize(p) {
  const pal = p.pal && Object.keys(p.pal).length ? p.pal : basePalette();
  return { name: typeof p.name === "string" ? p.name : "", crown: Array.isArray(p.crown) ? p.crown : [0, -1], pal,
           swim: Array.isArray(p.swim) ? p.swim : [], portrait: Array.isArray(p.portrait) && p.portrait.length ? p.portrait : null,
           range: typeof p.range === "number" ? Math.max(0, Math.min(1, p.range)) : 1,
           zone: ZONES.includes(p.zone) && p.zone !== "surface" ? p.zone : undefined,
           fx: Array.isArray(p.fx) && p.fx.length === 2 && p.fx.every(Number.isFinite) ? p.fx : null,
           medal: Array.isArray(p.medal) && p.medal.length === 2 && p.medal.every(Number.isFinite) ? p.medal : null,
           crownScale: Number.isFinite(p.crownScale) ? p.crownScale : 1, crownRot: Number.isFinite(p.crownRot) ? p.crownRot : 0,
           medalScale: Number.isFinite(p.medalScale) ? p.medalScale : 1, medalRot: Number.isFinite(p.medalRot) ? p.medalRot : 0 };
}

function loadFileObj(obj) {
  if (!obj || typeof obj.pets !== "object") throw new Error("not a pets.json file");
  if (Number(obj.format) > PET_DEFS_FORMAT) throw new Error("made by a newer studio (format " + obj.format + ")");
  resetItems();
  for (const [key, p] of Object.entries(obj.pets)) {
    const k = Number(key);
    if (Number.isInteger(k) && k >= 0 && k < C.PET_MAX) W.pets[k] = { def: normalize(p), edited: true };
  }
  for (const key of HAT_KEYS) {
    const h = obj.hats && obj.hats[key];
    if (h && Array.isArray(h.shapes)) W.pets[key] = { def: hatDef({ pal: h.pal || {}, shapes: h.shapes, behind: isCup(key) && h.behind === true }), edited: true };
  }
}

/* Save writes pets.json into the repo's pets folder (publish with a push), or
   _pets.json into a challenge data folder (the one with _settings.json): that
   folder then uses this art at once, for testing, until the file is deleted. */
const SITE_FILE = "pets.json", FOLDER_FILE = "_pets.json";
async function targetOf(h) {
  try { await h.getFileHandle("_settings.json"); return { file: FOLDER_FILE, data: true }; }
  catch { return { file: SITE_FILE, data: false }; }
}
async function readJson(h, name) {
  const f = await (await h.getFileHandle(name)).getFile();
  return JSON.parse((await f.text()).replace(/^\uFEFF/, ""));
}

async function readSaved() {
  W.loadedFrom = "site";
  if (W.dirHandle) {
    try {
      if (await W.dirHandle.queryPermission({ mode: "readwrite" }) === "granted") {
        W.target = await targetOf(W.dirHandle);
        const st = await fileState();
        if (st && st.f) { const obj = await readJson(W.dirHandle, W.target.file); W.baseSig = st.sig; W.loadedFrom = "folder"; return obj; }
        if (st) W.baseSig = st.sig;                                      /* no file yet: watch for one */
        if (W.target.data) { try { const obj = await readJson(W.dirHandle, SITE_FILE); W.loadedFrom = "folder"; return obj; } catch { } }   /* saved there under the old name */
      } else W.loadedFrom = "reconnect";                             /* the browser wants a click before it shows the folder */
    } catch { }
  }
  const res = await fetch(PETS_URL, { cache: "no-store" });
  return res.ok ? res.json() : { format: 1, pets: {} };
}

/* The challenge in the cloud (studio 1.20.0): Save writes its _pets.json through the Worker,
   with the access code the challenge page saved in this browser. The code needs the
   admin or pet-art right. A save on top of someone else's newer one is refused, and the
   next check takes theirs in, as with a folder. */
const isCloud = () => W.dirHandle instanceof CloudDir;
async function cloudSignIn() { try { const c = await kvGet("cloud"); return c && c.url && c.code ? c : null; } catch { return null; } }
async function useCloud(loud) {
  const c = await cloudSignIn();
  if (!c) { if (loud) toast("Sign in on the challenge page with your access code first, then come back."); return false; }
  try {
    const r = await hello(c.url, c.code);
    if (!r.me.admin && !r.me.art) { toast("Your access code can't save pet art. Ask an admin for the Pet art right."); return false; }
  } catch (e) { toast("The cloud: " + (e.message || e)); return false; }
  W.dirHandle = new CloudDir(c); W.target = { file: FOLDER_FILE, data: true };
  try { await idb.set("useCloud", true); } catch { }
  W.base = {}; W.baseSig = "picked";                               /* as a picked folder: nothing known of its file yet */
  renderSaveState();
  if (loud) { toast("Save now goes to the challenge in the cloud."); watchFile().catch(() => { }); }
  return true;
}

async function pickSaveFolder() {
  toast("Pick tools/water-challenge/pets in the repo to publish, or a challenge data folder to test there.");
  let h;
  try { h = await window.showDirectoryPicker({ id: "awc-pet-studio", mode: "readwrite" }); }
  catch (e) { if (e.name !== "AbortError") toast("Could not open the folder: " + (e.message || e)); return false; }
  const t = await targetOf(h);
  if (!t.data && h.name !== "pets") {
    let has = false;
    try { await h.getFileHandle(SITE_FILE); has = true; } catch { }
    if (!has && !confirm('"' + h.name + '" is neither the repo\'s pets folder nor a challenge data folder. Save pets.json there anyway?')) return false;
  }
  W.dirHandle = h; W.target = t;
  try { await idb.set("dir", h); await idb.set("useCloud", false); } catch { }
  /* Nothing is known of this folder's file yet: the next check takes in its art for every
     item not drawn here, and Save keeps what is drawn here (asking when both changed). A
     missing file is just empty, not "they took everything out". */
  W.base = {}; W.baseSig = "picked";
  renderSaveState();
  watchFile().catch(() => { });                                       /* take in its art now, not in 4 s */
  return true;
}

const R = v => typeof v === "number" ? G.R5(v) : v;
const tidy = s => JSON.stringify(s, (k, v) => Array.isArray(v) ? v.map(R) : R(v));
function petsJson() {
  const ks = [...Array(C.PET_MAX).keys()].filter(k => W.pets[k].edited && W.pets[k].def.swim.length);
  const hs = HAT_KEYS.filter(k => W.pets[k].edited && W.pets[k].def.swim.length);
  const stamp = new Date().toISOString().slice(0, 19);
  const list = a => a.length ? "[\n" + a.map(s => "        " + tidy(s)).join(",\n") + "\n      ]" : "[]";
  const out = ["{", '  "format": ' + PET_DEFS_FORMAT + ",", '  "studio": "' + REV + '",', '  "saved": "' + stamp + '",', '  "pets": {'];
  ks.forEach((k, n) => {
    const d = W.pets[k].def, parts = [];
    parts.push('      "about": ' + JSON.stringify(baseName(k)));
    if (d.name && d.name !== baseName(k)) parts.push('      "name": ' + JSON.stringify(d.name));
    parts.push('      "crown": ' + tidy(d.crown));
    if (d.range !== undefined && d.range < 1) parts.push('      "range": ' + G.R5(d.range));
    if (ZONES.includes(d.zone) && d.zone !== "surface") parts.push('      "zone": "' + d.zone + '"');
    if (d.fx) parts.push('      "fx": ' + tidy(d.fx));
    if (d.medal) parts.push('      "medal": ' + tidy(d.medal));
    for (const f of ["crownScale", "crownRot", "medalScale", "medalRot"]) {
      if (Number.isFinite(d[f]) && d[f] !== (f.endsWith("Scale") ? 1 : 0)) parts.push('      "' + f + '": ' + G.R5(d[f]));
    }
    parts.push('      "pal": {\n' + Object.entries(d.pal).map(([key, c]) => "        " + JSON.stringify(key) + ": " + tidy(c)).join(",\n") + "\n      }");
    parts.push('      "swim": ' + list(d.swim));
    if (d.portrait) parts.push('      "portrait": ' + list(d.portrait));
    out.push('    "' + k + '": {\n' + parts.join(",\n") + "\n    }" + (n < ks.length - 1 ? "," : ""));
  });
  if (hs.length) {
    out.push("  },", '  "hats": {');
    hs.forEach((k, n) => {
      const d = W.pets[k].def;
      out.push('    "' + k + '": {\n' + (isCup(k) && d.behind ? '      "behind": true,\n' : '') + '      "pal": {\n' + Object.entries(d.pal).map(([key, c]) => "        " + JSON.stringify(key) + ": " + tidy(c)).join(",\n") +
               '\n      },\n      "shapes": ' + list(d.swim) + "\n    }" + (n < hs.length - 1 ? "," : ""));
    });
  }
  out.push("  }", "}", "");
  return { text: out.join("\n"), count: ks.length + hs.length };
}

async function saveToRepo() {
  try {
    saving = true;                                        /* the folder check waits: this save sorts the file out itself */
    if (!W.dirHandle && !(await pickSaveFolder())) return;
    if (await W.dirHandle.requestPermission({ mode: "readwrite" }) !== "granted") { toast("Permission refused. Nothing saved."); return; }
    W.target = await targetOf(W.dirHandle);
    saving = true;
    /* Before writing, every item that differs from the folder's file is sorted out
       (sortOut). Only what was drawn here goes over the folder's drawings; anything else
       this studio holds (a file opened with Open..., an old draft, the site's art) is
       never written over someone's drawing without asking, and the safe answer keeps
       theirs. Asked before the lock, so a slow answer holds nobody up. */
    const pre = await readTheirs();
    if (pre) {
      const s = sortOut(pre.items), redraw = [...s.synced];
      for (const k of s.synced) takeTheirs(k, pre.items[k]);
      if (s.stale.length) {
        const gone = s.stale.filter(k => mineOf(k) === undefined), other = s.stale.filter(k => mineOf(k) !== undefined);
        const keep = confirm("This studio holds older or different copies of items you did not edit here " +
          "(from Open..., an earlier draft or the site's art). Saving them would " +
          [other.length ? "replace " + list3(other) : "", gone.length ? "remove " + list3(gone) : ""].filter(Boolean).join(" and ") +
          " in " + W.target.file + ".\n\nOK keeps the folder's drawings (recommended). Cancel replaces them with this studio's copies.");
        for (const k of s.stale) { if (keep) { takeTheirs(k, pre.items[k]); redraw.push(k); } else W.touched.add(k); }
      }
      if (s.conflicts.length && !confirm("Someone else also saved " + list3(s.conflicts) + " since you opened " + W.target.file + ".\n\n" +
                                         "OK keeps your version of " + (s.conflicts.length === 1 ? "it" : "them") + ". Cancel takes theirs.")) {
        for (const k of s.conflicts) { takeTheirs(k, pre.items[k]); W.touched.delete(k); redraw.push(k); }
      }
      W.base = pre.items; W.baseSig = pre.sig;
      if (redraw.length) { syncDefs(); renderAll(); for (const k of redraw) drawThumb(k); }
    }
    /* One studio writes at a time (a lock file beside it). Inside the lock the file is read
       again: a save that landed meanwhile is taken in for every item not drawn here. */
    let text = "", count = 0;
    await withSaveLock(async () => {
      const again = await readTheirs();
      if (again && again.sig !== W.baseSig) {
        const s = sortOut(again.items), took = [...s.synced, ...s.stale];
        for (const k of took) takeTheirs(k, again.items[k]);
        W.base = again.items; W.baseSig = again.sig;
        if (took.length) { syncDefs(); renderAll(); for (const k of took) drawThumb(k); }
      }
      ({ text, count } = petsJson());
      const fh = await W.dirHandle.getFileHandle(W.target.file, { create: true }), w = await fh.createWritable();
      await w.write(text); await w.close();
      const after = await fileState();
      W.base = itemsOf(JSON.parse(text)); W.baseSig = after ? after.sig : null; W.touched.clear();
    });
    saving = false;
    W.dirty = false;
    W.savedAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    autosave();
    const n = count + " item" + (count === 1 ? "" : "s");
    if (!W.target.data) { toast("Saved " + n + " to pets/pets.json. Commit and push to put them on the site."); return; }
    if (isCloud()) { toast("Saved " + n + " to the cloud. Everyone sees them within a few seconds."); return; }
    toast("Saved " + n + " to " + W.dirHandle.name + "/" + FOLDER_FILE + ". Everyone on that folder sees it on their next refresh.");
    /* a pets.json in a data folder is read as a person's file and fails: offer to remove it */
    let stray = false;
    try { await W.dirHandle.getFileHandle(SITE_FILE); stray = true; } catch { }
    if (stray && confirm("This data folder also has a pets.json (an earlier save under the site's name). The challenge page tries to read it " +
                         "as a person's file. Delete it? Your art is now in " + FOLDER_FILE + ".")) {
      try { await W.dirHandle.removeEntry(SITE_FILE); toast("Removed the stray pets.json."); } catch (e) { toast("Could not remove pets.json: " + (e.message || e)); }
    }
  } catch (e) {
    if (e.name !== "AbortError") toast("Save failed: " + (e.message || e));
  } finally { saving = false; }
}

/* ---- two studios, one file ------------------------------------------------------ */
/* A sidecar "<file>.lock" holding a random token, as the challenge pages use for their
   own files: taken, read back a moment later to be sure it is ours, and removed only if
   it still is. A lock older than LOCK_STALE_MS was left by a closed studio. */
const LOCK_STALE_MS = 15000, LOCK_TRIES = 60, wait = ms => new Promise(r => setTimeout(r, ms));
async function withSaveLock(fn) {
  const name = W.target.file + ".lock", token = Date.now() + "-" + Math.random().toString(36).slice(2);
  for (let i = 0; i < LOCK_TRIES; i++) {
    let held = null;
    try { held = await (await W.dirHandle.getFileHandle(name)).getFile(); } catch { held = null; }
    if (held && Date.now() - held.lastModified < LOCK_STALE_MS) { await wait(150); continue; }
    if (held) { try { await W.dirHandle.removeEntry(name); } catch { } }
    try {
      const fh = await W.dirHandle.getFileHandle(name, { create: true }), w = await fh.createWritable();
      await w.write(token); await w.close();
      await wait(40);
      if ((await (await fh.getFile()).text()) === token) {
        try { return await fn(); }
        finally { try { if ((await (await fh.getFile()).text()) === token) await W.dirHandle.removeEntry(name); } catch { } }
      }
    } catch { }
    await wait(150);
  }
  throw new Error("another studio is saving " + W.target.file + " right now; try again in a moment");
}

/* While a save folder is open, the file is checked every WATCH_MS. Someone else's
   save is taken in at once for every item not changed here since the last read or
   save; an item changed on both sides keeps this studio's version, and Save asks. */
const WATCH_MS = 4000;
let saving = false;
const canon = (k, def) => JSON.stringify(isHat(k) ? hatDef({ pal: def.pal || {}, shapes: def.swim || [], behind: isCup(k) && def.behind === true }) : normalize(def));
function itemsOf(obj) {
  const out = {};
  for (const [key, p] of Object.entries((obj && obj.pets) || {})) {
    const k = Number(key);
    if (Number.isInteger(k) && k >= 0 && k < C.PET_MAX && p && Array.isArray(p.swim) && p.swim.length) out[k] = canon(k, p);
  }
  for (const key of HAT_KEYS) {
    const h = obj && obj.hats && obj.hats[key];
    if (h && Array.isArray(h.shapes) && h.shapes.length) out[key] = canon(key, { pal: h.pal, swim: h.shapes, behind: h.behind });
  }
  return out;
}
async function fileState() {
  if (!W.dirHandle || !W.target) return null;
  try { if (await W.dirHandle.queryPermission({ mode: "readwrite" }) !== "granted") return null; } catch { return null; }
  try { const f = await (await W.dirHandle.getFileHandle(W.target.file)).getFile(); return { sig: f.lastModified + ":" + f.size, f }; }
  catch { return { sig: "none", f: null }; }
}
/* The folder's file now: { sig, items } (items {} when there is none yet), or null with no
   folder. A file that is there but can't be read stops the save: never write over it. */
async function readTheirs() {
  const st = await fileState();
  if (!st) return null;
  let obj = { pets: {} };
  if (st.f) {
    try { obj = JSON.parse((await st.f.text()).replace(/^\uFEFF/, "")); }
    catch (e) { throw new Error(W.target.file + " could not be read (" + (e.message || e) + "), so nothing was saved; try again in a moment"); }
  }
  return { sig: st.sig, items: itemsOf(obj) };
}
/* An item as this studio would write it (canon JSON), or undefined when it would leave it out. */
const mineOf = k => { const p = W.pets[k]; return p && p.edited && p.def.swim.length ? canon(k, p.def) : undefined; };
/* Every item a save would change in the folder's file (theirs), sorted out against what this
   studio last read (W.base) and what was drawn here (W.touched):
   conflicts: drawn here, and someone else changed it since this studio read the file;
   synced:    not drawn here and unchanged since it was read: theirs simply moved on;
   stale:     not drawn here, yet this studio holds a version that is neither theirs nor what
              it read (Open..., an old draft, the site's art): writing it would replace or remove
              someone's drawing.
   An item the folder never had and that was not drawn here is written as an addition. */
function sortOut(theirs) {
  const out = { conflicts: [], synced: [], stale: [] };
  for (const k of ITEMS()) {
    const mine = mineOf(k), t = theirs[k];
    if (mine === t) continue;
    if (W.touched.has(k)) { if (W.base[k] !== t) out.conflicts.push(k); continue; }
    if (mine === W.base[k]) out.synced.push(k);
    else if (t !== undefined) out.stale.push(k);
  }
  return out;
}
function takeTheirs(k, j) {
  W.pets[k] = j ? { def: JSON.parse(j), edited: true } : { def: G.clone(W.builtin[k]), edited: false };
  delete W.hist[k];                                     /* undo must not bring back the version before theirs */
  if (k === W.kind) W.sel.clear();
}
/* Their file against what this studio last read: changed (taken in) and conflicts. */
async function pullTheirs(st) {
  let obj = { pets: {} };
  if (st.f) { try { obj = JSON.parse((await st.f.text()).replace(/^\uFEFF/, "")); } catch { return { changed: [], conflicts: [], theirs: {} }; } }
  const theirs = itemsOf(obj), changed = [], conflicts = [];
  for (const key of new Set([...Object.keys(W.base), ...Object.keys(theirs)])) {
    if (W.base[key] === theirs[key]) continue;
    const k = itemKey(key);
    (W.touched.has(k) ? conflicts : changed).push(k);
  }
  for (const k of changed) takeTheirs(k, theirs[k]);
  W.base = theirs; W.baseSig = st.sig;
  return { changed, conflicts, theirs };
}
const list3 = ks => { const n = ks.map(k => itemName(k)); return n.length <= 3 ? n.join(", ") : n.slice(0, 3).join(", ") + " and " + (n.length - 3) + " more"; };
async function watchFile() {
  if (saving || document.hidden || W.pending !== null) return;      /* not in the middle of a drag */
  const st = await fileState();
  if (!st || W.baseSig === null || st.sig === W.baseSig) return;
  const r = await pullTheirs(st);
  if (!r.changed.length && !r.conflicts.length) return;
  syncDefs(); renderAll();
  for (const k of [...r.changed, ...r.conflicts]) drawThumb(k);
  if (W.touched.size === 0) { W.dirty = false; renderSaveState(); }
  toast("Someone saved " + W.target.file + (r.changed.length ? ": " + list3(r.changed) + " updated here" : "") +
        (r.conflicts.length ? (r.changed.length ? ". " : ". ") + list3(r.conflicts) + " changed on both sides: yours is kept, and Save will ask." : "."));
}

function exportFile() {
  const { text } = petsJson(), a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = "pets.json"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function openFile(file) {
  try {
    const obj = JSON.parse(await file.text());
    if (!obj || typeof obj.pets !== "object") throw new Error("not a pets.json file");
    if (Number(obj.format) > PET_DEFS_FORMAT) throw new Error("made by a newer studio (format " + obj.format + ")");
    const items = itemsOf(obj), ks = Object.keys(items).map(itemKey);
    const mine = ks.filter(k => W.touched.has(k) && mineOf(k) !== items[k]);
    if (mine.length && !confirm(file.name + " has its own " + list3(mine) + ", which you have changed here. Use the file's?")) return;
    /* The file's drawings come in; everything else stays as it is. They are not edits made
       here: Save keeps the folder's drawing of any of them unless you choose otherwise. */
    for (const k of ks) { takeTheirs(k, items[k]); W.touched.delete(k); }
    W.sel.clear(); W.dirty = true;
    syncDefs(); autosave(); renderAll(); editor.fit();
    toast("Loaded " + ks.length + " item" + (ks.length === 1 ? "" : "s") + " from " + file.name + ". Save asks before it replaces anything in the folder.");
  } catch (e) { toast("Could not open it: " + (e.message || e)); }
}

/* ---- panels ---------------------------------------------------------------------- */
let thumbTimer = 0;
function renderAll() {
  renderPetList(); renderPanels(); renderTitle(); renderSaveState();
  editor.redraw();
}

function renderTitle() {
  const k = W.kind, r = rarityOf(k), d = app.def;
  $("petTitle").innerHTML = esc(itemName(k)) + (d && d.name && d.name !== baseName(k) ? ' <span class="dim">(was ' + esc(baseName(k)) + ')</span>' : '') +
    '<span class="tag r' + r.i + '">' + esc(r.name) + '</span>' +
    (W.pets[k].edited ? ' <span class="tag alive">drawn</span>' : ' <span class="tag r0">built-in</span>');
  document.title = itemName(k) + " · Pet Studio";
}

function renderSaveState() {
  const el = $("saveState"), n = Object.values(W.pets).filter(p => p.edited).length;
  el.className = "save-state" + (W.dirty ? " dirty" : "");
  el.textContent = W.dirty ? "Unsaved changes" : W.savedAt ? "Saved " + W.savedAt : "No changes";
  const t = $("saveTarget");
  t.textContent = isCloud() ? "\u2192 the cloud" : W.dirHandle ? "\u2192 " + W.dirHandle.name + (W.target ? "/" + W.target.file : "") + (W.target && W.target.data ? " (test art)" : "") : "";
  t.title = isCloud() ? "The challenge in the cloud: everyone sees a save within a few seconds."
          : W.target && W.target.data ? "A challenge data folder: everyone on it sees this art at once. Delete " + FOLDER_FILE + " there to go back to the site's art."
          : "The repo's pets folder: commit and push to publish.";
  $("saveBtn").textContent = isCloud() ? "Save to cloud" : W.target && W.target.data ? "Save to folder" : "Save to repo";
  $("editedCount").textContent = n ? n + " drawn" : "";
  $("undoBtn").disabled = !hist().u.length;
  $("redoBtn").disabled = !hist().r.length;
}

function renderPetList() {
  const order = [{ pen: "First pen" }, ...C.PET_BINS.map((b, i) => ({ name: b.name, i, kinds: b.kinds })),
                 { name: "Reward and secret", i: 5, kinds: [C.HOMUNCULUS_KIND, C.MYSTERY_KIND] },
                 { pen: "Second pen" }, ...C.PEN2_BINS.map((b, i) => ({ name: b.name, i, kinds: b.kinds })),
                 { name: "Reward", i: 5, kinds: [C.AUTOMATON_KIND] },
                 { pen: "Third pen" }, ...C.PEN3_BINS.map((b, i) => ({ name: b.name, i, kinds: b.kinds })),
                 { pen: "Hats and props" }, { name: "Crown and jester", i: 0, kinds: ["crown", "jester"] },
                 { name: "Holiday hats", i: 0, kinds: HOLIDAY_KEYS },
                 { name: "Personal hats", i: 0, kinds: PERSONAL_KEYS },
                 { name: "Hat shop", i: 0, kinds: SHOP_HAT_KEYS },
                 { name: "Headstone, coin and medal", i: 0, kinds: ["grave", "coin", "medal"] },
                 { pen: "Style shop" }, { name: "Cup", i: 0, kinds: CUP_KEYS },
                 { name: "Effect particles", i: 0, kinds: FX_KEYS }];
  const el = $("petList");
  if (!el.dataset.built) {
    /* one foldable section per collection; which are shut is remembered in this browser */
    const shut = shutSections(), secs = [];
    for (const g of order) {
      if (g.pen) { secs.push({ name: g.pen, groups: [] }); continue; }
      secs[secs.length - 1].groups.push(g);
    }
    el.innerHTML = secs.map(sec => {
      const n = sec.groups.reduce((a, g) => a + g.kinds.length, 0);
      return '<section class="pen-sec' + (shut.includes(sec.name) ? ' shut' : '') + '" data-sec="' + esc(sec.name) + '">' +
        '<button type="button" class="pen-head" data-sec-toggle aria-expanded="' + !shut.includes(sec.name) + '"><span>' + esc(sec.name) + '</span><b>' + n + '</b></button>' +
        '<div class="pen-body">' + sec.groups.map(g => '<div class="rar-head">' + esc(g.name) + '</div>' + g.kinds.map(k =>
          '<button type="button" class="pet-item" data-kind="' + k + '"><canvas width="80" height="80"></canvas>' +
          '<span class="nm"></span><span class="mark"></span></button>').join("")).join("") + '</div></section>';
    }).join("");
    el.dataset.built = "1";
    for (const k of ITEMS()) drawThumb(k);
  }
  const cur = el.querySelector('.pet-item[data-kind="' + W.kind + '"]'), sec = cur && cur.closest(".pen-sec");
  if (sec && sec.classList.contains("shut")) toggleSection(sec, true);   /* never hide what is open */
  for (const b of el.querySelectorAll(".pet-item")) {
    const k = itemKey(b.dataset.kind), p = W.pets[k];
    b.classList.toggle("on", k === W.kind);
    b.querySelector(".nm").innerHTML = esc(itemName(k)) + '<small>' + (isCup(k) ? 'in the glass' : isFx(k) ? 'effect particle' : isHat(k) ? (wears(k) ? 'on pets and in icons' : k === "grave" ? 'in drained glasses and icons' : 'the bank pile and icons') : '#' + k + (p.def.portrait ? ' · portrait' : '')) + '</small>';
    b.querySelector(".mark").className = "mark" + (p.edited ? " edited" : "");
    b.title = p.edited ? "Drawn in the studio" : "Built-in drawing";
  }
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(() => drawThumb(W.kind), 150);
}

const itemKey = v => isHat(v) ? v : Number(v);
const SHUT_KEY = "pet-studio-shut";
function shutSections() { try { return JSON.parse(localStorage.getItem(SHUT_KEY) || "[]") || []; } catch { return []; } }
function toggleSection(sec, open) {
  const shut = !open;
  sec.classList.toggle("shut", shut);
  sec.querySelector(".pen-head").setAttribute("aria-expanded", String(!shut));
  const list = shutSections().filter(n => n !== sec.dataset.sec);
  if (shut) list.push(sec.dataset.sec);
  try { localStorage.setItem(SHUT_KEY, JSON.stringify(list)); } catch { }
}
/* A drawing scaled to fit a 60 x 60 thumbnail. */
function drawFit(ctx, def, hue) {
  const b = G.bounds(def.swim);
  if (!b) return;
  const z = Math.min(48 / Math.max(0.01, b.x1 - b.x0), 48 / Math.max(0.01, b.y1 - b.y0));
  ctx.save(); ctx.translate(30 - (b.x0 + b.x1) / 2 * z, 30 - (b.y0 + b.y1) / 2 * z);
  drawShapes(ctx, def.swim, z, hue, def.pal, false);
  ctx.restore();
}

function drawThumb(k) {
  const c = document.querySelector('.pet-item[data-kind="' + k + '"] canvas');
  if (!c) return;
  const ctx = c.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, 80, 80);
  ctx.setTransform(80 / 60, 0, 0, 80 / 60, 0, 0);
  try {
    if (isCup(k) || isFx(k)) drawFit(ctx, W.pets[k].def, isFx(k) ? 340 : 0);
    else if (k === "grave") drawHeadstone(ctx, 30, 52, 46, 210);
    else if (k === "coin") drawCoin(ctx, 30, 30, 44);
    else if (k === "medal") drawMedal(ctx, 30, 40, 66);
    else if (isHat(k)) critterCrown(ctx, 30, 40, 54, k);
    else drawPortrait(ctx, 30, 42, 20, k, iconHue(k), true);
  } catch { }
}

/* The toolbar shows only what applies to the item (studio 1.22.0): pets get the pose, water,
   drowned and the crown / effect / medal spots; cup items get water; the rest just snap. */
function renderToolbarFor() {
  const pet = !isHat(W.kind), cup = isCup(W.kind);
  const show = (id, on) => { $(id).closest("label").hidden = !on; };
  show("tWater", pet || cup); show("tDead", pet); show("tCrown", pet); show("tFx", pet); show("tMedal", pet); show("tPlay", canPlay(W.kind));
  $("poseSeg").hidden = !pet;
}
function renderPanels() {
  renderToolbarFor();
  for (const b of $("sideTabs").children) b.classList.toggle("on", b.dataset.tab === W.tab);
  for (const b of $("toolbar").querySelectorAll("[data-tool]")) b.classList.toggle("on", b.dataset.tool === W.tool);
  for (const b of $("poseSeg").children) b.classList.toggle("on", b.dataset.pose === W.pose);
  $("hint").textContent = TOOL_HINTS[W.tool] || "";
  const focus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.focus : "";
  const body = $("tabBody");
  body.innerHTML = W.tab === "shape" ? shapeTab() : W.tab === "colours" ? coloursTab() : W.tab === "pet" ? petTab() : refTab();
  if (focus) { const el = body.querySelector('[data-focus="' + focus + '"]'); if (el) { el.focus(); if (el.select && el.type === "text") { } } }
  renderLayers();
  renderPoseNote();
  renderSaveState();
}

function palOptions(cur, none) {
  const pal = app.def.pal;
  return (none ? '<option value="">' + none + '</option>' : '') +
    Object.keys(pal).map(k => '<option value="' + esc(k) + '"' + (k === cur ? " selected" : "") + '>' + esc(k) + (pal[k].hue ? "" : " (fixed)") + '</option>').join("") +
    (cur === "mixed" ? '<option value="mixed" selected>(mixed)</option>' : "");
}
const KEYS = '<details class="keys"><summary>Shortcuts</summary><dl>' + [
  ["Del", "delete"], ["Ctrl D", "duplicate"], ["Ctrl E", "unite"], ["Ctrl G", "group"], ["Ctrl Shift G", "ungroup"],
  ["Ctrl C / V", "copy, paste (any item)"], ["M", "mirror"], ["Shift M", "mirrored copy"], ["[ ]", "back, forward"],
  ["Arrows", "nudge"], ["Wheel", "zoom"], ["Space drag", "pan"], ["0", "fit"]].map(([k, v]) => '<dt><kbd>' + k + '</kbd></dt><dd>' + v + '</dd>').join("") + '</dl></details>';
const deg = v => Math.round((v || 0) * 180 / Math.PI * 10) / 10;
const num = (f, v, step, extra) => '<input type="number" data-f="' + f + '" data-focus="' + f + '" step="' + (step || 0.01) + '" value="' + (Math.round(v * 1e4) / 1e4) + '"' + (extra || "") + '>';
/* Where the drawing sits, in words, measured now. */
function sitsAt(d) {
  const f = depthShare(bodySpan(d, true));
  return f === null ? "Sits at the surface." : f >= 1 ? "Sits on the floor." : "Sits " + Math.round(f * 100) + "% of the way down.";
}
const pctIn = (f, v) => '<input type="number" data-f="' + f + '" data-focus="' + f + '" min="20" max="400" step="5" value="' + Math.round((Number.isFinite(v) ? v : 1) * 100) + '">';
const degIn = (f, v) => '<input type="number" data-f="' + f + '" data-focus="' + f + '" min="-180" max="180" step="5" value="' + Math.round(Number.isFinite(v) ? v : 0) + '">';

function shapeTab() {
  const list = app.shapes;
  if (!list) return '<p class="note">No portrait: the Pets tab uses the swim drawing.</p>';
  const sel = selIdx().map(i => list[i]);
  if (!sel.length) {
    return '<p class="note">Draw with a tool, or click a shape.</p>' + KEYS;
  }
  const all = (f) => { const v = sel.map(s => s[f] ?? ""); return v.every(x => x === v[0]) ? v[0] : "mixed"; };
  const eyesOnly = sel.every(s => s.t === "eye"), h = [];
  const gs = new Set(sel.map(s => s.g || "")), oneGroup = gs.size === 1 && sel[0].g && groupOf(selIdx()[0]).length === sel.length;
  if (oneGroup && moving(W.kind, sel[0].g)) h.push('<h4>' + partLabel(W.kind, sel[0].g) + '</h4>');
  else if (oneGroup) h.push('<h4>Group of ' + sel.length + '</h4>');
  else if (sel.length > 1) h.push('<h4>' + sel.length + ' shapes</h4>');
  else h.push('<h4>' + ({ ell: "Ellipse", path: G.isClosed(sel[0]) ? "Shape" : "Line", eye: "Eye" })[sel[0].t] + '</h4>');
  if (!eyesOnly) {
    h.push('<div class="row"><label>Fill</label><select data-f="fill">' + palOptions(all("fill"), "none") + '</select></div>');
    h.push('<div class="row"><label>Stroke</label><select data-f="stroke">' + palOptions(all("stroke"), "none") + '</select></div>');
    const w = all("w");
    h.push('<div class="row"><label>Width</label><input type="range" data-f="w" min="0.5" max="40" step="0.5" value="' + (w === "mixed" || w === "" ? W.brush * 100 : w * 100) + '">' +
           '<span class="val">' + (w === "mixed" ? "&ndash;" : w === "" ? "&ndash;" : (w * 100).toFixed(1)) + '</span></div>');
    h.push('<div class="row"><label>Ends</label><select data-f="cap"><option value="">square</option><option value="round"' + (all("cap") === "round" ? " selected" : "") + '>round</option></select></div>');
    /* this shape's own see-through, apart from its colour's alpha */
    const op = (f, has) => { const v = sel.filter(has).map(s => s[f] ?? 1); return !v.length ? null : v.every(x => x === v[0]) ? v[0] : "mixed"; };
    for (const [f, label, has] of [["fo", "Fill opacity", s => s.fill], ["so", "Outline opacity", s => s.stroke]]) {
      const v = op(f, has);
      if (v === null) continue;
      h.push('<div class="row"><label>' + label + '</label><input type="range" data-f="' + f + '" min="0" max="100" step="5" value="' + (v === "mixed" ? 100 : Math.round(v * 100)) + '">' +
             '<span class="val">' + (v === "mixed" ? "&ndash;" : Math.round(v * 100) + "%") + '</span></div>');
    }
  }
  const show = all("show");
  h.push('<div class="row"><label>Shows</label><select data-f="show"><option value="">alive and drowned</option>' +
         '<option value="alive"' + (show === "alive" ? " selected" : "") + '>alive only</option><option value="dead"' + (show === "dead" ? " selected" : "") + '>drowned only</option>' +
         (show === "mixed" ? '<option selected>(mixed)</option>' : '') + '</select></div>');
  if (sel.length === 1) {
    const s = sel[0];
    h.push('<div class="sep"></div>');
    if (s.t === "ell") {
      h.push('<div class="grid2"><div class="row"><label>X</label>' + num("x", s.x) + '</div><div class="row"><label>Y</label>' + num("y", s.y) + '</div>' +
             '<div class="row"><label>RX</label>' + num("rx", s.rx) + '</div><div class="row"><label>RY</label>' + num("ry", s.ry) + '</div></div>');
      h.push('<div class="row"><label>Turn&deg;</label>' + num("rotd", deg(s.rot), 1) + '</div>');
      h.push('<div class="grid2"><div class="row"><label>From</label>' + num("a0d", deg(s.a0 ?? 0), 1) + '</div><div class="row"><label>To</label>' + num("a1d", deg(s.a1 ?? G.TAU), 1) + '</div></div>');
      h.push('<div class="row"><label></label><label style="width:auto" title="Close a part arc with a straight edge"><input type="checkbox" data-f="chord"' + (s.chord ? " checked" : "") + '> dome</label></div>');
    } else if (s.t === "eye") {
      h.push('<div class="grid2"><div class="row"><label>X</label>' + num("x", s.x) + '</div><div class="row"><label>Y</label>' + num("y", s.y) + '</div></div>');
      h.push('<div class="row"><label>Size</label>' + num("s", s.s || 1, 0.05) + '</div>');
    } else {
      h.push('<div class="row"><label>Points</label><span>' + G.anchorCount(s) + '</span></div>');
      h.push('<div class="row"><label></label><label style="width:auto"><input type="checkbox" data-f="closed"' + (G.isClosed(s) ? " checked" : "") + '> closed shape</label></div>');
      h.push('<div class="btns"><button type="button" class="btn small" data-act="smooth" title="Curve through every point">Smooth</button>' +
             '<button type="button" class="btn small" data-act="straight" title="Straight lines between points">Straighten</button>' +
             '<button type="button" class="btn small" data-act="simplify" title="Remove points from straight-edged outlines, a step at a time">Simplify</button></div>' +
             (G.anchorCount(s) > 90 ? '<p class="note">Too many points for handles: Simplify first.</p>' : ''));
    }
  }
  h.push('<div class="btns">' +
    '<button type="button" class="btn small" data-act="dup">Duplicate</button>' +
    '<button type="button" class="btn small" data-act="mirror">Mirror</button>' +
    '<button type="button" class="btn small" data-act="mirrorx" title="A mirrored copy across the centre line (x = 0)">Mirror copy</button>' +
    (sel.length > 1 && !oneGroup ? '<button type="button" class="btn small" data-act="group" title="Keep them together: a click selects all of them (Ctrl+G)">Group</button>' : '') +
    (sel.some(s => s.g) ? '<button type="button" class="btn small" data-act="ungroup" title="Separate shapes again (Ctrl+Shift+G)">Ungroup</button>' : '') +
    '<button type="button" class="btn small" data-act="front">To front</button>' +
    '<button type="button" class="btn small" data-act="back">To back</button>' +
    '<button type="button" class="btn small danger" data-act="del">Delete</button></div>');
  if (!eyesOnly) {
    const many = sel.filter(s => s.t !== "eye").length > 1;
    h.push('<div class="sep"></div><h4>Pathfinder</h4><div class="btns pf">' +
      Object.entries(PF).filter(([k]) => many || k === "unite").map(([k, [name, tip]]) =>
        '<button type="button" class="btn small" data-pf-op="' + k + '" title="' + esc(tip) + '">' + name + '</button>').join("") + '</div>');
  }
  return h.join("");
}

function setShapeField(f, v, el) {
  const list = app.shapes;
  if (!list) return;
  if (f === "fill" || f === "stroke") {
    if (v === "mixed") return;
    editSel(s => {
      if (s.t === "eye") return s;
      if (v) { s[f] = v; if (f === "stroke" && !s.w) s.w = W.brush; } else delete s[f];
      if (!s.fill && !s.stroke) s.fill = v || firstKey();
      return s;
    });
    if (v) W[f === "fill" ? "lastFill" : "lastStroke"] = v;
    return;
  }
  if (f === "cap") return editSel(s => { if (s.t === "eye") return s; if (v) s.cap = "round"; else delete s.cap; return s; });
  if (f === "show") return editSel(s => { if (v === "alive" || v === "dead") s.show = v; else delete s.show; return s; });
  if (f === "closed") return editSel(s => {
    if (s.t !== "path") return s;
    const closed = G.isClosed(s);
    if (el.checked && !closed) { s.d.push(["Z"]); if (!s.fill) s.fill = W.lastFill in app.def.pal ? W.lastFill : firstKey(); }
    if (!el.checked && closed) s.d.pop();
    return s;
  });
  if (f === "chord") return editSel(s => { if (el.checked) s.chord = true; else delete s.chord; return s; });
  const n = Number(v);
  if (!isFinite(n)) return;
  const rad = n * Math.PI / 180;
  editSel(s => {
    if (f === "x" || f === "y") { const d = n - s[f]; return G.mapShape(s, G.translateM(f === "x" ? d : 0, f === "y" ? d : 0)); }
    if (f === "rx" || f === "ry") s[f] = Math.max(0.002, n);
    if (f === "rotd") s.rot = G.R5(rad);
    if (f === "a0d") s.a0 = G.R5(rad);
    if (f === "a1d") s.a1 = G.R5(rad);
    if (f === "s") s.s = Math.max(0.1, n);
    return s;
  });
}

function coloursTab() {
  const pal = app.def.pal, use = {};
  for (const list of [app.def.swim, app.def.portrait || []]) for (const s of list) for (const k of [s.fill, s.stroke]) if (k) use[k] = (use[k] || 0) + 1;
  const h = !hued(W.kind) ? ['<p class="note">Fixed colours, the same everywhere.</p>'] : ['<div class="row"><label>Test hue</label><input type="range" data-f="hue" min="0" max="359" value="' + W.hue + '"><span class="val">' + W.hue + '</span>' +
             '<button type="button" class="btn small" data-act="hue-rand" title="Random hue">&#127922;</button></div><div class="hue-bar"></div>' +
             '<p class="note"><b>Pet colour</b> follows each pet&rsquo;s hue; <b>Fixed</b> never changes.</p>'];
  for (const [k, c] of Object.entries(pal)) {
    const sw = colourOf(pal, k, W.hue);
    h.push('<div class="pal-item" data-pk="' + esc(k) + '"><div class="pal-top"><span class="sw" style="background:' + sw + '"></span>' +
      '<input type="text" data-pf="name" data-focus="pn-' + esc(k) + '" value="' + esc(k) + '" title="Colour name">' +
      (!hued(W.kind) ? '<span class="dim">fixed</span>' :
       '<select data-pf="kind"><option value="hue"' + (c.hue ? " selected" : "") + '>Pet colour</option><option value="fixed"' + (c.hue ? "" : " selected") + '>Fixed</option></select>') +
      '<span class="use" title="Shapes using it">' + (use[k] || 0) + '</span></div><div class="pal-body">');
    if (c.hue) {
      h.push(palRange("dh", "Shift", c.dh, -180, 180, 1) + palRange("s", "Sat", c.s, 0, 100, 1) + palRange("l", "Light", c.l, 0, 100, 1) + palRange("a", "Alpha", c.a ?? 1, 0, 1, 0.01));
    } else {
      const { hex, a } = parseFixed(c.c);
      h.push('<div class="row"><label>Colour</label><input type="color" data-pf="hex" value="' + hex + '">' + '</div>' + palRange("fa", "Alpha", a, 0, 1, 0.01));
    }
    h.push('<div class="btns"><button type="button" class="btn small" data-pact="fill" title="Fill the selected shapes">Fill</button>' +
           '<button type="button" class="btn small" data-pact="stroke" title="Stroke the selected shapes">Stroke</button>' +
           '<button type="button" class="btn small danger" data-pact="del"' + (use[k] ? ' disabled title="In use"' : '') + '>Remove</button></div></div></div>');
  }
  h.push('<div class="btns"><button type="button" class="btn small" data-act="pal-add">Add colour</button></div>');
  return h.join("");
}
function palRange(f, label, v, lo, hi, step) {
  return '<div class="row"><label>' + label + '</label><input type="range" data-pf="' + f + '" min="' + lo + '" max="' + hi + '" step="' + step + '" value="' + v + '"><span class="val">' + v + '</span></div>';
}
function parseFixed(c) {
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/i.exec(c || "");
  const hx = n => Number(n).toString(16).padStart(2, "0");
  if (m) return { hex: "#" + hx(m[1]) + hx(m[2]) + hx(m[3]), a: m[4] ? Number(m[4]) : 1 };
  let h = (c || "#000000").slice(1);
  if (h.length === 3) h = h.split("").map(x => x + x).join("");
  return { hex: "#" + h.slice(0, 6), a: h.length === 8 ? Math.round(parseInt(h.slice(6), 16) / 2.55) / 100 : 1 };
}
function fixedOf(hex, a) {
  if (a >= 1) return { c: hex };
  const n = parseInt(hex.slice(1), 16);
  return { c: "rgba(" + (n >> 16) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")" };
}

function setPalField(key, f, v, final) {
  const pal = app.def.pal, c = pal[key];
  if (!c) return;
  if (f === "name") {
    const nk = String(v).trim();
    if (nk === key) return;
    if (!KEY_OK.test(nk) || pal[nk]) { toast("Use a new name: letters, digits, - or _, up to 16."); renderPanels(); return; }
    change(() => {
      const next = {};
      for (const [k, val] of Object.entries(pal)) next[k === key ? nk : k] = val;
      app.def.pal = next;
      for (const list of [app.def.swim, app.def.portrait || []]) for (const s of list) { if (s.fill === key) s.fill = nk; if (s.stroke === key) s.stroke = nk; }
    });
    return;
  }
  if (f === "kind") {
    change(() => {
      if (v === "hue" && !c.hue) pal[key] = { hue: 1, dh: 0, s: 62, l: 58, a: 1 };
      if (v === "fixed" && c.hue) pal[key] = { c: hslHex(((W.hue + c.dh) % 360 + 360) % 360, c.s, c.l) };
    });
    return;
  }
  begin();
  if (f === "hex") pal[key] = fixedOf(v, parseFixed(c.c).a);
  else if (f === "fa") pal[key] = fixedOf(parseFixed(c.c).hex, Number(v));
  else c[f] = Number(v);
  if (final) commit(); else live();
}
function hslHex(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return "#" + [f(0), f(8), f(4)].map(x => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
}

function hatTab() {
  const k = W.kind, p = W.pets[k], ho = HOLIDAY_OF[k];
  const about = {
    crown: "Worn by the day&rsquo;s leader at goal. Origin: the crown spot.",
    jester: "Worn by the day&rsquo;s leader under goal. Origin: the crown spot.",
    grave: "Stands where a pet drowned. Origin: the ground. Pet colours take the pet&rsquo;s hue.",
    coin: "One token, 1 unit across, centred.",
    medal: "Worn by yesterday&rsquo;s winner. Origin: the medal spot."
  }[k] || (ho ? esc(ho.h.name) + " " + (ho.role === "crown" ? "crown" : "jester hat") + ". Origin: the crown spot."
    : SHOP_HAT_KEYS.includes(k) ? "Hat shop, " + COSMETICS[k].price + " shells. Origin: the crown spot; the back is on the right."
    : PERSONAL_KEYS.includes(k) ? "Personal hat, given in Settings. Origin: the crown spot."
    : isCup(k) ? "Cup item. 1 unit = the glass&rsquo;s inside width; origin: " + CUP_AT[(CUP_PLACE[k.slice(6)] || {}).at || "bottom"] + ". Dashed box = inside the glass."
    : isFx(k) ? "One " + esc(COSMETICS[k].name) + " particle, in units of the pet&rsquo;s size, centred." : "");
  const mo = MOTION(k), shapes = p.def.swim || [];
  const parts = mo ? Object.keys(mo).map(g => {
    const n = shapes.filter(s => s.g === g).length;
    return '<li' + (n ? '' : ' class="gone"') + '>' + partLabel(k, g) + (n ? ' <span class="dim">' + n + ' shape' + (n === 1 ? '' : 's') + '</span>' : ' <span class="dim">not in the drawing</span>') + '</li>';
  }).join("") : "";
  return '<p class="note">' + about + '</p>' +
    (isCup(k) ? '<div class="row"><label>Glass edge</label><select data-f="behind">' +
      '<option value="0"' + (p.def.behind ? '' : ' selected') + '>Under the item</option>' +
      '<option value="1"' + (p.def.behind ? ' selected' : '') + '>Over the item</option></select></div>' : '') +
    (wears(k) || k === "medal" ? '<div class="row"><label>Try on</label><select data-f="tryon">' + [...Array(C.PET_MAX).keys()].map(i =>
      '<option value="' + i + '"' + (i === W.tryOn ? " selected" : "") + '>' + esc(C.PET_NAMES[i]) + '</option>').join("") + '</select></div>' : '') +
    (mo ? '<h5>Moving parts</h5><ul class="parts">' + parts + '</ul><p class="note">They move in the preview below. Keep each part in its group.</p>' : '') +
    '<h5>Start over</h5><div class="btns">' +
    '<button type="button" class="btn small" data-act="clear">Clear</button>' +
    '<button type="button" class="btn small danger" data-act="reset"' + (p.edited ? '' : ' disabled') + '>Back to built-in</button></div>';
}

/* "Locked to" per spot: the swim drawing's ellipses and paths, top first (rev studio 1.23.0). */
function lockRows(d) {
  const pins = pinsOf(d), sel = selIdx(), one = W.pose === "swim" && sel.length === 1 && lockable(d.swim[sel[0]]) ? sel[0] : -1;
  const opts = cur => '<option value="-1">Free</option>' + d.swim.map((s, i) => lockable(s) ?
    '<option value="' + i + '"' + (i === cur ? ' selected' : '') + '>' + (i + 1) + ' · ' + shapeLabel(s) + (s.fill || s.stroke ? ' ' + esc(s.fill || s.stroke) : '') + '</option>' : '').reverse().join("");
  return '<h5>Locked to <span class="dim">the spot moves with its shape</span></h5><div class="locks">' +
    Object.keys(SPOTS).map(k => '<label>' + SPOT_NAMES[k] + '</label><select data-lock="' + k + '" data-focus="lock-' + k + '">' + opts(pins[k]) + '</select>' +
      '<button type="button" class="btn small" data-act="lock-sel" data-spot="' + k + '"' + (one >= 0 && one !== pins[k] ? '' : ' disabled') +
      ' title="Lock it to the selected shape">Selected</button>').join("") + '</div>';
}
function petTab() {
  if (isHat(W.kind)) return hatTab();
  const k = W.kind, d = app.def, p = W.pets[k];
  const lbl = (name, on, act) => '<span>' + name + (act ? (on ? ' <button type="button" class="link" data-act="' + act + '" title="Back to the automatic spot">auto</button>' : ' <em>auto</em>') : '') + '</span>';
  return '<div class="row"><label>Name</label><input type="text" data-f="name" data-focus="name" maxlength="24" placeholder="' + esc(baseName(k)) + '" value="' + esc(d.name || "") + '" title="Blank keeps the usual name"></div>' +
    '<div class="row"><label>Moves</label><select data-f="zone" data-focus="zone" title="Surface floats and dives · Middle bobs and leaps · Bottom walks the floor · Flying hovers: draw it above the waterline">' +
      ZONES.map(z => '<option value="' + z + '"' + (zoneOf(d) === z ? ' selected' : '') + '>' + ZONE_LABELS[z] + '</option>').join("") + '</select></div>' +
    '<div class="row"><label>Range</label><input type="number" data-f="range" data-focus="range" min="0" max="100" step="5" value="' +
      Math.round((d.range !== undefined ? d.range : 1) * 100) + '" title="How far it wanders; or drag the dashed lines"><span class="val">%</span></div>' +
    '<p class="note">' + sitsAt(d) + '</p>' +
    '<h5>Spots <span class="dim">drag them on the canvas</span></h5><div class="spots">' +
      '<b></b><small>x</small><small>y</small><small>size %</small><small>tilt &deg;</small>' +
      lbl("Crown") + num("cx", d.crown[0]) + num("cy", d.crown[1]) + pctIn("crs", d.crownScale) + degIn("crr", d.crownRot) +
      lbl("Effect", d.fx, "fx-auto") + num("fxx", fxSpot(d)[0]) + num("fxy", fxSpot(d)[1]) + '<i></i><i></i>' +
      lbl("Medal", d.medal, "medal-auto") + num("mdx", medalSpot(d)[0]) + num("mdy", medalSpot(d)[1]) + pctIn("mds", d.medalScale) + degIn("mdr", d.medalRot) +
      '</div>' + lockRows(d) +
    '<h5>Portrait</h5><div class="btns">' + (d.portrait ? '<button type="button" class="btn small danger" data-act="port-del">Remove portrait</button>'
      : '<span class="dim">Uses the swim drawing.</span><button type="button" class="btn small" data-act="port-copy">Copy swim</button><button type="button" class="btn small" data-act="port-blank">Blank</button>') + '</div>' +
    '<h5>Start over</h5><div class="btns">' +
    '<button type="button" class="btn small" data-act="clear">Clear ' + (W.pose === "portrait" ? "portrait" : "swim") + '</button>' +
    '<button type="button" class="btn small danger" data-act="reset"' + (p.edited ? '' : ' disabled') + '>Back to built-in</button></div>' +
    (p.edited && !d.swim.length ? '<p class="note" style="color:var(--warn)">Empty swim drawing: not saved, the built-in stays.</p>' : '');
}

function refTab() {
  const ref = app.ref;
  const h = ['<p class="note">A picture to trace. Stays in this browser.</p>',
             '<div class="btns"><button type="button" class="btn small" data-act="ref-load">Load image&hellip;</button>' +
             (ref ? '<button type="button" class="btn small danger" data-act="ref-del">Remove</button>' : '') + '</div>'];
  if (ref) {
    h.push('<div class="row"><label>Opacity</label><input type="range" data-rf="op" min="0.05" max="1" step="0.05" value="' + ref.op + '"><span class="val">' + ref.op + '</span></div>');
    h.push('<div class="row"><label>Width</label><input type="range" data-rf="w" min="0.2" max="6" step="0.05" value="' + ref.w + '"><span class="val">' + ref.w + ' r</span></div>');
    h.push('<div class="grid2"><div class="row"><label>X</label><input type="number" data-rf="x" step="0.01" value="' + ref.x + '"></div><div class="row"><label>Y</label><input type="number" data-rf="y" step="0.01" value="' + ref.y + '"></div></div>');
    h.push('<div class="row"><label></label><label style="width:auto"><input type="checkbox" data-act="ref-drag"' + (W.refDrag ? " checked" : "") + '> drag it with Select</label></div>');
  }
  h.push('<input type="file" id="refFile" accept="image/*" hidden>');
  return h.join("");
}

/* Top of the list = drawn last. A run of shapes sharing a group id gets a header row
   that folds; a group with only some members selected opens by itself. */
function shapeLabel(s) {
  return s.t === "eye" ? "Eye" : s.t === "ell" ? ((s.a1 ?? G.TAU) - (s.a0 ?? 0) < 6.28 ? (s.chord ? "Dome" : "Arc") : Math.abs(s.rx - s.ry) < 1e-4 ? "Circle" : "Ellipse")
    : G.isClosed(s) ? "Shape · " + G.anchorCount(s) + " pts" : "Line · " + G.anchorCount(s) + " pts";
}
function renderLayers() {
  const list = app.shapes, el = $("layers");
  if (!list) { el.innerHTML = '<p class="note" style="padding:6px">No portrait drawing.</p>'; return; }
  const pal = app.def.pal, h = [];
  const swatch = s => {
    const col = s.t === "eye" ? "#2a2118" : colourOf(pal, s.fill || s.stroke, W.hue);
    return '<span class="sw' + (!s.fill && s.stroke ? " stroke" : "") + '" style="background:' + col + ';border-color:' + col +
           ';opacity:' + opacityOf(s.fill ? s.fo : s.so) + '"></span>';
  };
  const row = (i, member) => {
    const s = list[i], label = shapeLabel(s) + (Array.isArray(s.pin) && W.pose === "swim" ? ' <span class="pin" title="Holds the ' +
      s.pin.map(p => SPOT_NAMES[p].toLowerCase()).join(" and ") + ' spot">&#128274;</span>' : '');
    return '<div class="layer' + (member ? " member" : "") + (W.sel.has(i) ? " on" : "") + '" data-i="' + i + '" draggable="true">' +
      '<span class="ix">' + (i + 1) + '</span>' + swatch(s) +
      '<span class="ln">' + label + (s.t !== "eye" ? ' <span class="dim">' + esc([s.fill, s.stroke].filter(Boolean).join(" / ")) + '</span>' : '') + '</span>' +
      (s.show ? '<span class="tag ' + s.show + '">' + (s.show === "dead" ? "drowned" : "alive") + '</span>' : '') + '</div>';
  };
  for (let i = list.length - 1; i >= 0; i--) {
    const g = list[i].g;
    if (!g) { h.push(row(i, false)); continue; }
    let lo = i;
    while (lo > 0 && list[lo - 1].g === g) lo--;
    const n = i - lo + 1, picked = Array.from({ length: n }, (_, k) => W.sel.has(lo + k)), all = picked.every(Boolean);
    const open = W.openGroups.has(g) || (picked.some(Boolean) && !all);
    h.push('<div class="layer group' + (all ? " on" : "") + (open ? " open" : "") + '" data-g="' + esc(g) + '" data-top="' + i + '" data-lo="' + lo + '" draggable="true">' +
      '<button type="button" class="tw" data-fold title="' + (open ? "Fold" : "Unfold") + '" aria-expanded="' + open + '">' + (open ? "&#9662;" : "&#9656;") + '</button>' +
      swatch(list[i]) + '<span class="ln">' + (moving(W.kind, g) ? partLabel(W.kind, g) : 'Group <span class="dim">' + n + ' shapes</span>') + '</span></div>');
    if (open) for (let k = i; k >= lo; k--) h.push(row(k, true));
    i = lo;
  }
  el.innerHTML = h.join("") || '<p class="note" style="padding:6px">Nothing drawn yet.</p>';
}

function renderPoseNote() {
  const n = $("poseNote");
  if (W.pose === "portrait" && !app.def.portrait) {
    n.hidden = false;
    n.innerHTML = 'No portrait yet. ' +
      '<button type="button" class="btn small" data-act="port-copy">Copy swim</button><button type="button" class="btn small" data-act="port-blank">Start blank</button>';
  } else n.hidden = true;
}

/* ---- actions from buttons --------------------------------------------------------- */
function act(a, el) {
  const d = app.def;
  switch (a) {
    case "dup": return duplicateSel();
    case "mirror": return mirrorSel();
    case "mirrorx": return duplicateSel(G.scaleM(0, 0, -1, 1));
    case "group": return groupSel();
    case "ungroup": return ungroupSel();
    case "front": return reorder(2);
    case "back": return reorder(-2);
    case "del": return deleteSel();
    case "smooth": return editSel(s => { if (s.t === "path") G.smoothAll(s); return s; });
    case "straight": return editSel(s => { if (s.t === "path") G.straightenAll(s); return s; });
    case "simplify": {
      let n = 0;
      editSel(s => { if (s.t === "path" && G.simplifyPath(s)) n++; return s; });
      if (!n) toast("Nothing more to remove without changing the shape much.");
      return;
    }
    case "hue-rand": W.hue = Math.floor(Math.random() * 360); renderPanels(); editor.redraw(); return;
    case "pal-add": return change(() => { let n = 1; while (d.pal["colour" + n]) n++; d.pal["colour" + n] = !hued(W.kind) ? { c: "#9aa5ad" } : { hue: 1, dh: 0, s: 62, l: 58, a: 1 }; });
    case "port-copy": return change(() => { d.portrait = G.clone(d.swim); W.pose = "portrait"; W.sel.clear(); });
    case "port-blank": return change(() => { d.portrait = []; W.pose = "portrait"; W.sel.clear(); });
    case "port-del": if (confirm("Remove this pet's portrait drawing?")) change(() => { d.portrait = null; W.sel.clear(); }); return;
    case "clear": if (confirm("Clear the " + W.pose + " drawing? Undo can bring it back.")) change(() => { app.shapes.length = 0; W.sel.clear(); }); return;
    case "reset":
      if (!confirm("Put the " + baseName(W.kind) + " back to its built-in drawing? Undo can bring your drawing back.")) return;
      change(() => { W.pets[W.kind].def = G.clone(W.builtin[W.kind]); W.sel.clear(); });
      W.pets[W.kind].edited = false; changed();
      return;
    case "fx-auto": return change(() => { app.def.fx = null; });
    case "lock-sel": { const i = selIdx(); if (i.length === 1) lockSpot(el.dataset.spot, i[0]); return; }
    case "medal-auto": return change(() => { app.def.medal = null; });
    case "ref-load": return $("refFile").click();
    case "ref-del": delete (W.refs[W.kind] || {})[W.pose]; W.refDrag = false; autosave(); renderPanels(); editor.redraw(); return;
    case "ref-drag": W.refDrag = el.checked; if (W.refDrag) setTool("select"); return;
  }
}

function setTool(t) {
  if (t !== W.tool) editor.cancelDraft();
  W.tool = t;
  renderPanels();
  editor.redraw();
}
function setKind(k) {
  if (k === W.kind) return;
  editor.cancelDraft();
  W.kind = k; W.sel.clear(); W.pending = null;
  if (isHat(k)) W.pose = "swim";
  renderAll();
  editor.fit();
}
function setPose(p) { if (isHat(W.kind) && p === "portrait") { toast("A hat or prop has one drawing."); return; } W.pose = p; W.sel.clear(); editor.cancelDraft(); renderAll(); editor.fit(); }

let toastTimer = 0;
function toast(msg) {
  let el = document.querySelector(".toast");
  if (!el) { el = document.createElement("div"); el.className = "toast"; document.body.appendChild(el); }
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3800);
}

/* ---- wiring ---------------------------------------------------------------------- */
let editor, preview;

function wire() {
  $("toolbar").addEventListener("click", e => {
    const t = e.target.closest("[data-tool]"); if (t) setTool(t.dataset.tool);
    const p = e.target.closest("[data-pose]"); if (p) setPose(p.dataset.pose);
  });
  $("sideTabs").addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) { W.tab = b.dataset.tab; renderPanels(); } });
  $("petList").addEventListener("click", e => {
    const t = e.target.closest("[data-sec-toggle]");
    if (t) { const sec = t.closest(".pen-sec"); toggleSection(sec, sec.classList.contains("shut")); return; }
    const b = e.target.closest("[data-kind]"); if (b) setKind(itemKey(b.dataset.kind));
  });
  $("brush").addEventListener("input", e => { W.brush = Number(e.target.value) / 100; $("brushVal").textContent = e.target.value; });
  $("brushVal").textContent = Math.round(W.brush * 100);
  for (const [id, key] of [["tWater", "water"], ["tDead", "dead"], ["tCrown", "crown"], ["tFx", "fx"], ["tMedal", "medal"], ["tSnap", "snap"], ["tPlay", "play"]]) {
    $(id).checked = W[key];
    $(id).addEventListener("change", e => { W[key] = e.target.checked; editor.redraw(); renderLayers(); });
  }
  $("undoBtn").onclick = () => undo(false);
  $("redoBtn").onclick = () => undo(true);
  $("fitBtn").onclick = () => editor.fit();
  $("saveBtn").onclick = saveToRepo;
  $("folderBtn").onclick = () => pickSaveFolder();
  $("cloudBtn").onclick = () => useCloud(true);
  $("exportBtn").onclick = exportFile;
  $("openBtn").onclick = () => $("openFile").click();
  $("openFile").addEventListener("change", e => { if (e.target.files[0]) openFile(e.target.files[0]); e.target.value = ""; });
  $("themeBtn").onclick = () => {
    const cur = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("pet-studio-theme", next); } catch { }
    editor.redraw(); renderLayers();
  };
  $("poseNote").addEventListener("click", e => { const b = e.target.closest("[data-act]"); if (b) act(b.dataset.act, b); });

  /* side panel */
  const body = $("tabBody");
  body.addEventListener("click", e => {
    const pf = e.target.closest("[data-pf-op]");
    if (pf) return pathfinderSel(pf.dataset.pfOp);
    const b = e.target.closest("[data-act]");
    if (b && b.tagName === "BUTTON") return act(b.dataset.act, b);
    const pb = e.target.closest("[data-pact]");
    if (pb) {
      const key = pb.closest("[data-pk]").dataset.pk;
      if (pb.dataset.pact === "fill" || pb.dataset.pact === "stroke") { if (!W.sel.size) toast("Select shapes first."); else setShapeField(pb.dataset.pact, key); }
      else if (pb.dataset.pact === "del") change(() => { delete app.def.pal[key]; });
    }
  });
  body.addEventListener("input", e => {
    const t = e.target;
    if (t.dataset.f === "hue") { W.hue = Number(t.value); t.nextElementSibling.textContent = t.value; editor.redraw(); refreshSwatches(); return; }
    if ((t.dataset.f === "fo" || t.dataset.f === "so") && t.type === "range") {
      const f = t.dataset.f, v = Number(t.value) / 100;
      t.nextElementSibling.textContent = t.value + "%";
      begin();
      for (const i of W.sel) {
        const sh = app.shapes[i];
        if (!sh || sh.t === "eye" || !(f === "fo" ? sh.fill : sh.stroke)) continue;
        if (v >= 1) delete sh[f]; else sh[f] = v;
      }
      live();
      return;
    }
    if (t.dataset.f === "w" && t.type === "range") {
      t.nextElementSibling.textContent = Number(t.value).toFixed(1);
      begin();
      for (const i of W.sel) { const s = app.shapes[i]; if (s && s.t !== "eye") { s.w = Number(t.value) / 100; if (!s.stroke) s.stroke = app.lastStroke; } }
      W.brush = Number(t.value) / 100;
      live();
      return;
    }
    if (t.dataset.pf && t.type === "range") { t.nextElementSibling.textContent = t.value; setPalField(t.closest("[data-pk]").dataset.pk, t.dataset.pf, t.value, false); refreshSwatches(); return; }
    if (t.dataset.pf === "hex") { setPalField(t.closest("[data-pk]").dataset.pk, "hex", t.value, false); refreshSwatches(); return; }
    if (t.dataset.rf && t.type === "range") { app.ref[t.dataset.rf] = Number(t.value); t.nextElementSibling.textContent = t.value + (t.dataset.rf === "w" ? " r" : ""); editor.redraw(); return; }
  });
  body.addEventListener("change", e => {
    const t = e.target;
    if (t.dataset.f === "hue") return;
    if (t.dataset.f === "w" || t.dataset.f === "fo" || t.dataset.f === "so") { commit(); return; }
    if (t.dataset.f === "tryon") { W.tryOn = Number(t.value); editor.redraw(); return; }
    if (t.dataset.f === "behind") { change(() => { if (t.value === "1") app.def.behind = true; else delete app.def.behind; }); return; }
    if (t.dataset.f === "name") { const v = t.value.trim(); change(() => { if (v && v !== baseName(W.kind)) app.def.name = v.slice(0, 24); else app.def.name = ""; }); return; }
    if (t.dataset.lock) { lockSpot(t.dataset.lock, Number(t.value)); return; }
    if (t.dataset.f === "zone") { change(() => { app.def.zone = ZONES.includes(t.value) && t.value !== "surface" ? t.value : undefined; }); return; }
    if (t.dataset.f === "range") { const n = Number(t.value); if (isFinite(n)) change(() => { app.def.range = Math.max(0, Math.min(1, n / 100)); }); return; }
    if (t.dataset.f === "fxx" || t.dataset.f === "fxy") {
      const n = Number(t.value);
      if (isFinite(n)) change(() => { const s = fxSpot(app.def).slice(); s[t.dataset.f === "fxx" ? 0 : 1] = n; app.def.fx = s; });
      return;
    }
    if (["crs", "crr", "mds", "mdr"].includes(t.dataset.f)) {
      const n = Number(t.value), f = t.dataset.f;
      if (isFinite(n)) change(() => {
        if (f === "crs") app.def.crownScale = Math.max(0.2, Math.min(4, n / 100));
        else if (f === "mds") app.def.medalScale = Math.max(0.2, Math.min(4, n / 100));
        else app.def[f === "crr" ? "crownRot" : "medalRot"] = Math.max(-180, Math.min(180, n));
      });
      return;
    }
    if (t.dataset.f === "mdx" || t.dataset.f === "mdy") {
      const n = Number(t.value);
      if (isFinite(n)) change(() => { const s = medalSpot(app.def).slice(); s[t.dataset.f === "mdx" ? 0 : 1] = n; app.def.medal = s; });
      return;
    }
    if (t.dataset.f === "cx" || t.dataset.f === "cy") { const n = Number(t.value); if (isFinite(n)) change(() => { app.def.crown[t.dataset.f === "cx" ? 0 : 1] = n; }); return; }
    if (t.dataset.f) { setShapeField(t.dataset.f, t.value, t); return; }
    if (t.dataset.pf) {
      const key = t.closest("[data-pk]").dataset.pk;
      if (t.type === "range" || t.dataset.pf === "hex") { if (W.pending !== null) commit(); return; }
      setPalField(key, t.dataset.pf, t.value, true);
      return;
    }
    if (t.dataset.rf) { app.ref[t.dataset.rf] = Number(t.value); autosave(); editor.redraw(); return; }
    if (t.dataset.act === "ref-drag") { act("ref-drag", t); return; }
    if (t.id === "refFile" && t.files[0]) {
      const fr = new FileReader();
      fr.onload = () => {
        (W.refs[W.kind] || (W.refs[W.kind] = {}))[W.pose] = { src: fr.result, x: 0, y: W.pose === "swim" ? -0.4 : 0, w: 2, op: 0.45 };
        autosave(); renderPanels(); editor.redraw();
      };
      fr.readAsDataURL(t.files[0]);
    }
  });

  /* layers: click to select (a group row selects the group), drag to reorder */
  const layers = $("layers");
  let dragFrom = null;                                                /* { lo, hi, group } of the rows dragged */
  const ROW = "[data-i],[data-g]";
  const rangeOf = row => row.dataset.g ? { lo: Number(row.dataset.lo), hi: Number(row.dataset.top), group: true }
                                       : { lo: Number(row.dataset.i), hi: Number(row.dataset.i), group: false };
  layers.addEventListener("click", e => {
    const row = e.target.closest(ROW); if (!row) return;
    if (row.dataset.g && e.target.closest("[data-fold]")) {
      if (row.classList.contains("open")) W.openGroups.delete(row.dataset.g); else W.openGroups.add(row.dataset.g);
      renderLayers();
      return;
    }
    const r = rangeOf(row), ids = Array.from({ length: r.hi - r.lo + 1 }, (_, k) => r.lo + k);
    if (e.shiftKey || e.ctrlKey) { const on = ids.every(i => W.sel.has(i)); for (const i of ids) on ? W.sel.delete(i) : W.sel.add(i); }
    else { W.sel.clear(); for (const i of ids) W.sel.add(i); }
    renderPanels(); editor.redraw();
  });
  layers.addEventListener("dragstart", e => { const row = e.target.closest(ROW); dragFrom = row ? rangeOf(row) : null; });
  layers.addEventListener("dragover", e => {
    e.preventDefault();
    for (const r of layers.querySelectorAll(".drop-above")) r.classList.remove("drop-above");
    const row = e.target.closest(ROW); if (row) row.classList.add("drop-above");
  });
  layers.addEventListener("drop", e => {
    e.preventDefault();
    const row = e.target.closest(ROW), from = dragFrom;
    dragFrom = null;
    if (!row || !from) { renderLayers(); return; }
    const list = app.shapes, onto = rangeOf(row);
    if (onto.hi >= from.lo && onto.hi <= from.hi) { renderLayers(); return; }   /* dropped on itself */
    /* It lands just above the row it was dropped on (above the whole group, for a group
       row). A shape dropped on a group member's row joins that group; one dropped
       anywhere else leaves its own. A dragged group stays whole. */
    let target = list[onto.hi];
    const member = !onto.group && row.classList.contains("member");
    if (from.group && member) target = list[Number(layers.querySelector('[data-g="' + CSS.escape(target.g) + '"]').dataset.top)];
    change(() => {
      const moved = list.splice(from.lo, from.hi - from.lo + 1);
      if (!from.group) { if (member) moved[0].g = target.g; else delete moved[0].g; }
      list.splice(list.indexOf(target) + 1, 0, ...moved);
      W.sel = new Set(moved.map(m => list.indexOf(m)));
    });
  });

  /* keys */
  window.addEventListener("keydown", e => {
    const tag = e.target.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") { if (e.key === "Escape") e.target.blur(); return; }
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if (k === " ") { editor.space = true; e.preventDefault(); return; }
    if (editor.key(e)) { e.preventDefault(); return; }
    if (ctrl && k.toLowerCase() === "z") { e.preventDefault(); undo(e.shiftKey); return; }
    if (ctrl && k.toLowerCase() === "y") { e.preventDefault(); undo(true); return; }
    if (ctrl && k.toLowerCase() === "s") { e.preventDefault(); saveToRepo(); return; }
    if (ctrl && k.toLowerCase() === "d") { e.preventDefault(); duplicateSel(); return; }
    if (ctrl && k.toLowerCase() === "e") { e.preventDefault(); pathfinderSel("unite"); return; }
    if (ctrl && k.toLowerCase() === "g") { e.preventDefault(); if (e.shiftKey) ungroupSel(); else groupSel(); return; }
    if (ctrl && k.toLowerCase() === "c") { copySel(); return; }
    if (ctrl && k.toLowerCase() === "v") { paste(); return; }
    if (ctrl && k.toLowerCase() === "a") { e.preventDefault(); W.sel = new Set((app.shapes || []).map((_, i) => i)); renderPanels(); editor.redraw(); return; }
    if (ctrl) return;
    if (k === "Delete" || k === "Backspace") { deleteSel(); e.preventDefault(); return; }
    if (k === "Escape") { if (W.sel.size) { W.sel.clear(); renderPanels(); editor.redraw(); } else setTool("select"); return; }
    const tools = { v: "select", o: "ellipse", p: "poly", c: "pen", f: "free", l: "line", y: "eye" };
    if (tools[k.toLowerCase()]) { setTool(tools[k.toLowerCase()]); return; }
    if (k === "0") { editor.fit(); return; }
    if (k === "[" || k === "]") { reorder((k === "]" ? 1 : -1) * (e.shiftKey ? 2 : 1)); return; }
    if (k === "{" || k === "}") { reorder(k === "}" ? 2 : -2); return; }
    if (k === "m") { mirrorSel(); return; }
    if (k === "M") { duplicateSel(G.scaleM(0, 0, -1, 1)); return; }
    const step = e.shiftKey ? 0.05 : 0.01, arrows = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (arrows[k] && W.sel.size) { e.preventDefault(); nudge(...arrows[k]); }
  });
  window.addEventListener("keyup", e => { if (e.key === " ") editor.space = false; });
  window.addEventListener("beforeunload", e => { if (W.dirty && !reloading) { e.preventDefault(); e.returnValue = ""; } });
  $("updateGo").onclick = freshReload;
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(); });
}

function refreshSwatches() {
  for (const it of document.querySelectorAll(".pal-item")) it.querySelector(".sw").style.background = colourOf(app.def.pal, it.dataset.pk, W.hue);
  editor.redraw();
}

/* ---- updates --------------------------------------------------------------------
   The studio and the page modules it draws with, as published, read past every cache.
   A newer one shows a banner; Reload saves the draft, refetches every file (a plain
   reload can keep cached modules and mix two versions) and reloads. */
const STUDIO_FILES = ["./", "studio.js", "editor.js", "geom.js", "preview.js", "importer.js", "studio.css"];
let reloading = false;
async function publishedRevs() {
  const get = f => fetch(f + "?check=" + Date.now(), { cache: "no-store" }).then(r => r.ok ? r.text() : "").catch(() => "");
  const [st, cf] = await Promise.all([get("studio.js"), get("../js/config.js")]);
  return { studio: (/const REV = "([^"]+)"/.exec(st) || [])[1] || "", page: (/REV\s*=\s*"([^"]+)"/.exec(cf) || [])[1] || "" };
}
async function checkVersion() {
  const r = await publishedRevs();
  const studio = r.studio && r.studio !== REV, page = r.page && r.page !== C.REV;
  if (!studio && !page) return;
  $("updateRev").textContent = studio ? r.studio : "page " + r.page;
  $("updateNote").hidden = false;
}
async function freshReload() {
  clearTimeout(saveTimer);
  await writeDraft();
  const files = [...STUDIO_FILES, ...C.SITE_FILES.filter(f => f.startsWith("js/") || f.startsWith("pets/")).map(f => "../" + f)];
  await Promise.all(files.map(f => fetch(f, { cache: "reload" }).catch(() => { })));
  reloading = true;
  location.reload();
}

/* ---- the start note ------------------------------------------------------------ */
/* Where the art on screen came from, and how to make sure it is the latest before
   editing: an edit made on an old copy can undo someone else's work. */
const NOTE_SEEN = "pet-studio-note-seen";                         /* this tab already read the "loaded" note */
function startNote() {
  const el = $("startNote"), text = $("startText"), act = $("startAct"), name = W.dirHandle ? W.dirHandle.name : "";
  const hide = () => { el.hidden = true; }, seen = () => { try { sessionStorage.setItem(NOTE_SEEN, "1"); } catch { } };
  let msg, label = "", fn = null, quiet = false;
  if (W.loadedFrom === "reconnect") {
    msg = "Reconnect to " + name + " to load its latest art before you edit. Until then you see the site's art.";
    label = "Reconnect";
    fn = async () => { if (await W.dirHandle.requestPermission({ mode: "readwrite" }) === "granted") location.reload(); };
  } else if (W.loadedFrom === "folder" && W.target && W.target.data) {
    msg = isCloud() ? "Loaded the challenge's latest pet art from the cloud. If this studio was left open a while, reload before you edit."
                    : "Loaded the latest " + FOLDER_FILE + " from " + name + ". If this studio was left open a while, reload before you edit.";
    label = "Reload"; fn = () => { seen(); location.reload(); };
    try { quiet = sessionStorage.getItem(NOTE_SEEN) === "1"; } catch { }   /* just reloaded: the art is fresh */
  } else if (W.loadedFrom === "folder") {
    msg = "Editing the repo's pets.json in " + name + ". Pull the latest from GitHub first, so you start from the newest art.";
  } else {
    msg = "Before you edit, open the challenge's " + FOLDER_FILE + " so you start from the latest art: Folder\u2026, then pick its data folder.";
    label = "Choose folder"; fn = async () => { if (await pickSaveFolder()) hide(); };
  }
  text.textContent = msg;
  act.hidden = !fn; act.textContent = label; act.onclick = fn;
  $("startX").onclick = () => { if (W.loadedFrom === "folder") seen(); hide(); };
  el.hidden = quiet;
}

/* ---- start -------------------------------------------------------------------- */
async function start() {
  try { const t = localStorage.getItem("pet-studio-theme"); if (t) document.documentElement.dataset.theme = t; } catch { }
  $("rev").textContent = REV;
  W.builtin = importAll();
  for (const key of HAT_KEYS) W.builtin[key] = hatDef(importHat(key));
  resetItems();
  try { W.dirHandle = (await idb.get("dir")) || null; } catch { }
  let cloudOn = false;
  try { cloudOn = /[?&]cloud\b/.test(location.search) || !!(await idb.get("useCloud")); } catch { }
  if (cloudOn) await useCloud(false);
  $("cloudBtn").hidden = !(await cloudSignIn());
  let note = "";
  try { const obj = await readSaved(); loadFileObj(obj); W.base = itemsOf(obj); } catch (e) { note = "pets.json could not be read: " + (e.message || e); }
  try {
    const draft = await idb.get("draft");
    if (draft && draft.refs) W.refs = draft.refs;
    if (draft && draft.dirty && draft.base) {
      /* Only what was changed here comes back: an item the draft holds as the file had it
         keeps the file's version now (someone may have saved it since); one dropped back to
         built-in here goes back to built-in. */
      const was = draft.base, mine = draft.pets || {};
      for (const [key, def] of Object.entries(mine)) {
        const k = itemKey(key);
        if (canon(k, def) !== was[key]) { W.pets[k] = { def: normalize(def), edited: true }; W.touched.add(k); }
      }
      for (const key of Object.keys(was)) if (!(key in mine)) { takeTheirs(itemKey(key), undefined); W.touched.add(itemKey(key)); }
      W.dirty = true;
      note = "Unsaved work from last time is back. Save to repo when ready.";
    } else if (draft && draft.dirty) {                                  /* a draft from before studio 1.16.1 */
      /* It holds every drawn item, with no record of what was read: its items come in on top
         of the folder's, none counts as drawn, and Save asks before any of them replaces one. */
      for (const [k, def] of Object.entries(draft.pets || {})) W.pets[itemKey(k)] = { def: normalize(def), edited: true };
      W.dirty = true;
      note = "Unsaved work from last time is back. Save to repo when ready.";
    }
  } catch { }
  syncDefs();
  editor = new Editor($("editor"), app);
  preview = new Preview($("preview"), app);
  wire();
  renderAll();
  editor.fit();
  if (note) toast(note);
  startNote();
  setInterval(() => { watchFile().catch(() => { }); }, WATCH_MS);
  checkVersion();
  setInterval(() => { if (!document.hidden) checkVersion(); }, C.VERSION_CHECK_MS);
  window.STUDIO = { W, app, editor, petsJson, syncDefs, watchFile, saveToRepo, openFile, loadFileObj, itemsOf };   /* for checks from the console */
}

start();
