// Evaluated in a screen page by demo-screenshots-looks.mjs (#900): the layout's unit, each shown
// box and what it shows, the gutters between boxes, how far the header's text keeps from its box's
// edges, and any text a box cuts off at its top or foot. Playwright sends the function's text to
// the page, so it uses nothing from this module.
export function lookProbe() {
  const layout = document.querySelector(".lanstage-layout");
  const unit = parseFloat(
    getComputedStyle(layout.firstElementChild).getPropertyValue("--lanstage-u"),
  );
  const round = (n) => Math.round(n);
  const boxes = [];
  for (const el of layout.querySelectorAll(":scope > .lanstage-region")) {
    if (el.hidden) continue;
    const widget = [
      ...el.querySelectorAll(":scope > .lanstage-widget.lanstage-is-active"),
    ].at(-1);
    if (widget === undefined) continue;
    const r = el.getBoundingClientRect();
    const id = [...el.classList]
      .find((c) => c.startsWith("lanstage-region--"))
      .slice(17);
    const shows = [...widget.classList]
      .find((c) => c.startsWith("lanstage-widget--"))
      ?.slice(17);
    const box = {
      x: round(r.x),
      y: round(r.y),
      w: round(r.width),
      h: round(r.height),
    };
    boxes.push({ id, role: el.dataset.role ?? null, el, widget, box, shows });
  }
  const gutters = [];
  for (const a of boxes) {
    for (const b of boxes) {
      if (a === b || a.role === "full" || a.role === "overlay") continue;
      if (b.role === "full" || b.role === "overlay") continue;
      const A = a.el.getBoundingClientRect();
      const B = b.el.getBoundingClientRect();
      const across = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top) > 1;
      const down = Math.min(A.right, B.right) - Math.max(A.left, B.left) > 1;
      if (across && B.left >= A.right - 1) gutters.push({ a: a.id, b: b.id, px: round(B.left - A.right) }); // prettier-ignore
      if (down && B.top >= A.bottom - 1) gutters.push({ a: a.id, b: b.id, px: round(B.top - A.bottom) }); // prettier-ignore
    }
  }
  const texts = (root) =>
    [...root.querySelectorAll("*")].filter(
      (t) =>
        t.tagName === "IMG" ||
        [...t.childNodes].some(
          (n) => n.nodeType === 3 && n.textContent.trim() !== "",
        ),
    );
  const header = [];
  for (const b of boxes.filter((x) => x.role === "header")) {
    const w = b.widget.getBoundingClientRect();
    const rects = texts(b.widget)
      .map((t) => t.getBoundingClientRect())
      .filter((r) => r.width > 0);
    if (rects.length === 0) continue;
    const left = Math.min(...rects.map((r) => r.left)) - w.left;
    const right = w.right - Math.max(...rects.map((r) => r.right));
    header.push({
      what: `${b.id}'s ${b.shows}`,
      px: round(Math.min(left, right)),
    });
  }
  const cut = [];
  for (const b of boxes) {
    const w = b.widget.getBoundingClientRect();
    for (const t of texts(b.widget)) {
      const r = t.getBoundingClientRect();
      if (r.width === 0 || getComputedStyle(t).visibility === "hidden")
        continue;
      // A stepping ticker line (reduced motion) wraps its text taller than its one-line box on
      // purpose and shows one line at a time (ticker.ts), so its clip is not a cut-off.
      if (t.closest('.lanstage-widget__line[data-fit="step"]') !== null) continue;
      if (r.top < w.top - 1 || r.bottom > w.bottom + 1) {
        cut.push(`${b.id}: "${t.textContent.trim().slice(0, 24)}"`);
      }
    }
  }
  return {
    u: unit,
    boxes: boxes.map(({ id, role, box, shows }) => ({
      id,
      role,
      box,
      rect: `${box.x},${box.y} ${box.w}×${box.h}`,
      shows: shows ?? "-",
    })),
    gutters,
    header,
    cut,
  };
}
