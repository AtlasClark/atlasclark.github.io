/* Pet Studio preview strip: the pet as the page shows it, drawn by the page's own
   drawCritter / drawPortrait. A swimming glass, a close-up, the drowned pose and
   the Pets-tab icon at four hues. */

import { drawCritter, drawPortrait, drawHeadstone, drawCoin, drawMedal } from "../js/art.js";
import { drawPile } from "../js/pile.js";
import { defs, hats, hatSvgFrom, fxSpot, anchorY, zoneOf, restY, bodyBox } from "../js/petdefs.js";
import { drawEffect, drawDecor, decorBehind } from "../js/cosmetics.js";
import { UNDERWATER_TINT, SWIM_RANGE, WALL_GAP_R, FLOOR_GAP, PILE } from "../js/config.js";
import { bounds } from "./geom.js";

const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export class Preview {
  constructor(cv, app) {
    this.cv = cv; this.ctx = cv.getContext("2d"); this.app = app;
    this.layer = document.createElement("canvas"); this.lctx = this.layer.getContext("2d");
    this.t0 = performance.now(); this.last = 0; this.svgs = new Map();
    new ResizeObserver(() => this.resize()).observe(cv.parentElement);
    this.resize();
    const loop = now => {
      if (!document.hidden && now - this.last > 32) { this.last = now; this.draw((now - this.t0) / 1000); }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  resize() {
    const r = this.cv.parentElement.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1; this.w = r.width; this.h = r.height;
    for (const c of [this.cv, this.layer]) { c.width = Math.round(r.width * this.dpr); c.height = Math.round(r.height * this.dpr); }
  }

  /* One glass: water to `level`, the pet drawn by fn(ctx, surfaceY), tinted below the surface. */
  glass(x, y, w, h, level, fn, label, edgeUnder) {      /* edgeUnder: the outline goes under fn's drawing */
    const { ctx, lctx: L, dpr } = this;
    const surf = y + h * (1 - level), rad = Math.min(14, w * 0.12);
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x, y, w, h, [rad * 0.5, rad * 0.5, rad, rad]); ctx.clip();
    ctx.fillStyle = css("--panel-2"); ctx.fillRect(x, y, w, h);
    const g = ctx.createLinearGradient(0, surf, 0, y + h);
    g.addColorStop(0, "rgba(96,178,232,.55)"); g.addColorStop(1, "rgba(40,120,190,.75)");
    ctx.fillStyle = g; ctx.fillRect(x, surf, w, y + h - surf);
    ctx.restore();

    L.setTransform(1, 0, 0, 1, 0, 0); L.clearRect(0, 0, this.layer.width, this.layer.height);
    L.setTransform(dpr, 0, 0, dpr, 0, 0);
    L.save(); L.beginPath(); L.rect(x - 40, 0, w + 80, y + h); L.clip();
    fn(L, surf);
    L.restore();
    if (UNDERWATER_TINT) {
      L.save(); L.beginPath(); L.rect(x, surf, w, y + h - surf); L.clip();
      L.globalCompositeOperation = "source-atop"; L.globalAlpha = UNDERWATER_TINT;
      L.fillStyle = "#3d8fc4"; L.fillRect(x, surf, w, y + h - surf);
      L.restore();
    }
    const edge = () => { ctx.strokeStyle = css("--line-2"); ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(x, y, w, h, [rad * 0.5, rad * 0.5, rad, rad]); ctx.stroke(); };
    if (edgeUnder) edge();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(this.layer, 0, 0); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!edgeUnder) edge();
    this.label(label, x + w / 2, y + h + 14);
  }
  /* A hat: a close-up on one pet (moving parts are easy to see there), worn by a few
     pets in glasses, then the page's icons at their real sizes. */
  drawHat(t, top, gh) {
    const { ctx, w: W, app } = this, hatKey = app.kind;
    const kinds = [app.tryOn ? app.tryOn.kind : 0, 11, 1, 26].filter((k, i, a) => a.indexOf(k) === i).slice(0, 3);
    const gw = Math.min(104, gh * 0.7), r = Math.min(gw * 0.26, 30);
    let x = 14;
    /* the close-up frames the hat itself: its box fills most of the frame, the pet below is cut off */
    const bw = Math.min(260, gh * 1.45), def = defs[kinds[0]] || defs[0], spot = def.crown || [0, -1], ks = def.crownScale || 1;
    const shapes = hats[hatKey] && hats[hatKey].shapes || [];
    const hb = shapes.length ? bodyBox({ swim: shapes }, false, true) : { x0: -0.5, x1: 0.5, top: -1, bottom: 0 };
    const hw = Math.max(0.2, hb.x1 - hb.x0) * ks, hh = Math.max(0.2, hb.bottom - hb.top) * ks;
    const R = Math.min(bw * 0.78 / hw, gh * 0.78 / hh);
    const hx = (hb.x0 + hb.x1) / 2 * ks * R, hy = (hb.top + hb.bottom) / 2 * ks * R;   /* hat middle, from the crown spot */
    ctx.save();
    ctx.fillStyle = css("--panel-2"); ctx.strokeStyle = css("--line");
    ctx.beginPath(); ctx.roundRect(x, top, bw, gh, 12); ctx.fill(); ctx.stroke(); ctx.clip();
    drawCritter(ctx, x + bw / 2 - hx - spot[0] * R, top + gh / 2 - hy - spot[1] * R, R, 0, true, false, kinds[0], app.hue % 360, hatKey);
    ctx.restore();
    this.label("close-up", x + bw / 2, top + gh + 14);
    x += bw + 18;
    kinds.forEach((k, i) => {
      this.glass(x, top, gw, gh, 0.5, (L, s) => {
        drawCritter(L, x + gw / 2, s + Math.sin(t * 2.1 + i) * r * 0.05, r, Math.sin(t * 1.3 + i) * 0.06, true, false, k, (app.hue + i * 97) % 360, hatKey);
      }, i ? "" : "on pets");
      x += gw + 12;
    });
    x += 14;
    const svg = hatSvgFrom(hats[hatKey], 26, 17, "x");
    let img = this.svgs.get(svg);
    if (!img) { img = new Image(); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ')); this.svgs.clear(); this.svgs.set(svg, img); }
    const sizes = [[78, 51], [26, 17], [20, 13], [15, 10]], cy = top + gh / 2;
    ctx.fillStyle = this.css("--panel-2"); ctx.strokeStyle = this.css("--line");
    const boxW = sizes.reduce((a, s) => a + s[0] + 18, 6);
    if (x + boxW < W) {
      ctx.beginPath(); ctx.roundRect(x, top + 8, boxW, gh - 16, 12); ctx.fill(); ctx.stroke();
      let ix = x + 12;
      for (const [w, h] of sizes) { if (img.complete && img.naturalWidth) ctx.drawImage(img, ix, cy - h / 2, w, h); ix += w + 18; }
      this.label("page icons, real sizes", x + boxW / 2, top + gh + 14);
    }
  }
  /* The headstone in drained glasses and as the Pets-tab mark; the coin in the bank
     pile on a glass floor and as the small icons. */
  drawProp(top, gh) {
    const { ctx, w: W, app } = this;
    let x = 14;
    const t = performance.now() / 1000;
    if (String(app.kind).startsWith("decor:")) {                   /* a cup item, in glasses at three levels */
      const key = app.kind.slice(6), gw = Math.min(104, gh * 0.53), gH = Math.min(gh, gw * 1.93 + 7);
      [0.25, 0.6, 0.92].forEach((lv, i) => {
        if (x + gw > W - 8) return;
        const gy = top + gh - gH;
        this.glass(x, gy, gw, gH, lv, (L, s) => drawDecor(L, key, { x: x + 4, y: gy + 3, W: gw - 8, H: gH - 7 }, () => s, t), i ? "" : "in the glass, three levels",
                   !decorBehind(key));
        x += gw + 12;
      });
      return;
    }
    if (String(app.kind).startsWith("effect:")) {                  /* a particle, as its effect uses it */
      const key = app.kind.slice(7), gw = Math.min(150, gh * 1.1), r = Math.min(gh * 0.24, 34);
      [app.hue, (app.hue + 120) % 360].forEach((h, i) => {
        if (x + gw > W - 8) return;
        this.glass(x, top, gw, gh, 0.5, (L, s) => {
          drawCritter(L, x + gw / 2, s, r, 0, false, false, 0, h, false);
          drawEffect(L, key, x + gw / 2, s - r * 0.45, r, t, h, "front");
        }, i ? "" : "the effect on a pet");
        x += gw + 12;
      });
      return;
    }
    if (app.kind === "medal") {                                    /* worn by a few pets, then the icon */
      const gw = Math.min(120, gh * 0.85), r = Math.min(gh * 0.26, 34);
      [0, 9, 16].forEach((k, i) => {
        if (x + gw > W - 90) return;
        this.glass(x, top, gw, gh, 0.5, (L, s) => drawCritter(L, x + gw / 2, s, r, Math.sin(t * 1.3 + i) * 0.05, false, false, k, (app.hue + i * 120) % 360, false, null, true),
                   i ? "" : "worn the day after a win");
        x += gw + 12;
      });
      const size = 40, iy = top + (gh - size) / 2;
      ctx.fillStyle = this.css("--panel-2"); ctx.strokeStyle = this.css("--line");
      ctx.beginPath(); ctx.roundRect(x, iy, size, size, 10); ctx.fill(); ctx.stroke();
      ctx.save(); ctx.translate(x, iy); ctx.scale(size / 60, size / 60); drawMedal(ctx, 30, 42, 70); ctx.restore();
      this.label("icon", x + size / 2, top + gh + 14);
      return;
    }
    if (app.kind === "grave") {
      const gw = Math.min(104, gh * 0.7), r = Math.min(gw * 0.26, 30);
      [0, 120, 240].forEach((dh, i) => {
        this.glass(x, top, gw, gh, 0, L => drawHeadstone(L, x + gw / 2, top + gh - FLOOR_GAP, r, (app.hue + dh) % 360), i ? "" : "drained glasses");
        x += gw + 12;
      });
      x += 14;
      const size = Math.min(66, gh - 8), iy = top + (gh - size) / 2;
      ctx.fillStyle = this.css("--panel-2"); ctx.strokeStyle = this.css("--line");
      ctx.beginPath(); ctx.roundRect(x, iy, size, size, 12); ctx.fill(); ctx.stroke();
      ctx.save(); ctx.translate(x, iy); ctx.scale(size / 60, size / 60); drawHeadstone(ctx, 30, 50, 26, 210); ctx.restore();
      this.label("Pets tab", x + size / 2, top + gh + 14);
      return;
    }
    const gw = Math.min(110, gh * 0.53);                              /* bank pile stages on a glass floor */
    PILE.at.s.forEach((sh, i) => {                                 /* tokens hold at their top stage past its end */
      const n = PILE.at.t[Math.min(i, PILE.at.t.length - 1)];
      if (x + gw > W - 8) return;
      this.glass(x, top, gw, gh, 0.35, L => drawPile(L, x + gw / 2, top + gh, gw - 8, gh - 7, Math.max(0, 0.212 * gw - 4), n, sh),
                 n + " / " + sh);
      x += gw + 10;
    });
    const cy = top + gh / 2;
    for (const d of [56, 16, 11]) {
      if (x + d > W - 8) break;
      drawCoin(ctx, x + d / 2, cy, d);
      x += d + 16;
    }
    this.label("icons", x - 40, top + gh + 14);
  }
  css(n) { return css(n); }

  label(t, x, y) {
    const ctx = this.ctx;
    ctx.fillStyle = css("--muted"); ctx.font = "11px Segoe UI, system-ui, sans-serif"; ctx.textAlign = "center";
    ctx.fillText(t, x, y); ctx.textAlign = "left";
  }

  draw(t) {
    const { ctx, dpr, w: W, h: H, app } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = css("--panel"); ctx.fillRect(0, 0, W, H);
    const k = app.kind, hue = app.hue, crown = app.crown, top = 10, gh = H - 34;
    if (k == null) return;
    if (app.isProp) { this.drawProp(top, gh); return; }
    if (app.isHat) { this.drawHat(t, top, gh); return; }

    /* swimming, at glass size */
    const gw = Math.min(110, gh * 0.72), r1 = Math.min(gw * 0.26, 30);
    let x = 14;
    /* the page's swim rule: the range set for this pet, narrowed by its reach */
    const sway = Math.sin(t * 0.55), face = Math.cos(t * 0.55) >= 0 ? -1 : 1;
    const b = app.def ? bounds(app.def.swim.filter(q => q.show !== "dead")) : null, reach = b ? Math.max(-b.x0, b.x1) * r1 : r1;
    const amp = Math.max(0, Math.min(gw * SWIM_RANGE * app.range, gw / 2 - reach - r1 * WALL_GAP_R));
    /* where it lives (zone), at low, half and full water, with the page's bob for that zone */
    const z = zoneOf(app.def), floor = top + gh - FLOOR_GAP;
    const bob = z === "bottom" ? -Math.abs(Math.sin(t * 1.6 * Math.PI)) * r1 * 0.06 : z === "middle" ? Math.sin(t * 1.3) * r1 * 0.12
              : z === "air" ? Math.sin(t * 2 * Math.PI * 0.32) * r1 * 0.07 : Math.sin(t * 2.1) * r1 * 0.05;
    [0.15, 0.5, 0.92].forEach((lv, i) => {
      this.glass(x, top, gw, gh, lv, (L, s) => {
        const px = x + gw / 2 + sway * amp, py = anchorY(app.def, r1, s, floor, true) + bob;
        L.save(); L.translate(px, py); L.scale(face, 1);
        drawCritter(L, 0, 0, r1, z === "surface" ? Math.sin(t * 1.3) * 0.06 : 0, crown, false, k, hue, false, null, app.medal);
        L.restore();
      }, "");
      x += gw + (i < 2 ? 8 : 18);
    });
    this.label("in the glass: low, half, full", (14 + x - 18) / 2, top + gh + 14);   /* centred under all three */

    /* close-up */
    const cw = Math.min(170, gh * 1.15), r2 = Math.min(gh * 0.26, 34);
    this.glass(x, top, cw, gh, 0.5, (L, s) => {
      const cy = anchorY(app.def, r2, s, top + gh - FLOOR_GAP, true) + Math.sin(t * 2.1) * r2 * 0.04, spot = app.fx && app.def ? fxSpot(app.def) : null;
      if (spot) drawEffect(L, "aura", x + cw / 2 + spot[0] * r2, cy + spot[1] * r2, r2, t, hue, "back");
      drawCritter(L, x + cw / 2, cy, r2, Math.sin(t * 1.3) * 0.05, crown, false, k, hue, false, null, app.medal);
      if (spot) drawEffect(L, "sparkles", x + cw / 2 + spot[0] * r2, cy + spot[1] * r2, r2, t, hue, "front");
    }, "close-up" + (crown ? ", crowned" : "") + (app.fx ? ", effects" : "") + (app.medal ? ", medal" : ""));
    x += cw + 18;

    /* drowned: upside down on the bottom, as the glass rests it */
    this.glass(x, top, gw, gh, 0.7, (L) => {
      drawCritter(L, x + gw / 2, restY(app.def, r1, top + gh - FLOOR_GAP, true), r1, Math.PI, false, true, k, hue, false);
    }, "drowned");
    x += gw + 26;

    /* the Pets-tab icon, as the page draws it */
    const size = Math.min(66, (gh - 8) / 1.05), iy = top + (gh - size) / 2;
    if (x + size <= W - 8) {
      ctx.fillStyle = css("--panel-2"); ctx.strokeStyle = css("--line");
      ctx.beginPath(); ctx.roundRect(x, iy, size, size, 12); ctx.fill(); ctx.stroke();
      const s = size / 60;
      ctx.save(); ctx.translate(x, iy); ctx.scale(s, s);
      drawPortrait(ctx, 30, 42, 20, k, hue, true);
      ctx.restore();
      this.label("Pets tab", x + size / 2, top + gh + 14);
    }
  }
}
