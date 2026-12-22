/* Keeping players' files small (rev 1.66.0), pure: no page and no saving (store.js runs it on
   every load and save, shop.js hands it over with setCompactor).

   Games of pure chance write a record per play, and nothing reads those one by one once the day
   is past. So a day more than LOG.keep days old becomes ONE record per game, and a month that
   ended more than LOG.month days ago becomes one per game too:
     { id: "sum:<game>:<YYYY-MM-DD or YYYY-MM>", at (its last play), kind, sum (plays), ... totals }
   The kind, `bet`, `won`, `cost` and `chest` are the same fields a single play has, so every
   balance adds up as before; `lost` is the house pot's share, `best` / `bestAt` the biggest win,
   `wins` the plays won, `tiers` shards given (Plinko repeats) or combines made (fuse), by rarity.
   Folded: shell Plinko, slots, the toss, 1v1 bets, blackjack (deal + end), house races, token
   Plinko that brought no new pet and won no chest, combines, complaints.
   Purse races, training, tricks and the exchange stay one by one (stats and prices are worked
   out from each of them; energy and the daily limit bound them), but lose what they repeat.

   Two pages can't count a play twice: once a day (or month) has its total, single plays of that
   game and day are dropped wherever they come back from (a page that loaded before the fold).
   The fold runs inside the save, on the merged record, so the total has every play in it. */

import * as C from "./config.js";
import { shiftKey } from "./util.js";

export const isSum = s => !!s && s.sum !== undefined;
/* Plays a record stands for. */
export const plays = s => isSum(s) ? Number(s.sum) || 0 : 1;

const num = v => Number(v) || 0;
const dayOf = s => String(s.at).slice(0, 10);

/* The game a single play folds under, "" for a record that stays. */
export function gameOf(s) {
  if (s.kind === C.RACE_KIND) return s.house ? (s.cur === "token" ? "housetoken" : "house") : "";
  if (s.kind === "plinko") return !s.fresh && !s.revived && !(s.chest && num(s.chest.won) > 0) ? "plinko" : "";
  return [C.SPLINKO_KIND, C.SLOT.kind, C.TOSS.kind, C.DUEL.betKind, C.BJ.kind, C.GRIPE.kind, "fuse"].includes(s.kind) ? s.kind : "";
}
const SUM_ID = /^sum:([a-z]+):(\d{4}-\d{2}(?:-\d{2})?)$/;

/* One record for `list` (plays and day totals of one game, oldest first). */
function total(game, span, list, tierOf) {
  const first = list[0], out = { id: "sum:" + game + ":" + span, at: String(list[list.length - 1].at), kind: first.kind, sum: 0 };
  const add = (k, v) => { if (v) out[k] = Math.round((num(out[k]) + v) * 100) / 100; };
  const best = (won, at) => { if (won > num(out.best)) { out.best = won; out.bestAt = String(at).slice(0, 10); } };
  const tier = (t, n) => { if (t >= 0 && n) { out.tiers = out.tiers || C.PET_BINS.map(() => 0); out.tiers[t] += n; } };
  if (first.kind === C.RACE_KIND) Object.assign(out, { pet: C.RACE_HOUSE, house: true, cur: game === "housetoken" ? "token" : "shell" });
  if (first.kind === "plinko") Object.assign(out, { pet: C.PET_NO_PET, bin: C.CHEST });
  const deals = new Map();
  for (const s of list) if (s.kind === C.BJ.kind && s.role === "deal") deals.set(s.id, num(s.bet));
  for (const s of list) {
    if (s.kind !== "fuse") add("cost", num(s.cost));
    add("bet", num(s.bet)); add("won", num(s.won));
    if (s.chest) out.chest = { add: num(out.chest && out.chest.add) + num(s.chest.add), won: 0 };
    if (isSum(s)) {
      out.sum += num(s.sum); add("lost", num(s.lost)); add("wins", num(s.wins)); add("chestN", num(s.chestN)); add("empty", num(s.empty));
      if (num(s.best)) best(num(s.best), s.bestAt);
      if (Array.isArray(s.tiers)) s.tiers.forEach((n, t) => tier(t, num(n)));
      continue;
    }
    if (s.kind === C.BJ.kind) {
      if (s.role === "deal") { out.sum++; continue; }
      const stake = num(deals.get(s.hand)) + num(s.bet);
      deals.delete(s.hand);
      add("lost", Math.max(0, stake - num(s.won))); add("wins", ["bj", "win", "five"].includes(s.res) ? 1 : 0); best(num(s.won), s.at);
      continue;
    }
    out.sum++;
    if (s.kind === "fuse") tier(num(s.tier), 1);
    else if (s.kind === "plinko") { if (s.chest) add("chestN", 1); else if (num(s.pet) >= 0 && s.pet !== null) tier(tierOf(num(s.pet)), 1); else add("empty", 1); }
    else if (s.kind !== C.GRIPE.kind) {
      add("lost", Math.max(0, num(game === "housetoken" ? s.cost : s.bet) - num(s.won)));
      add("wins", num(s.won) > num(s.bet) ? 1 : 0); best(num(s.won), s.at);
    }
  }
  for (const left of deals.values()) add("lost", left);            /* hands left unfinished lose their stake */
  return out;
}

/* Fields an old record repeats or only needed while its race was live. The result, the stakes
   and what stats and prices are worked out from all stay. */
const SLIM = [C.RACE_KIND, "plinko", "shard", C.TRAIN.kind, C.TRAIN.treatKind, C.TRAIN.crewKind, C.TRICK_KIND, C.DUEL.kind, C.MARKET.kind];
const LIVE_ONLY = ["st", "vst", "tr", "vtr", "hue", "vhue", "seed", "secs", "t", "lead"];
function slim(s) {
  if (isSum(s) || !SLIM.includes(s.kind)) return s;
  const o = Object.assign({}, s);
  delete o.by;
  if (o.cost === 0) delete o.cost;
  if (s.kind === C.RACE_KIND && !s.house && s.on === s.pet) delete o.on;
  if (s.kind === "plinko") { delete o.was; if (!o.revived) delete o.revived; }
  if (s.kind === C.DUEL.kind) for (const f of LIVE_ONLY) delete o[f];
  return Object.keys(o).length === Object.keys(s).length ? s : o;
}

/* The list with every play already in a total dropped, and past challenges (their race, if any,
   has its own record) and replaced crews with it. fold: also make the totals that are due.
   Returns the same list when nothing changed. */
export function compact(list, { fold = false, today, tierOf = () => -1 }) {
  if (!Array.isArray(list) || !list.length) return list;
  const cut = shiftKey(today, -C.LOG.keep), old = s => dayOf(s) < cut;
  const have = new Set(), dealDay = new Map();
  let crew = null;
  for (const s of list) {
    if (!s) continue;
    if (isSum(s)) have.add(s.id);
    if (s.kind === C.BJ.kind && s.role === "deal") dealDay.set(s.id, dayOf(s));
    if (s.kind === C.TRAIN.crewKind && old(s) && (!crew || String(s.at) >= String(crew.at))) crew = s;
  }
  const spanOf = s => { const m = isSum(s) && SUM_ID.exec(s.id); return m ? m[2] : s.kind === C.BJ.kind && s.role === "end" ? dealDay.get(s.hand) || dayOf(s) : dayOf(s); };
  const groupOf = s => { const m = isSum(s) && SUM_ID.exec(s.id); return m ? m[1] : isSum(s) ? "" : gameOf(s); };
  const monthCut = shiftKey(today, -C.LOG.month), monthDone = m => m + "-31" < monthCut;
  const out = [], due = new Map();
  let changed = false;
  for (const s of list) {
    if (!s) { changed = true; continue; }
    if (old(s) && ((s.kind === C.DUEL.kind && s.role !== "take") || (s.kind === C.TRAIN.crewKind && s !== crew))) { changed = true; continue; }
    const g = groupOf(s);
    if (!g) { const t = fold && old(s) ? slim(s) : s; if (t !== s) changed = true; out.push(t); continue; }
    const span = spanOf(s), month = span.slice(0, 7);
    if ((!isSum(s) && have.has("sum:" + g + ":" + span)) || (span.length > 7 && have.has("sum:" + g + ":" + month))) { changed = true; continue; }
    const to = span.length === 7 ? "" : monthDone(month) ? month : isSum(s) || !(span < cut) ? "" : span;
    if (!fold || !to) { out.push(s); continue; }
    const key = g + ":" + to;
    if (!due.has(key)) due.set(key, { g, to, list: [] });
    due.get(key).list.push(s);
  }
  for (const { g, to, list: l } of due.values()) {
    if (l.length < 2) { out.push(...l); continue; }                 /* a single play is as short as its total */
    changed = true;
    l.sort((a, b) => String(a.at) < String(b.at) ? -1 : String(a.at) > String(b.at) ? 1 : 0);
    out.push(total(g, to, l, tierOf));
  }
  if (!changed) return list;
  return out.sort((a, b) => String(a.at) < String(b.at) ? -1 : String(a.at) > String(b.at) ? 1 : 0);
}
