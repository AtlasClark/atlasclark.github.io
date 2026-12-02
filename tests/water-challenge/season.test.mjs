/* Season standings attendance (rev 1.56.1): days played (days with a pour, the "Most days
   played" record) out of active days (weekdays on the board while on the roster and not away,
   plus any other day with a pour), so played never exceeds active. Fake people only. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { web, loadWeb } from "./lib/bridge.mjs";

const { model } = web;

test("season: days played out of active days", async () => {
  const { S } = await loadWeb([]);
  const pour = (d, oz = 20) => ({ eid: "e" + d, ts: d + "T10:00:00", date: d, oz, by: "t" });
  /* Mon 2026-11-02 .. Sun 2026-11-08 */
  const ada = { name: "Ada", color: "#111111", created: "2026-11-01", entries: ["2026-11-02", "2026-11-03", "2026-11-07"].map(d => pour(d)), spends: [], pets: {}, graves: {}, away: [] };
  const ben = { name: "Ben", color: "#222222", created: "2026-11-01", entries: ["2026-11-04", "2026-11-05", "2026-11-06"].map(d => pour(d)), spends: [], pets: {}, graves: {},
                away: [["2026-11-02", "2026-11-03"]] };
  const cy = { name: "Cy", color: "#333333", created: "2026-11-05", entries: ["2026-11-05"].map(d => pour(d)), spends: [], pets: {}, graves: {}, away: [] };
  S.participants = [ada, ben, cy]; model.dataChanged();
  const st = model.seasonStats().people;
  /* board days: Mon-Fri (someone poured each) and Sat the 7th */
  assert.deepEqual([st.Ada.logged, st.Ada.active, st.Ada.weekdaysPlayed, st.Ada.weekdays], [3, 6, 2, 5], "Ada: Mon, Tue and her Saturday, of 5 weekdays + that Saturday");
  assert.deepEqual([st.Ben.logged, st.Ben.active], [3, 3], "Ben's away Mon-Tue are left out");
  assert.deepEqual([st.Cy.logged, st.Cy.active], [1, 2], "Cy joined Thursday");
  for (const n of ["Ada", "Ben", "Cy"]) assert.ok(st[n].logged <= st[n].active, n + ": played never exceeds active");
  assert.equal(model.topOf(model.seasonStats(), "logged").name, "Ada", "most days played: a tie goes to the first");
});
