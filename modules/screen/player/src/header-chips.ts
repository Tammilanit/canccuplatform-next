/**
 * The header's schedule chips (#1088; r2-style.md, Header: schedule chips; compose/chips.ts):
 * the clock's view carries every chip due, nearest first, and the header shows two at a time,
 * turning every 8 s on the server's clock (so every screen of a zone shows the same ones). A chip
 * never covers the date and time, and never takes the date's place (the lead's plan-vs-build
 * check: the frames show chip, date and time together): short of room the chips drop their
 * detail first, then the second chip goes (one at a time, turning, its detail back if it fits),
 * then the time steps down to the band step (in the half header at 1920 a wide face left no room
 * for the one chip), and with no room at all none shows.
 */
import { pageAt } from "./fit-cascade.js";
import { measureEpoch } from "./fit.js";

/** A chip's turn, as a list's page (the PO's rq2). */
export const CHIP_MS = 8000;
/** Chips side by side at most. */
const AT_ONCE = 2;
const AWAY = "data-chip-away";
const LEAN = "data-chips-lean";
const SMALL = "data-chips-small";

/** Whether two rectangles sit on one line: they share half the smaller one's height. */
const sameLine = (a: DOMRect, b: DOMRect): boolean =>
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= Math.min(a.height, b.height) / 2;

/**
 * Whether a shown chip wraps under, or runs into, the date and time, or pushes either onto a line
 * of its own: in the Dashboard's half header a chip and the date filled the line and the time
 * wrapped under them, out of the header's box (#1088, the stack's shot).
 */
function crowded(clock: HTMLElement, chips: HTMLElement[]): boolean {
  if (clock.scrollWidth > clock.clientWidth + 1) return true;
  const times = [
    ...clock.querySelectorAll(":scope > .canccu-widget__meta, :scope > .canccu-widget__big"),
  ]
    .map((t) => t.getBoundingClientRect())
    .filter((r) => r.width > 0);
  const line = times[times.length - 1];
  if (line !== undefined && times.some((t) => !sameLine(t, line))) return true;
  return chips.some((c) => {
    if (c.hasAttribute(AWAY)) return false;
    const r = c.getBoundingClientRect();
    if (line !== undefined && !sameLine(r, line)) return true;
    return times.some((t) => r.right > t.left + 1 && r.left < t.right - 1);
  });
}

/** Shows the `page`th `per` chips, the rest away. */
function show(chips: HTMLElement[], per: number, page: number): void {
  chips.forEach((c, i) => c.toggleAttribute(AWAY, Math.floor(i / per) !== page));
}

/** Whether every turn of `per` chips leaves the date and time clear. */
function fitsEvery(clock: HTMLElement, chips: HTMLElement[], per: number): boolean {
  for (let page = 0; page * per < chips.length; page += 1) {
    show(chips, per, page);
    if (crowded(clock, chips)) return false;
  }
  return true;
}

export function syncHeaderChips(root: ParentNode, now: number): void {
  for (const clock of root.querySelectorAll<HTMLElement>(".canccu-widget--clock")) {
    const chips = [...clock.querySelectorAll<HTMLElement>(":scope > .canccu-widget__chip")];
    if (chips.length === 0) {
      // An in-place redraw keeps the slot's attributes: with the last chip gone, the date the
      // chips took must come back.
      for (const mark of [LEAN, SMALL, "data-chips-none"]) clock.removeAttribute(mark);
      delete clock.dataset.chipsKey;
      continue;
    }
    if (clock.clientWidth === 0) continue;
    const turn = Math.floor(now / CHIP_MS);
    const key = `${String(clock.clientWidth)}:${String(chips.length)}:${String(turn)}:${measureEpoch()}`;
    if (clock.dataset.chipsKey === key) continue;
    clock.dataset.chipsKey = key;
    clock.removeAttribute("data-chips-none");
    // Two whole, two without their detail, one whole, one without its detail, the same with a
    // smaller time, then none: the same for every turn, so the header keeps its shape.
    const tries: [number, ...string[]][] = [[AT_ONCE], [AT_ONCE, LEAN], [1], [1, LEAN], [1, LEAN, SMALL]]; // prettier-ignore
    const fit = tries.find(([n, ...marks]) => {
      for (const mark of [LEAN, SMALL]) clock.toggleAttribute(mark, marks.includes(mark));
      return fitsEvery(clock, chips, n);
    });
    if (fit === undefined) for (const mark of [LEAN, SMALL]) clock.removeAttribute(mark);
    const per = fit?.[0] ?? 1;
    clock.toggleAttribute("data-chips-none", fit === undefined);
    show(chips, per, pageAt(now, CHIP_MS, Math.ceil(chips.length / per)));
  }
}
