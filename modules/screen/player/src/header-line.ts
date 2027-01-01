/**
 * Both header boxes read as one line (#1107, the PO): the logo, the event's name and subtitle, the
 * chips, the date and the clock each stand on the box's centre line. A row's `align-items: center`
 * centres line boxes, and where a face's capitals stand in its line box is the font's own:
 * Synthwave's date face sat a few pixels low. So once the header is laid out, each item is moved by
 * `translate` until its visual centre is the box's: a text's capitals' middle over its baseline, an
 * image's or a box's with its own ground or border its box's middle. A schedule chip's parts are
 * moved each (#1740): the words beside its pill stand in another face and on the chip's baseline,
 * and moved with the pill's words they stood 3 px high in Synthwave. The layout guard judges it by
 * the same rule (packages/ui, layout-guard-lines.ts, headerProblems). A portrait
 * header stacks its lines (logo.css), so it is left as laid out. A box mid-entrance is measured
 * once its entrance has ended: the arcade pack scales a box in (screen.css), and a scaled line box
 * against the font's unscaled metrics put Arcade's clock 2.4 px high for good.
 */
import { measureEpoch } from "./fit.js";

const HEADERS = '.lanstage-region[data-role="header"] > .lanstage-widget';
/** Under half a pixel is rounding, not an offset: no move. */
const SLACK = 0.5;

let pen: CanvasRenderingContext2D | null | undefined;

const ground = (s: CSSStyleDeclaration): boolean =>
  !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(s.backgroundColor) ||
  s.backgroundImage !== "none" ||
  parseFloat(s.borderTopWidth) > 0;

/** The middle of the capitals of `el`'s first line of its own text, or null without one. */
function capCentre(el: Element): number | null {
  const node = [...el.childNodes].find(
    (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "",
  );
  return node === undefined ? null : textCaps(node);
}

/** The middle of the capitals of a text node's first drawn line, or null where it is not drawn. */
function textCaps(node: Node): number | null {
  const el = node.parentElement;
  pen ??= document.createElement("canvas").getContext("2d");
  if (el === null || pen === null) return null;
  const range = document.createRange();
  range.selectNodeContents(node);
  const line = [...range.getClientRects()].find((r) => r.height > 0);
  if (line === undefined) return null;
  const s = getComputedStyle(el);
  pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  const m = pen.measureText("H");
  // A text's range box is its font's ascent and descent: the baseline is the ascent down.
  return line.top + m.fontBoundingBoxAscent - m.actualBoundingBoxAscent / 2;
}

/** An item's visual centre, as the guard reads it. */
function centreOf(item: HTMLElement): number {
  const r = item.getBoundingClientRect();
  if (item.tagName === "IMG" || ground(getComputedStyle(item))) return (r.top + r.bottom) / 2;
  const own = capCentre(item);
  if (own !== null) return own;
  for (const child of item.querySelectorAll("*")) {
    const c = capCentre(child);
    if (c !== null) return c;
  }
  return (r.top + r.bottom) / 2;
}

/** The first drawn words in `el` or under it (a chip's turn on show, not the one away). */
function firstCaps(el: Element): number | null {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
    const c = (n.textContent ?? "").trim() === "" ? null : textCaps(n);
    if (c !== null) return c;
  }
  return null;
}

const CHIP = "lanstage-widget__chip";

/** One move of the fit: an item or a chip's part by `dy`, a pill's words in its ground by `inner`. */
interface Move {
  el: HTMLElement;
  dy: number;
  inner?: number;
}

/**
 * A chip's parts' moves: a part with a ground (the pill) by its box, the others by their words.
 * The pill's words are moved within its ground, by its padding, so both stand on the line: in
 * Arcade's pixel face they sat 1.6 px above the pill's middle.
 */
function chipMoves(chip: HTMLElement, middle: number): Move[] {
  return ([...chip.children] as HTMLElement[]).flatMap((part): Move[] => {
    if (part.getClientRects().length === 0) return [];
    const r = part.getBoundingClientRect();
    const words = firstCaps(part);
    if (!ground(getComputedStyle(part)))
      return words === null ? [] : [{ el: part, dy: middle - words }];
    const box = (r.top + r.bottom) / 2;
    return [{ el: part, dy: middle - box, inner: words === null ? 0 : box - words }];
  });
}

/** Sets the moves: a `translate`, and a pill's words moved within it by its padding. */
function apply(m: Move): void {
  if (Math.abs(m.dy) > SLACK) m.el.style.translate = `0 ${m.dy.toFixed(1)}px`;
  if (m.inner === undefined || Math.abs(m.inner) <= SLACK) return;
  const s = getComputedStyle(m.el);
  const top = parseFloat(s.paddingTop);
  const both = top + parseFloat(s.paddingBottom);
  // The padding's sum kept, so the pill keeps its height and place; never below none.
  const moved = Math.min(both, Math.max(0, top + m.inner));
  m.el.style.paddingTop = `${moved.toFixed(1)}px`;
  m.el.style.paddingBottom = `${(both - moved).toFixed(1)}px`;
}

/** Takes an item's moves away, its chip's parts' too. */
function unmove(item: HTMLElement): void {
  const parts = item.classList.contains(CHIP) ? ([...item.children] as HTMLElement[]) : [];
  for (const el of [item, ...parts]) {
    el.style.removeProperty("translate");
    el.style.removeProperty("padding-top");
    el.style.removeProperty("padding-bottom");
  }
}

/** Boxes whose entrance is being waited for (fitHeaderLine). */
const waiting = new WeakSet<HTMLElement>();

/** A box's own animations still running that end: its turn's entrance; not a chip's endless pulse. */
function entering(box: HTMLElement): Animation[] {
  if (typeof box.getAnimations !== "function") return [];
  return box
    .getAnimations({ subtree: true })
    .filter((a) => a.playState === "running" && a.effect?.getComputedTiming().endTime !== Infinity);
}

export function fitHeaderLine(root: ParentNode): void {
  // The player hands its root, which is the layout itself: a search under it finds nothing.
  const layout =
    root instanceof HTMLElement && root.matches(".lanstage-layout")
      ? root
      : root.querySelector<HTMLElement>(".lanstage-layout");
  if (layout === null) return;
  const portrait = layout.clientHeight > layout.clientWidth;
  for (const box of root.querySelectorAll<HTMLElement>(HEADERS)) {
    const items = [...box.children] as HTMLElement[];
    const key = `${String(portrait)}:${String(box.clientWidth)}:${String(box.clientHeight)}:${box.textContent}:${items.map((i) => String(i.clientWidth)).join(",")}:${measureEpoch()}`; // prettier-ignore
    if (box.dataset.lineFit === key) continue;
    const moving = entering(box);
    if (moving.length > 0) {
      if (!waiting.has(box)) {
        waiting.add(box);
        void Promise.allSettled(moving.map((a) => a.finished)).then(() => {
          waiting.delete(box);
          fitHeaderLine(root);
        });
      }
      continue;
    }
    for (const item of items) unmove(item);
    box.dataset.lineFit = key;
    if (portrait || box.clientHeight === 0) continue;
    const card = box.getBoundingClientRect();
    const middle = (card.top + card.bottom) / 2;
    // Every move measured before any is made: a pill's padding would move nothing, but measuring
    // between writes lays the header out again for each item.
    const moves = items.flatMap((item): Move[] => {
      if (item.getClientRects().length === 0) return [];
      if (item.classList.contains(CHIP) && item.children.length > 0) return chipMoves(item, middle);
      return [{ el: item, dy: middle - centreOf(item) }];
    });
    moves.forEach(apply);
  }
}

/** The offline marker's width in its own font size (widgets.css): the clock's box keeps clear. */
const OFFLINE_EMS = "--lanstage-offline-ems";

/**
 * Offline, packages/ui's marker holds the top right corner at a width its words set; the Finnish
 * "ei yhteyttä klo 14.33 alkaen" ran past the 40 % of the short side the clock's box kept free and
 * covered half the time (#1644). Its width over its font size goes on `<body>`, where the marker
 * and `lanstage-is-offline` are (live.ts): its font follows the screen's short side, so the room
 * does too without measuring again.
 */
export function fitOfflineRoom(doc: Document): void {
  const body = doc.body as HTMLElement | null;
  if (body === null) return;
  const mark = body.querySelector<HTMLElement>(":scope > .lanstage-offline-marker");
  const px = mark === null ? 0 : parseFloat(getComputedStyle(mark).fontSize);
  const ems = px > 0 && mark !== null ? (mark.getBoundingClientRect().width / px).toFixed(3) : "";
  if (body.style.getPropertyValue(OFFLINE_EMS) === ems) return;
  if (ems === "") body.style.removeProperty(OFFLINE_EMS);
  else body.style.setProperty(OFFLINE_EMS, ems);
}
