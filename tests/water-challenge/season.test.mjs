/* Season standings attendance (rev 1.56.0): days sat out count weekdays on the board while a
   person is on the roster and not away; weekends never count against anyone; days played
   (the "Most days played" record) are days with a pour. Fake people only. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { web, loadWeb } from "./lib/bridge.mjs";

const { model } = web;

test("season: days sat out out of the weekdays a person could play, and days played", async () => {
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
  assert.deepEqual([st.Ada.satOut, st.Ada.could, st.Ada.logged], [3, 5, 3], "Ada missed Wed-Fri; her Saturday pour counts as a day played");
  assert.deepEqual([st.Ben.satOut, st.Ben.could, st.Ben.logged], [0, 3, 3], "Ben's away Mon-Tue are left out");
  assert.deepEqual([st.Cy.satOut, st.Cy.could, st.Cy.logged], [1, 2, 1], "Cy joined Thursday");
  assert.equal(model.topOf(model.seasonStats(), "logged").name, "Ada", "most days played: a tie goes to the first");
});
