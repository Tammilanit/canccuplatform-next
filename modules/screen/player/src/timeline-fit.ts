/**
 * The coming hours' axis keeps its times apart (timeline.css): the server sends every hour's
 * time, but how wide a time is depends on the theme's font (a wide pixel face's digits run into
 * each other where a plain one's do not) and on the box, which only the browser knows. So when
 * two neighbours touch, every other hour's time is dropped (its tick stays), and then every third.
 */
import { scaleOf } from "./fit.js";
import { overflows } from "./rows-fit.js";

const AXIS = ".lanstage-widget--agenda_timeline .lanstage-widget__axis";
const OFF = "lanstage-widget__tick--off";
/** The air left between two times, in em: half a letter's height, so two reads as two. */
const GAP_EM = 0.5;
const STRIDES = [1, 2, 3, 4, 6];

/** Where a tick's text is drawn: its width is 0, so the text runs out of it. */
function textBox(tick: HTMLElement): DOMRect {
  const range = tick.ownerDocument.createRange();
  range.selectNodeContents(tick);
  return range.getBoundingClientRect();
}

/**
 * The scale the widget is drawn at (fit.ts `scaleOf`: Arcade's entrance): rects are drawn sizes,
 * a font size, a gap and a label's scroll width are layout sizes.
 */
const scaleIn = (el: Element): number => scaleOf(el.closest(WIDGET) ?? el);

function touching(ticks: readonly HTMLElement[]): boolean {
  const first = ticks[0] as HTMLElement;
  const gap = GAP_EM * parseFloat(getComputedStyle(first).fontSize) * scaleIn(first);
  const boxes = ticks.filter((t) => !t.classList.contains(OFF)).map(textBox);
  return boxes.some((b, i) => i > 0 && b.left < (boxes[i - 1] as DOMRect).right + gap);
}

export function fitTimelineAxis(root: ParentNode): void {
  for (const axis of root.querySelectorAll<HTMLElement>(AXIS)) {
    const ticks = [...axis.querySelectorAll<HTMLElement>(".lanstage-widget__tick")];
    // Not laid out yet: it waits for a tick on the page.
    if (ticks.length < 2 || axis.clientWidth === 0) continue;
    // The first time's width stands for the font: a web font that arrives late changes it.
    const width = textBox(ticks[0] as HTMLElement).width / scaleIn(axis);
    const key = `${String(axis.clientWidth)}:${String(Math.round(width))}:${axis.textContent}`;
    if (axis.dataset.fit === key) continue;
    for (const stride of STRIDES) {
      // The last hour always stays: the line's end. Where it lands beside the one before it, the
      // check below finds the two touching and the next stride tries again.
      ticks.forEach((t, i) => t.classList.toggle(OFF, i % stride !== 0 && i !== ticks.length - 1));
      if (!touching(ticks)) break;
    }
    axis.dataset.fit = key;
  }
}

/**
 * The coming hours never show a cut name (#981): the line's labels wrap inside their room, but
 * how much room a name needs depends on the theme's font and the box, which only the browser
 * knows. So once the line is laid out, a label that a clamp or an ellipsis cuts, one a small box
 * leaves out (its third lane), or one that runs past its lanes first drops the items' ranges
 * (`data-form="names"`), then turns the widget into its day schedule (timeline.css,
 * `data-form="list"`); its rows the box has no room for fold from the last.
 */
const WIDGET = ".lanstage-widget--agenda_timeline";
const SLOT_OFF = "lanstage-widget__slot--off";

const shown = (e: Element): boolean => getComputedStyle(e).display !== "none";
/**
 * Cut by its own box: a clamped name's hidden lines, or a range's ellipsis. A clamp hides whole
 * lines, so under half a letter's height is a face's metrics in a one-line box (2 px at 4K), not a cut.
 */
const cut = (e: Element): boolean =>
  e.scrollHeight > e.clientHeight + parseFloat(getComputedStyle(e).fontSize) / 2 ||
  e.scrollWidth > e.clientWidth + 1;

/** A stair label with room for a word or so: six letters' width at its own type. */
const roomy = (label: Element): boolean =>
  label.clientWidth >= 6 * parseFloat(getComputedStyle(label).fontSize);

function lineFits(widget: HTMLElement): boolean {
  if (overflows(widget)) return false;
  // A stair's rows stand in for the lanes, which are not drawn then (timeline-stair.css).
  const stair = widget.querySelector(".lanstage-widget__stair > li") !== null;
  // A box too short for even its first row over the axis: the day schedule, never a row on the hours.
  if (stair && stairOver(widget)) return false;
  // The lanes' own row is the bound, not the box's: under it are the marks and the hours, which a
  // label that runs past it would cover (the guard's axis check, #1109). foldStair keeps a stair's.
  const bottom = (
    (stair ? null : widget.querySelector(".lanstage-widget__lanes")) ?? widget
  ).getBoundingClientRect().bottom;
  const labels = stair ? ".lanstage-widget__stair-label" : ".lanstage-widget__span";
  const px = scaleOf(widget);
  return [...widget.querySelectorAll(labels)].every(
    (span) =>
      shown(span) &&
      span.getBoundingClientRect().bottom <= bottom + px &&
      // A stair's label is its own one line (placeStair): a name wider than its whole row ends in
      // "…" (the cascade's rule 7, #1088) while its room holds a word, so the Hours page stays a
      // timeline (frame 10b).
      (stair ? [span].filter((l) => !roomy(l)) : [...span.querySelectorAll(".lanstage-widget__name, .lanstage-widget__range")]) // prettier-ignore
        .filter(shown)
        .every((part) => !cut(part)),
  );
}

/**
 * How many web fonts are in: a face that arrives after the fit (a theme's own) makes the labels
 * wider without changing the box or its text.
 */
function fontsIn(doc: Document): number {
  let n = 0;
  doc.fonts.forEach((face) => {
    if (face.status === "loaded") n += 1;
  });
  return n;
}

const STAIR_OFF = "lanstage-widget__stair-row--off";

/** Whether a stair's last shown row runs onto the axis, or the widget out of its box. */
function stairOver(widget: HTMLElement): boolean {
  const axis = widget.querySelector(".lanstage-widget__axis");
  const last = [...widget.querySelectorAll(`.lanstage-widget__stair > li:not(.${STAIR_OFF})`)].at(-1); // prettier-ignore
  if (axis === null || last === undefined) return false;
  return last.getBoundingClientRect().bottom > axis.getBoundingClientRect().top + scaleOf(widget) || overflows(widget); // prettier-ignore
}

/**
 * A stair's rows the box has no room for fold from the last, one kept, as the day schedule's: in
 * a 640 × 450 box the fourth row ran onto the axis and pushed the footer out (brief E), and in the
 * Hours page's narrowest box, 640 × 360, the second drew its name and bar over the hours (#1419).
 */
function foldStair(widget: HTMLElement): void {
  const rows = [...widget.querySelectorAll<HTMLElement>(".lanstage-widget__stair > li")];
  for (let n = rows.length - 1; n >= 1 && stairOver(widget); n -= 1)
    rows[n]?.classList.add(STAIR_OFF);
}

/**
 * A stair's name beside its bar (frame 10b): the server picks its side by a guess at the name's
 * width, which only the browser knows. A name its room cuts takes the bar's other side, then the
 * bar's row from the bar's start (over the bar, the server's own last choice), then the whole
 * row; only a name wider than its row ends in "…" (#1088). A name over its bar marks the row
 * (timeline-stair.css: the bar drawn as the lanes' block, so the name reads in the text's colour,
 * #1644: white over Arcade's yellow bar).
 */
function placeStair(widget: HTMLElement): void {
  for (const row of widget.querySelectorAll<HTMLElement>(".lanstage-widget__stair > li")) {
    const bar = row.querySelector(".lanstage-widget__block");
    const label = row.querySelector<HTMLElement>(".lanstage-widget__stair-label");
    if (bar === null || label === null) continue;
    label.style.removeProperty("grid-column");
    label.style.removeProperty("text-align");
    row.classList.remove(STAIR_OVER);
    placeName(row, bar, label, scaleOf(widget));
    row.classList.toggle(STAIR_OVER, overBar(bar, label));
  }
}

const STAIR_OVER = "lanstage-widget__stair-row--over";

/** Whether the name's drawn text reaches over its bar. */
function overBar(bar: Element, label: HTMLElement): boolean {
  const range = label.ownerDocument.createRange();
  range.selectNodeContents(label);
  const [t, b] = [range.getBoundingClientRect(), bar.getBoundingClientRect()];
  return t.width > 0 && Math.min(t.right, b.right) - Math.max(t.left, b.left) > 1;
}

/** The name in the first room that holds it whole: after its bar, before it, over it, the row. */
function placeName(row: HTMLElement, bar: Element, label: HTMLElement, scale: number): void {
  if (label.scrollWidth <= label.clientWidth + 1) return;
  const n = getComputedStyle(row).gridTemplateColumns.split(" ").length;
  // A column's width in layout px, as the name's scroll width is; the bar's columns are ratios.
  const drawn = row.getBoundingClientRect();
  const width = drawn.width / scale / n;
  const b = bar.getBoundingClientRect();
  const first = Math.round(((b.left - drawn.left) / drawn.width) * n) + 1;
  const last = Math.round(((b.right - drawn.left) / drawn.width) * n);
  const need = label.scrollWidth;
  const rooms: [number, number, string][] = [
    [last + 1, n, "start"],
    [1, first - 1, "end"],
    [first, n, "start"],
    [1, n, "start"],
  ];
  const room = rooms.find(([a, z]) => z >= a && (z - a + 1) * width >= need - 1) ?? [1, n, "start"]; // prettier-ignore
  label.style.setProperty("grid-column", `${String(room[0])} / ${String(room[1] + 1)}`);
  label.style.setProperty("text-align", room[2]);
}

const SPAN_OFF = "lanstage-widget__span-text--off";

/**
 * The stair's "next N h" stands at the heading's line, at the box's right edge
 * (timeline-stair.css): in a box so narrow that the heading wraps (360 px wide, a portrait
 * screen's third) it lay over the heading's words (#1419), so it goes there. The subtitle and the
 * axis still say how many hours the line holds.
 */
function placeSpan(widget: HTMLElement): void {
  const span = widget.querySelector<HTMLElement>(".lanstage-widget__span-text");
  const title = widget.querySelector<HTMLElement>(".lanstage-widget__title");
  if (span === null || title === null) return;
  span.classList.remove(SPAN_OFF);
  if (!shown(span)) return;
  const a = textBox(title);
  const b = textBox(span);
  if (a.right > b.left && b.right > a.left && a.bottom > b.top && b.bottom > a.top)
    span.classList.add(SPAN_OFF);
}

export function fitTimelineForm(root: ParentNode): void {
  for (const widget of root.querySelectorAll<HTMLElement>(WIDGET)) {
    // Not laid out yet: it waits for a tick on the page.
    if (widget.clientHeight === 0) continue;
    const key = `${String(widget.clientWidth)}x${String(widget.clientHeight)}:${String(fontsIn(widget.ownerDocument))}:${widget.textContent}`;
    if (widget.dataset.formFit === key) continue;
    delete widget.dataset.form;
    const slots = [...widget.querySelectorAll<HTMLElement>(".lanstage-widget__slot")];
    for (const slot of slots) slot.classList.remove(SLOT_OFF);
    // The rows folded at the last fit shown first: hidden, placeStair found nothing to place.
    for (const row of widget.querySelectorAll(`.${STAIR_OFF}`)) row.classList.remove(STAIR_OFF);
    placeSpan(widget);
    placeStair(widget);
    foldStair(widget);
    // The ranges go first: each item's times stand on the axis under it, as a small box draws
    // the line (timeline.css), so the portrait hero keeps its line where its lanes are short.
    if (slots.length > 0 && !lineFits(widget)) widget.dataset.form = "names";
    if (slots.length > 0 && !lineFits(widget)) {
      widget.dataset.form = "list";
      // One row always stays: the first item says the most.
      while (overflows(widget) && slots.length > 1)
        (slots.pop() as HTMLElement).classList.add(SLOT_OFF);
    }
    widget.dataset.formFit = key;
  }
}
