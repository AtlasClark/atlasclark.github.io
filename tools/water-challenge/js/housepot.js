/* The house pot (rev 1.59.0): the foundation for the lottery (to come). Every stake a player
   loses to the house goes in, all of it, from the first casino game on (user choices 2026-12-07):
   - purse races, house races and the old races: the stake (shells, or a token race's cost)
     less what came back, when that is less (a purse under the fee loses the difference);
   - shell Plinko, the slots, the shell toss and 1v1 bets (rev 1.60.0): the stake less the payout, when less;
   - Blackjack: a hand's stake (the deal, plus a double) less what it paid; a hand left
     unfinished loses its whole stake.
   Wins come out of the house's own bank, never the pot, so the pot only grows (until the
   lottery pays from it). Shells and tokens are two pots. Nothing is stored: it is summed from
   everyone's records, so it counts back over all history, merges and undoes with the rest.
   Token Plinko buys a pet (and the Community Chest is its own pot), so it is not counted. */

import * as C from "./config.js";
import { S } from "./model.js";
import { spendsBy, todayKey } from "./util.js";
import { isSum } from "./compact.js";

const lost = (stake, back) => Math.max(0, (Number(stake) || 0) - (Number(back) || 0));

/* What p has lost to the house: { shell, token, byDay: { day: { shell, token } } }.
   skip: spend ids left out (results this page still hides). */
export function lostBy(p, skip) {
  const out = { shell: 0, token: 0, byDay: {} };
  const add = (s, cur, n) => {
    if (!(n > 0)) return;
    out[cur] += n;
    const d = String(s.at).slice(0, 10), b = out.byDay[d] || (out.byDay[d] = { shell: 0, token: 0 });
    b[cur] += n;
  };
  const left = s => skip && skip.has(s.id);
  for (const s of spendsBy(p, C.RACE_KIND)) {
    if (left(s)) continue;
    if (isSum(s)) { add(s, s.cur === "token" ? "token" : "shell", Number(s.lost) || 0); continue; }
    if (s.cur === "token") add(s, "token", lost(s.cost, s.won));
    else add(s, "shell", lost(s.bet, s.won));
  }
  for (const kind of [C.SPLINKO_KIND, C.SLOT.kind, C.TOSS.kind, C.DUEL.betKind])
    for (const s of spendsBy(p, kind)) if (!left(s)) add(s, "shell", isSum(s) ? Number(s.lost) || 0 : lost(s.bet, s.won));
  const deals = new Map();
  for (const s of spendsBy(p, C.BJ.kind)) if (s.role === "deal") deals.set(s.id, s);
  for (const s of spendsBy(p, C.BJ.kind)) {
    if (isSum(s)) { add(s, "shell", Number(s.lost) || 0); continue; }
    if (s.role !== "end") continue;
    const d = deals.get(s.hand);
    deals.delete(s.hand);
    if (!left(s)) add(s, "shell", lost((d ? Number(d.bet) || 0 : 0) + (Number(s.bet) || 0), s.won));
  }
  const now = Date.now();
  for (const d of deals.values())                                                      /* unfinished: lost once it is a while old */
    if (now - new Date(d.at).getTime() > 10 * 60000) add(d, "shell", Number(d.bet) || 0);
  return out;
}

/* The pot: { shell, token, today: { shell, token }, by: { name: { shell, token } } }.
   Memo per data version, day and the ids left out. */
let memo = { key: "", pot: null };
export function housePot(skip, day = todayKey()) {
  const key = S.dataVer + "|" + S.participants.length + "|" + day + "|" + (skip ? [...skip].sort().join(",") : "") + "|" + Math.floor(Date.now() / 600000);
  if (memo.key === key) return memo.pot;
  const pot = { shell: 0, token: 0, today: { shell: 0, token: 0 }, by: {} };
  for (const p of S.participants) {
    const l = lostBy(p, skip), t = l.byDay[day];
    pot.shell += l.shell; pot.token += l.token;
    if (t) { pot.today.shell += t.shell; pot.today.token += t.token; }
    if (l.shell || l.token) pot.by[p.name] = { shell: l.shell, token: l.token };
  }
  memo = { key, pot };
  return pot;
}
