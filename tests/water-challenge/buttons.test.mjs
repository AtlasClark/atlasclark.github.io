/* Button legibility (rev 1.57.1): .btn text is white, so the base rule must carry its own fill.
   Without it a plain .btn (no primary / muted / danger) fell back to the browser's pale grey
   and its white text could not be read (the What's new button, blackjack, the trick slots). */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CSS = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tools/water-challenge/app.css"), "utf8");

test("the base .btn rule has white text on a fill of its own", () => {
  const m = CSS.match(/(^|\n)\.btn \{([^}]*)\}/);
  assert.ok(m, "base .btn rule");
  assert.match(m[2], /color:\s*#fff/);
  assert.match(m[2], /background:\s*#[0-9a-f]{3,6}/i, "a plain .btn needs a dark fill");
});

test("filled accent buttons and the selected tab use the darkened accent", () => {
  assert.match(CSS, /\.btn\.primary \{ background: var\(--accent-btn\); \}/);
  assert.match(CSS, /\.tab\[aria-selected="true"\] \{ background: var\(--accent-btn\)/);
  assert.match(CSS, /:root \{ --accent-btn: color-mix\(/);
});

test("buttons filled with a player's glass colour darken it for white text (rev 1.57.3)", () => {
  for (const sel of [".btn.quick", "#plinkoDrop", "#trGo"]) {
    const m = CSS.match(new RegExp(sel.replace(/[.#]/g, c => "\\" + c) + " \{ background: ([^;]+);"));
    assert.ok(m, sel);
    assert.match(m[1], /color-mix\(in srgb, var\(--pc, var\(--accent\)\) 52%, #000\)/, sel);
  }
  assert.doesNotMatch(CSS, /background: var\(--pc\);/, "no bare player colour behind white text");
});
