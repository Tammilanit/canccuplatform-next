/// <reference lib="dom" />
/**
 * The layout guard's line checks (#1102, #1107), beside `layoutProblems` (layout-guard.ts), which
 * judges a box by its widget alone: a turning region's foot (its progress bar and page dots, the
 * region's own child) and a chart's axis labels, HTML or SVG, are judged here, and so is the
 * header's centre line. The demo stack's guard run (modules/screen/test/stack/guard.mjs) evaluates
 * each in the screen page beside `layoutProblems`; Playwright sends a function's text alone, so
 * each closes over nothing.
 */
import type { LayoutProblem } from "./layout-guard.js";

/**
 * A turning region's foot over its widget's text (`marks`), and an axis label that runs into
 * another text or comes within a third of its height of the next label on its line (`axis`): the
 * PO's chart in the Pulse hero at 2560 × 1440 (#1102), whose progress bar lay over its hours and
 * whose "06:00" and "09:00" ran together. An axis label is a graph's hour or a timeline's tick, or
 * any SVG text.
 */
export function axisProblems(doc: Document = document): LayoutProblem[] {
  const layout = doc.querySelector(".lanstage-layout");
  if (layout === null) return [];
  type Rect = { left: number; right: number; top: number; bottom: number };
  const problems: LayoutProblem[] = [];
  const seen = (el: Element) =>
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const words = (el: Element) => el.textContent.replace(/\s+/g, " ").trim();
  const label = (el: Element) => {
    const cls = [...el.classList][0] ?? el.tagName.toLowerCase();
    const text = words(el);
    return text === "" ? cls : `${cls} "${text.length > 28 ? `${text.slice(0, 27)}…` : text}"`;
  };
  /** Two boxes share more than a third of the smaller one's height and some width. */
  const over = (a: Rect, b: Rect) => {
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    return w > 1 && h > Math.min(a.bottom - a.top, b.bottom - b.top) / 3;
  };
  /** The text's own lines: a line's box holds the font's ascent and descent, its middle 60 %. */
  const lines = (el: Element): Rect[] => {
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
  const AXIS = ".lanstage-widget__hour, .lanstage-widget__tick";
  const isAxis = (el: Element) => el.matches(AXIS) || el.namespaceURI === "http://www.w3.org/2000/svg"; // prettier-ignore

  for (const region of layout.querySelectorAll(":scope > .lanstage-region")) {
    if ((region as HTMLElement).hidden || !seen(region)) continue;
    const widget = [...region.querySelectorAll(":scope > .lanstage-widget.lanstage-is-active")].at(
      -1,
    );
    if (widget === undefined || !seen(widget)) continue;
    const id =
      [...region.classList].find((c) => c.startsWith("lanstage-region--"))?.slice(17) ?? "";
    const type = [...widget.classList].find((c) => c.startsWith("lanstage-widget--"))?.slice(17);
    const box = { box: id, name: (type ?? id).replace(/_/g, " ") };
    const texts = [...widget.querySelectorAll("*")].flatMap((el) => {
      if (!seen(el)) return [];
      const rects = lines(el);
      return rects.length === 0 ? [] : [{ el, rects, axis: isAxis(el) }];
    });
    // The region's own foot: a widget's marks are layoutProblems' to judge.
    const foot = [...region.querySelectorAll(":scope > .lanstage-rotation > *")].filter(seen);
    for (const t of texts)
      for (const m of foot)
        if (t.rects.some((r) => over(r, m.getBoundingClientRect()))) {
          problems.push({ check: "marks", ...box, element: label(t.el), detail: `${label(m)} lies over it` }); // prettier-ignore
          break;
        }
    for (const a of texts.filter((t) => t.axis)) {
      const hit = texts.find((b) => {
        if (b.el === a.el || b.el.contains(a.el) || a.el.contains(b.el)) return false;
        if (a.rects.some((r) => b.rects.some((s) => over(r, s)))) return true;
        // Two labels of one axis on one line: a third of their height apart at least.
        if (!b.axis) return false;
        return a.rects.some((r) =>
          b.rects.some((s) => {
            const h = r.bottom - r.top;
            const sameLine = Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > h / 2;
            // A line's box holds 60 % of its height (lines): a third of the label's own height.
            const gap = (h / 0.6) * (1 / 3);
            return sameLine && s.left >= r.left && s.left - r.right < gap;
          }),
        );
      });
      if (hit !== undefined)
        problems.push({ check: "axis", ...box, element: label(a.el), detail: `it runs into ${label(hit.el)}` }); // prettier-ignore
    }
  }
  return problems;
}

/**
 * A header item off its box's centre line by more than 2 px (#1107, the PO): the logo, the event's
 * name and subtitle, the chips, the date and the clock read as one line. A text's visual centre is
 * the middle of its capitals over its baseline (a face's line box sits higher or lower in each
 * font, as Synthwave's date face's does); an image's and a box's with its own ground or border is
 * its box's middle. A schedule chip is judged by its parts, its pill by both its ground and its
 * words. A portrait screen's header stacks its lines, so it is not judged.
 */
export function headerProblems(doc: Document = document): LayoutProblem[] {
  const layout = doc.querySelector(".lanstage-layout");
  const view = doc.defaultView;
  if (layout === null || view === null) return [];
  const screen = layout.getBoundingClientRect();
  if (screen.height > screen.width) return [];
  const problems: LayoutProblem[] = [];
  const SLACK = 2;
  const css = (el: Element) => view.getComputedStyle(el);
  const seen = (el: Element) =>
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const words = (el: Element) => el.textContent.replace(/\s+/g, " ").trim();
  const label = (el: Element) => {
    const cls = [...el.classList][0] ?? el.tagName.toLowerCase();
    const text = words(el);
    return text === "" ? cls : `${cls} "${text.length > 28 ? `${text.slice(0, 27)}…` : text}"`;
  };
  const ground = (s: CSSStyleDeclaration) =>
    !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(s.backgroundColor) ||
    s.backgroundImage !== "none" ||
    parseFloat(s.borderTopWidth) > 0;
  const pen = doc.createElement("canvas").getContext("2d");
  /** The middle of the capitals of `el`'s first line, or null without text of its own. */
  const capCentre = (el: Element): number | null => {
    const node = [...el.childNodes].find((n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== ""); // prettier-ignore
    if (node === undefined || pen === null) return null;
    const range = doc.createRange();
    range.selectNodeContents(node);
    const line = [...range.getClientRects()].find((r) => r.height > 0);
    if (line === undefined) return null;
    const s = css(el);
    pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const m = pen.measureText("H");
    // A text's range box is its font's ascent and descent: the baseline is the ascent down.
    const baseline = line.top + m.fontBoundingBoxAscent;
    return baseline - m.actualBoundingBoxAscent / 2;
  };

  /** The middle of the capitals of the first drawn line of text in `el` or under it. */
  const firstCaps = (el: Element): number | null => {
    const walk = doc.createTreeWalker(el, 4);
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
      const host = n.parentElement;
      if (host === null || (n.textContent ?? "").trim() === "") continue;
      const c = capCentre(host);
      if (c !== null) return c;
    }
    return null;
  };
  /**
   * What a header item puts on the line, by name and middle. A chip's parts are judged each
   * (#1740): the pill's words, the text or the turn on show, the time and the detail stand in other
   * faces and places in the chip's row, where its first words alone let Synthwave's words beside
   * the pill stand 3 px high. A pill's ground is judged too.
   */
  const centres = (item: Element, r: DOMRect): [Element, number][] => {
    if (!item.classList.contains("lanstage-widget__chip") || item.children.length === 0) {
      const centre =
        item.tagName === "IMG" || ground(css(item))
          ? (r.top + r.bottom) / 2
          : (capCentre(item) ??
            capCentre([...item.querySelectorAll("*")].find((c) => capCentre(c) !== null) ?? item) ??
            (r.top + r.bottom) / 2);
      return [[item, centre]];
    }
    return [...item.children].flatMap((part): [Element, number][] => {
      const box = part.getBoundingClientRect();
      if (!seen(part) || box.height === 0) return [];
      const caps = firstCaps(part);
      return [
        ...(ground(css(part)) ? [[part, (box.top + box.bottom) / 2] as [Element, number]] : []),
        ...(caps === null ? [] : [[part, caps] as [Element, number]]),
      ];
    });
  };

  for (const region of layout.querySelectorAll(':scope > .lanstage-region[data-role="header"]')) {
    if ((region as HTMLElement).hidden || !seen(region)) continue;
    const widget = [...region.querySelectorAll(":scope > .lanstage-widget.lanstage-is-active")].at(
      -1,
    );
    if (widget === undefined || !seen(widget)) continue;
    const id =
      [...region.classList].find((c) => c.startsWith("lanstage-region--"))?.slice(17) ?? "";
    const type = [...widget.classList].find((c) => c.startsWith("lanstage-widget--"))?.slice(17);
    const card = widget.getBoundingClientRect();
    const middle = (card.top + card.bottom) / 2;
    for (const item of widget.children) {
      if (!seen(item) || item.getClientRects().length === 0) continue;
      const r = item.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      for (const [el, centre] of centres(item, r)) {
        const dy = centre - middle;
        if (Math.abs(dy) > SLACK)
          problems.push({ check: "centre", box: id, name: (type ?? id).replace(/_/g, " "), element: label(el), detail: `its middle stands ${Math.abs(dy).toFixed(1)} px ${dy > 0 ? "below" : "above"} the box's centre line` }); // prettier-ignore
      }
    }
  }
  return problems;
}
