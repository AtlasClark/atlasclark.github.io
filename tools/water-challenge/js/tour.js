/* "Show me around" tours (rev 1.57.2): a spotlight on one part of the page at a time with a
   short card beside it. Steps: [{ el: () => Element | null, title, text }]; a step whose part
   is missing or hidden is skipped. Back / Next, arrow keys, Escape or the X closes. The
   page under the tour can't be clicked while it runs. */

let open = null;

const visible = el => !!el && el.isConnected && !el.closest("[hidden]") && el.getClientRects().length > 0;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const tourOpen = () => !!open;

export function startTour(steps, { done } = {}) {
  closeTour();
  const list = steps.filter(s => visible(s.el()));
  if (!list.length) return;
  const back = document.activeElement;
  const root = document.createElement("div");
  root.className = "tour";
  root.innerHTML = '<div class="tour-block"></div><div class="tour-hole" aria-hidden="true"></div>' +
    '<div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tourTitle" tabindex="-1">' +
      '<button type="button" class="tour-x" data-t="x" aria-label="Close the tour">&times;</button>' +
      '<p class="tour-step" id="tourStep"></p><h3 id="tourTitle"></h3><p class="tour-text" id="tourText"></p>' +
      '<div class="tour-acts"><button type="button" class="btn small muted" data-t="back">Back</button>' +
      '<button type="button" class="btn small primary" data-t="next">Next</button></div></div>';
  document.body.appendChild(root);
  if (still()) root.classList.add("still");
  const hole = root.querySelector(".tour-hole"), card = root.querySelector(".tour-card");
  open = { root, hole, card, list, i: 0, raf: 0, back, done };

  root.addEventListener("click", e => {
    const b = e.target.closest("[data-t]");
    if (!b) return;
    if (b.dataset.t === "x") closeTour(true);
    else if (b.dataset.t === "back") show(open.i - 1);
    else show(open.i + 1);
  });
  root.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); closeTour(true); }
    else if (e.key === "ArrowRight") { e.preventDefault(); show(open.i + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); show(open.i - 1); }
    else if (e.key === "Tab") {                                        /* keep focus inside the card */
      const f = [...card.querySelectorAll("button:not([hidden])")];
      const at = f.indexOf(document.activeElement);
      if (e.shiftKey && at <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && at === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });
  /* Follow the part on every frame, and also on scroll / resize: a background page gets no frames. */
  open.move = () => { if (open) place(); };
  addEventListener("scroll", open.move, true);
  addEventListener("resize", open.move);
  show(0);
  const tick = () => { if (!open) return; place(); open.raf = requestAnimationFrame(tick); };
  open.raf = requestAnimationFrame(tick);
}

export function closeTour(byUser = false) {
  if (!open) return;
  const o = open;
  open = null;
  cancelAnimationFrame(o.raf);
  removeEventListener("scroll", o.move, true);
  removeEventListener("resize", o.move);
  o.root.remove();
  if (o.back && o.back.focus) o.back.focus({ preventScroll: true });
  if (byUser && o.done) o.done();
}

function show(i) {
  const o = open;
  if (!o) return;
  if (i >= o.list.length) { closeTour(true); return; }
  o.i = Math.max(0, i);
  const s = o.list[o.i], el = s.el();
  o.card.querySelector("#tourStep").textContent = (o.i + 1) + " of " + o.list.length;
  o.card.querySelector("#tourTitle").textContent = s.title;
  o.card.querySelector("#tourText").innerHTML = s.text;
  o.card.querySelector("[data-t=back]").hidden = o.i === 0;
  o.card.querySelector("[data-t=next]").textContent = o.i === o.list.length - 1 ? "Done" : "Next";
  if (el) el.scrollIntoView({ block: "center", behavior: "auto" });      /* instant, so the spot is right at once; the hole slides */
  o.card.querySelector("[data-t=next]").focus({ preventScroll: true });
  place();
}

/* Each frame: the hole over the part (it may still be scrolling), the card below it, or above
   it, or pinned to the bottom of the screen when neither has room (and always on a phone). */
function place() {
  const o = open, el = o.list[o.i].el();
  if (!visible(el)) return;
  const r = el.getBoundingClientRect(), pad = 6, W = innerWidth, H = innerHeight;
  const top = Math.max(4, r.top - pad), bottom = Math.min(H - 4, r.bottom + pad);
  Object.assign(o.hole.style, { left: Math.max(4, r.left - pad) + "px", top: top + "px",
    width: Math.max(0, Math.min(W - 4, r.right + pad) - Math.max(4, r.left - pad)) + "px", height: Math.max(0, bottom - top) + "px" });
  const c = o.card, cw = c.offsetWidth, ch = c.offsetHeight, gap = 12;
  let x, y;
  if (W < 640) { x = 10; y = H - ch - 10; }
  else {
    x = Math.min(Math.max(12, r.left), W - cw - 12);
    if (bottom + gap + ch <= H - 8) y = bottom + gap;
    else if (top - gap - ch >= 8) y = top - gap - ch;
    else { y = H - ch - 12; x = W - cw - 16; }
  }
  c.style.left = x + "px"; c.style.top = y + "px";
}
