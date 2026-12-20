/// <reference lib="dom" />
/**
 * The screens' layout guard (#1007): what a theme must never do to a screen's boxes, checked in
 * the browser on a rendered screen. The demo stack's guard run (modules/screen/test/stack/
 * guard.mjs) evaluates `layoutProblems` in each screen page, and the Theme studio's preview
 * (modules/theming/static/studio-guard.js) runs it on its screen frame and shows `layoutSummary`.
 * Playwright sends a function's text to the page, so `layoutProblems` closes over nothing.
 */

/** Which rule a problem breaks. */
// prettier-ignore
export type LayoutCheck = "cut" | "outside" | "headings" | "padding" | "marks" | "scale" | "clipped" | "axis" | "centre";

/**
 * The screens' type scale (#1030, docs/plans/issue-1030.md): every text in a box is one of these
 * sizes times the box's unit (`--lanstage-u`): meta, heading and row, band, title, number, display.
 */
export const TYPE_STEPS = [3.4, 4, 4.4, 5.5, 8, 16] as const;

export interface LayoutProblem {
  check: LayoutCheck;
  /** The box's region id, e.g. `top_games`. */
  box: string;
  /** The box as a person reads it: its heading's words, else its widget type. */
  name: string;
  /** The element: its first class and the start of its text. */
  element: string;
  detail: string;
}

/**
 * Every problem of the screen drawn in `doc` now. A box is a drawn region of `.lanstage-layout` and
 * the widget it shows; content is its text, line by line, and its images.
 */
export function layoutProblems(doc: Document = document): LayoutProblem[] {
  const layout = doc.querySelector(".lanstage-layout");
  if (layout === null) return [];
  const view = doc.defaultView;
  if (view === null) return [];
  const screen = layout.getBoundingClientRect();
  const short = Math.min(screen.width, screen.height);
  // A pixel of rounding either way, and the share of the short side a box keeps clear inside.
  const SLACK = 1;
  // TYPE_STEPS, repeated: Playwright sends this function's text alone. A size within half a pixel
  // of a step is on it (rounding of `calc()` at odd units).
  const STEPS = [3.4, 4, 4.4, 5.5, 8, 16];
  const EDGE = Math.max(3, short * 0.004);
  type Rect = { left: number; right: number; top: number; bottom: number };
  const problems: LayoutProblem[] = [];

  const css = (el: Element) => view.getComputedStyle(el);
  const seen = (el: Element) =>
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const words = (el: Element) => el.textContent.replace(/\s+/g, " ").trim();
  const label = (el: Element) => {
    const cls = [...el.classList][0] ?? el.tagName.toLowerCase();
    const text = words(el);
    return text === "" ? cls : `${cls} "${text.length > 28 ? `${text.slice(0, 27)}…` : text}"`;
  };
  const overlap = (a: Rect, b: Rect) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > SLACK &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > SLACK;
  const inside = (a: Rect, b: Rect) =>
    a.left >= b.left - SLACK &&
    a.right <= b.right + SLACK &&
    a.top >= b.top - SLACK &&
    a.bottom <= b.bottom + SLACK;
  /** The part of `a` inside `b`. */
  const within = (a: Rect, b: Rect): Rect => ({ left: Math.max(a.left, b.left), right: Math.min(a.right, b.right), top: Math.max(a.top, b.top), bottom: Math.min(a.bottom, b.bottom) }); // prettier-ignore
  const clips = (el: Element) => {
    const s = css(el);
    return s.overflowX !== "visible" || s.overflowY !== "visible";
  };
  /**
   * Text that moves on purpose, and so runs past its box at times: a stepping line that shows one
   * at a time, and what an endless animation moves along (the ticker's crawl, a theme's own); an
   * endless glow or pulse moves nothing.
   */
  const MOVES = ["transform", "translate", "left", "right", "marginLeft", "offsetDistance"];
  const endless = doc.getAnimations().flatMap((a) => {
    const effect = a.effect as KeyframeEffect | null;
    const target = effect?.target;
    if (a.playState !== "running" || effect?.getTiming().iterations !== Infinity) return [];
    const moves = effect.getKeyframes().some((k) => MOVES.some((m) => m in k));
    // A pseudo-element's motion (Arcade's body::before roll) reports its originating element as the
    // target but moves no real text. nodeType, not instanceof: the Studio hands in an iframe's
    // document, whose nodes are of another realm. An ancestor of the layout would exempt the screen.
    const pseudo = (effect as KeyframeEffect & { pseudoElement?: string | null }).pseudoElement;
    if (!moves || pseudo != null || target?.nodeType !== 1) return [];
    return layout.contains(target) && target !== layout ? [target] : [];
  });
  const moving = (el: Element) =>
    el.closest('[data-fit="step"], [data-fit="crawl"]') !== null ||
    endless.some((t) => t.contains(el));

  /**
   * Whether a box draws "…" where it cuts its text, across and at its foot: `text-overflow:
   * ellipsis` on a block box ends a line it cuts across (a flex or grid box draws none, whatever its
   * text-overflow says); a line clamp ends its last line, and only that: a clamped box whose line
   * runs on sideways is cut mid-letter (#1023, "World of Warcraft: F"). Chromium computes a clamped
   * `-webkit-box` as `flow-root`.
   */
  const dotsAcross = (s: CSSStyleDeclaration) =>
    s.textOverflow === "ellipsis" && !/flex|grid/.test(s.display);
  const dotsDown = (s: CSSStyleDeclaration) =>
    s.webkitLineClamp !== "none" && /-webkit-box|flow-root/.test(s.display);

  /**
   * Each line of `el`'s own text, and `el` itself for an image. A line's box holds the font's whole
   * ascent and descent, well above and below its letters: its middle 60 % is where they are.
   */
  const lines = (el: Element): Rect[] => {
    if (el.tagName === "IMG") return [el.getBoundingClientRect()];
    const out: Rect[] = [];
    for (const node of el.childNodes) {
      if (node.nodeType !== 3 || (node.textContent ?? "").trim() === "") continue;
      const range = doc.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        if (r.width === 0 || r.height === 0) continue;
        const pad = r.height * 0.2;
        out.push({ left: r.left, right: r.right, top: r.top + pad, bottom: r.bottom - pad });
      }
    }
    return out;
  };

  /**
   * A box's heading: the first title, heading or kicker in its top third ("Top games", a graph's
   * "Online · 24 h"). A claim's card (an announcement, a hot game) has a title of its own size: in
   * a box its label is its heading (#1023, the Info box), and the hero draws a claim its own way.
   */
  const headingOf = (widget: Element, role: string) => {
    const claim = widget.classList.contains("lanstage-is-claim");
    if (claim && role === "hero") return null;
    const top = widget.getBoundingClientRect();
    const kinds = claim
      ? ".lanstage-widget__kicker"
      : ".lanstage-widget__title, .lanstage-widget__heading, .lanstage-widget__kicker";
    return (
      [...widget.querySelectorAll(kinds)].find(
        (h) => seen(h) && h.getBoundingClientRect().top < top.top + top.height / 3,
      ) ?? null
    );
  };

  const boxes: { id: string; name: string; region: Element; widget: Element }[] = [];
  for (const region of layout.querySelectorAll(":scope > .lanstage-region")) {
    if ((region as HTMLElement).hidden || !seen(region)) continue;
    const widget = [...region.querySelectorAll(":scope > .lanstage-widget.lanstage-is-active")].at(
      -1,
    );
    if (widget === undefined || !seen(widget)) continue;
    const id =
      [...region.classList].find((c) => c.startsWith("lanstage-region--"))?.slice(17) ?? "";
    const type = [...widget.classList].find((c) => c.startsWith("lanstage-widget--"))?.slice(17);
    const heading = headingOf(widget, (region as HTMLElement).dataset.role ?? "");
    const name = (heading === null ? "" : words(heading)) || (type ?? id).replace(/_/g, " ");
    boxes.push({ id, name, region, widget });
  }

  const add = (
    check: LayoutCheck,
    box: { id: string; name: string },
    el: Element,
    detail: string,
  ) => problems.push({ check, box: box.id, name: box.name, element: label(el), detail });

  const marksOf = (widget: Element) => [
    ...widget.querySelectorAll(
      ".lanstage-rotation__bar, .lanstage-rotation__dot, .lanstage-rotation--ring, [role=progressbar], progress",
    ),
  ];

  for (const box of boxes) {
    const role = (box.region as HTMLElement).dataset.role ?? "";
    const card = box.widget.getBoundingClientRect();
    // A full-screen card and an overlay's bar are drawn over the layout, by their own measure.
    const over = box.id.startsWith("_") || role === "full" || role === "overlay";
    const frame = over ? card : box.region.getBoundingClientRect();
    if (!over && !inside(card, frame)) add("outside", box, box.widget, "its card reaches out of its place"); // prettier-ignore
    const texts = [...box.widget.querySelectorAll("*")].filter(
      (el) =>
        seen(el) &&
        !moving(el) &&
        (el.tagName === "IMG" ||
          [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== "")),
    );
    const marks = marksOf(box.widget).filter(seen);
    // The type scale holds in boxes: not over the layout, not in the stage, not on Ambient (its
    // large type over the background is no box), not in a hero claim drawn at hero size on purpose
    // (hero.css, tourney.css: no theme could fix it, #1256; a hero announcement steps on the scale)
    // or the hero's hot game (its frames' sizes, #1265), and only where the box has a unit.
    const unit = parseFloat(css(box.widget).getPropertyValue("--lanstage-u"));
    const ownSize = role === "hero" && ((box.widget.classList.contains("lanstage-is-claim") && /\blanstage-widget--(sting|title_card|photo|qr|countdown|tournament)\b/.test(box.widget.className)) || box.widget.classList.contains("lanstage-widget--hot_game")); // prettier-ignore
    const scaled = !over && role !== "backdrop" && unit > 0 && !layout.classList.contains("lanstage-layout--ambient") && !ownSize; // prettier-ignore
    let edgeHit: Element | undefined;
    // A list's items ending in "…": one nick too wide at the floor may (rule 7, #1088), no more.
    const dotted = new Map<Element, Element[]>();
    for (const el of texts) {
      // The lines its own clip hides are laid out past it, and drawn nowhere (a clamp's, #1023),
      // and so is the rest of a line it ends in "…" (#1088): whether it may hide them is the cut
      // check's, so a box around it is judged on what it draws.
      const own = el.getBoundingClientRect();
      const rects = clips(el) ? lines(el).filter((r) => overlap(r, own)).map((r) => within(r, own)) : lines(el); // prettier-ignore
      // Cut inside its own box: more text than the box shows, and no "…" to say so.
      const s = css(el);
      const px = parseFloat(s.fontSize);
      if (scaled && el.tagName !== "IMG" && !STEPS.some((n) => Math.abs(px - n * unit) <= 0.5))
        add("scale", box, el, `its text is ${String(Math.round(px))} px, off the type scale (${STEPS.map((n) => String(Math.round(n * unit))).join(", ")} px)`); // prettier-ignore
      // A box's number at the display step: the large hero's (#1030 D6) and the milestone box's, a
      // celebration (#1248, r5-04), only; in any other box it outshouts the screen.
      else if (scaled && el.classList.contains("lanstage-widget__big") && Math.abs(px - (STEPS.at(-1) ?? 0) * unit) <= 0.5 && !box.widget.matches("[data-large], .lanstage-widget--milestone")) // prettier-ignore
        add("scale", box, el, `its number is ${String(Math.round(px))} px, the display step, which only the large hero and the milestone box take`); // prettier-ignore
      // A glow cut into a rectangle by the text's own clip (#1088, r2-style.md: only ellipsized
      // text may clip): its blur reaches past the clip's padding box.
      const blur = Math.max(0, ...[...s.textShadow.matchAll(/px\s+[-\d.]+px\s+([\d.]+)px/g)].map((m) => parseFloat(m[1] ?? "0"))); // prettier-ignore
      if (blur > 0 && clips(el) && !dotsAcross(s)) {
        const r = el.getBoundingClientRect();
        const b = (side: string) => parseFloat(s.getPropertyValue(`border-${side}-width`));
        const pad = { left: r.left + b("left"), right: r.right - b("right"), top: r.top + b("top"), bottom: r.bottom - b("bottom") }; // prettier-ignore
        const range = doc.createRange();
        range.selectNodeContents(el);
        const glow = (t: DOMRect) => ({ left: t.left - blur / 2, right: t.right + blur / 2, top: t.top - blur / 2, bottom: t.bottom + blur / 2 }); // prettier-ignore
        if ([...range.getClientRects()].some((t) => t.width > 0 && !inside(glow(t), pad)))
          add("clipped", box, el, `its glow of ${String(blur)} px is cut at its own edge`);
      }
      if (clips(el) && dotsAcross(s) && el.scrollWidth > el.clientWidth + SLACK) { const k = el.closest("ul, ol") ?? box.widget; dotted.set(k, [...(dotted.get(k) ?? []), el]); } // prettier-ignore
      if (
        clips(el) &&
        ((el.scrollWidth > el.clientWidth + SLACK && !dotsAcross(s)) ||
          // A tall font's glyphs stand above and below a tight line; a hidden line takes a whole one.
          (el.scrollHeight > el.clientHeight + parseFloat(s.fontSize) / 2 && !dotsDown(s)))
      ) {
        add("cut", box, el, `its text is ${String(el.scrollWidth)}×${String(el.scrollHeight)} in a box of ${String(el.clientWidth)}×${String(el.clientHeight)}`); // prettier-ignore
        continue;
      }
      // Cut by a box around it: a line that runs past an ancestor that clips it.
      let cut = false;
      for (
        let a = el.parentElement;
        a !== null && a !== box.region.parentElement;
        a = a.parentElement
      ) {
        if (!clips(a)) continue;
        const clip = a.getBoundingClientRect();
        const sa = css(a);
        const across = rects.some(
          (r) => r.left < clip.left - SLACK || r.right > clip.right + SLACK,
        );
        const down = rects.some((r) => r.top < clip.top - SLACK || r.bottom > clip.bottom + SLACK);
        if ((across && !dotsAcross(sa)) || (down && !dotsDown(sa))) {
          add("cut", box, el, `${label(a)} cuts it off`);
          cut = true;
          break;
        }
      }
      if (cut) continue;
      // Past its card's edge where nothing clips it: over the border, into the gutter (#1023, an
      // Info box's body over its foot).
      if (!over && rects.some((r) => !inside(r, card))) {
        add("outside", box, el, "it runs past its box's edge");
        continue;
      }
      if (rects.some((r) => !inside(r, frame))) {
        add("outside", box, el, "it reaches out of its box");
        continue;
      }
      if (rects.some((r) => !inside(r, screen))) {
        add("outside", box, el, "it reaches off the screen");
        continue;
      }
      // The box's inner padding: content at its edge.
      const near = rects.some(
        (r) =>
          r.left - card.left < EDGE ||
          card.right - r.right < EDGE ||
          r.top - card.top < EDGE ||
          card.bottom - r.bottom < EDGE,
      );
      // An image as big as its box (a photo, a cover) is the box's own ground, not its content.
      const fills =
        el.tagName === "IMG" &&
        rects.some(
          (r) => r.right - r.left >= card.width * 0.9 && r.bottom - r.top >= card.height * 0.5,
        );
      if (near && !fills) edgeHit ??= el;
      // A progress bar or turn dots over text.
      for (const m of marks) {
        const mr = m.getBoundingClientRect();
        if (
          rects.some((r) => {
            const h = Math.min(r.bottom, mr.bottom) - Math.max(r.top, mr.top);
            return overlap(r, mr) && h > Math.min(r.bottom - r.top, mr.height) / 3;
          })
        ) {
          add("marks", box, el, `${label(m)} lies over it`);
          break;
        }
      }
    }
    for (const [, els] of dotted)
      if (els.length > 1) add("cut", box, els[0] ?? box.widget, `${String(els.length)} items of one list end in "…"`); // prettier-ignore
    if (edgeHit !== undefined && role !== "ticker")
      add("padding", box, edgeHit, `it runs to within ${EDGE.toFixed(0)} px of its box's edge`);
    // The marks over each other.
    for (let i = 0; i < marks.length; i++) {
      for (let j = i + 1; j < marks.length; j++) {
        const [a, b] = [marks[i], marks[j]];
        if (a === undefined || b === undefined || a.contains(b) || b.contains(a)) continue;
        if (overlap(a.getBoundingClientRect(), b.getBoundingClientRect()))
          add("marks", box, a, `it lies over ${label(b)}`);
      }
    }
  }

  /** Where a heading's first letters stand below its card's top: its first text's line. */
  const topOf = (h: Element, card: Rect) => {
    const walk = doc.createTreeWalker(h, 4 /* NodeFilter.SHOW_TEXT */);
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
      if ((n.textContent ?? "").trim() === "") continue;
      const range = doc.createRange();
      range.selectNodeContents(n);
      const r = [...range.getClientRects()].find((x) => x.height > 0);
      if (r !== undefined) return r.top - card.top;
    }
    return h.getBoundingClientRect().top - card.top;
  };

  // One look for every box heading: the first heading of each box, in family, size and weight,
  // and at one height in its box (#1023: Top games' stood lower than the others).
  const heads = boxes.flatMap((box) => {
    const role = (box.region as HTMLElement).dataset.role ?? "";
    const h = headingOf(box.widget, role);
    if (h === null || ["ticker", "header", "overlay", "full"].includes(role)) return [];
    const s = css(h);
    const top = topOf(h, box.widget.getBoundingClientRect());
    return [{ box, h, role, top, size: parseFloat(s.fontSize), look: `${s.fontFamily} ${s.fontSize} ${s.fontWeight}` }]; // prettier-ignore
  });
  const looks = new Map<string, number>();
  for (const { look } of heads) looks.set(look, (looks.get(look) ?? 0) + 1);
  const usual = [...looks].sort((a, b) => b[1] - a[1])[0]?.[0];
  for (const { box, h, look } of heads)
    if (look !== usual) add("headings", box, h, `its heading is ${look}, the others ${String(usual)}`); // prettier-ignore
  // The hero lays its own card out (its art band over its heading): only the boxes stand level. A
  // theme's tab around a heading moves it a pixel or two, a tenth of its size at most.
  const level = heads.filter((x) => x.role !== "hero" && x.look === usual);
  const near = (a: number, b: number, size: number) => Math.abs(a - b) <= Math.max(3, size * 0.15);
  const common = level
    .map((x) => ({ x, n: level.filter((y) => near(x.top, y.top, x.size)).length }))
    .sort((a, b) => b.n - a.n)[0]?.x;
  if (common !== undefined)
    for (const { box, h, top, size } of level) {
      if (near(top, common.top, size)) continue;
      const dy = Math.round(top - common.top);
      add("headings", box, h, `its heading stands ${String(Math.abs(dy))} px ${dy > 0 ? "below" : "above"} the others' in their boxes`); // prettier-ignore
    }
  return problems;
}

/**
 * Whether the screen in `doc` is still, so its layout can be judged: no box mid-turn, where the
 * outgoing and incoming widgets lie over each other, and nothing a fade, flap or a theme's entrance
 * still moves. Those take a second or two; what runs longer or for ever (a turn's bar filling, the
 * ticker's crawl, a glow) is part of the screen. Closes over nothing, as `layoutProblems`.
 */
export function screenStill(doc: Document = document): boolean {
  if (doc.querySelector(".lanstage-slot--in, .lanstage-slot--out") !== null) return false;
  return doc.getAnimations().every((a) => {
    const t = a.effect?.getComputedTiming();
    // The whole run, every repeat in it: `1s 200` runs as long as a glow (#1342).
    return a.playState !== "running" || t === undefined || !(Number(t.activeDuration) < 3000);
  });
}

/** What breaks, in a few short lines for the Theme studio's preview (#1007). */
export function layoutSummary(problems: LayoutProblem[]): string[] {
  const named = (check: LayoutCheck) => [
    ...new Set(problems.filter((p) => p.check === check).map((p) => p.name)),
  ];
  const list = (names: string[]) =>
    names.length === 1
      ? (names[0] ?? "")
      : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
  const lines: string[] = [];
  const heads = named("headings");
  if (heads.length > 0)
    lines.push(`Headings differ in ${String(heads.length)} ${heads.length === 1 ? "box" : "boxes"}: ${list(heads)}`); // prettier-ignore
  const say: [LayoutCheck, string][] = [
    ["cut", "Text is cut in"],
    ["clipped", "A glow is cut into a rectangle in"],
    ["outside", "Content spills out of"],
    ["padding", "Content touches the edge of"],
    ["marks", "Turn marks cover text in"],
    ["scale", "Text off the type scale in"],
  ];
  for (const [check, words] of say) {
    const names = named(check);
    if (names.length > 0) lines.push(`${words} ${list(names)}`);
  }
  return lines;
}
