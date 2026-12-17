/* Luck (rev 1.61.0; user choices 2026-12-07: the casino back to its house edge, plus a luck
   system that grows per player as they play, a little over break-even at full luck).
   Luck fills from shells lost on the house games (house races in shells, shell Plinko, 1v1
   bets) and from goal days; a win takes off its profit, and a win paying `resetAt` times the stake or
   more uses it all up. It
   never changes a result: it raises what a payout is worth (boost x luck), so the odds shown
   stay true. Worked out from the records, from `since` on, so it merges and undoes like the
   rest; each paying record keeps the luck it was paid with (`luck`, in %). */

import * as C from "./config.js";
import { S, dailyTotals, personalGoal, metGoal } from "./model.js";
import { todayKey } from "./util.js";
import { adjOf } from "./adjust.js";

const L = C.LUCK;
/* Records luck counts: house races staked in shells, shell Plinko, 1v1 bets. */
export const luckGame = s => (s.kind === C.RACE_KIND && s.house && s.cur !== "token") || s.kind === C.SPLINKO_KIND || s.kind === C.DUEL.betKind;
const day = s => String(s.at).slice(0, 10);

/* p's luck now: { pts, share (0..1), from (the day it last reset, or since), goals, lost }.
   skip = ids of results not shown yet on this page (so the meter can't tell a result early). */
const memo = new WeakMap();
export function luckOf(p, skip) {
  const ids = skip && skip.size ? [...skip].sort().join(",") : "";
  const key = S.dataVer + "|" + (p.spends || []).length + "|" + (p.entries || []).length + "|" + todayKey() + "|" + ids;
  const m = memo.get(p);
  if (m && m.key === key) return m.v;
  /* One timeline: a lost stake adds, a win takes off its profit, a finished goal day adds perGoal, a win of
     resetAt x the stake or more empties it; kept within 0..full at every step (so a run of small wins at full
     luck wears it down and nothing is banked past full). */
  const ev = (p.spends || []).filter(s => luckGame(s) && day(s) >= L.since && !(ids && skip.has(s.id)))
    .map(s => ({ at: String(s.at), bet: Number(s.bet) || 0, won: Number(s.won) || 0 }));
  for (const s of adjOf(p, "luck")) if (!(ids && skip.has(s.id))) ev.push({ at: String(s.at), set: Number(s.pts) || 0 });   /* an admin sets it (rev 1.65.0) */
  const by = dailyTotals(p), today = todayKey();
  for (const d in by) if (d >= L.since && d < today && by[d] > 0 && metGoal(by[d], personalGoal(p, d))) ev.push({ at: d + "T23:59:59", goal: true });
  ev.sort((x, y) => x.at < y.at ? -1 : x.at > y.at ? 1 : 0);
  let pts = 0, from = L.since, goals = 0, lost = 0;
  for (const e of ev) {
    if (e.set !== undefined) pts = e.set;
    else if (e.goal) { pts += L.perGoal; goals++; }
    else if (e.bet > 0 && e.won >= L.resetAt * e.bet) { pts = 0; from = e.at.slice(0, 10); goals = 0; lost = 0; continue; }
    else { pts += (e.bet - e.won) * L.perShell; lost += e.bet - e.won; }
    pts = Math.max(0, Math.min(L.full, pts));
  }
  const v = { pts, share: pts / L.full, from, goals, lost };
  memo.set(p, { key, v });
  return v;
}
/* What luck adds to a payout in `game` ("race", "splinko", "duel"), 0..boost. */
export const luckBoost = (p, game, skip) => (L.boost[game] || 0) * luckOf(p, skip).share;
/* A payout with p's luck on it, to the nearest shell (0 stays 0). */
export const luckPay = (p, pay, game, skip) => pay > 0 ? Math.round(pay * (1 + luckBoost(p, game, skip)) + 1e-9) : 0;
/* The luck to keep on a record, in %. */
export const luckPct = p => Math.round(luckOf(p).share * 100);
