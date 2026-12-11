/**
 * The header's schedule chips (#1088; r2-style.md, Header: schedule chips; compose/chips.ts):
 * the clock's view carries every chip due, nearest first, and the header shows two at a time,
 * turning every 8 s on the server's clock (so every screen of a zone shows the same ones). A chip
 * never covers the date and time: short of room the chips drop their detail first, then the
 * second chip goes (one at a time, turning, its detail back if it fits), and with no room at all
 * none shows.
 */
import { pageAt } from "./fit-cascade.js";
import { measureEpoch } from "./fit.js";

/** A chip's turn, as a list's page (the PO's rq2). */
export const CHIP_MS = 8000;
/** Chips side by side at most. */
const AT_ONCE = 2;
const AWAY = "data-chip-away";

/** Whether a shown chip wraps under, or runs into, the date and time. */
function crowded(clock: HTMLElement, chips: HTMLElement[]): boolean {
  if (clock.scrollWidth > clock.clientWidth + 1) return true;
  const times = [
    ...clock.querySelectorAll(":scope > .canccu-widget__meta, :scope > .canccu-widget__big"),
  ]
    .map((t) => t.getBoundingClientRect())
    .filter((r) => r.width > 0);
  const line = times[0];
  return chips.some((c) => {
    if (c.hasAttribute(AWAY)) return false;
    const r = c.getBoundingClientRect();
    if (
      line !== undefined &&
      Math.abs(r.top + r.height / 2 - (line.top + line.height / 2)) > line.height / 2
    )
      return true;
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
    if (chips.length === 0 || clock.clientWidth === 0) continue;
    const turn = Math.floor(now / CHIP_MS);
    const key = `${String(clock.clientWidth)}:${String(chips.length)}:${String(turn)}:${measureEpoch()}`;
    if (clock.dataset.chipsKey === key) continue;
    clock.dataset.chipsKey = key;
    clock.removeAttribute("data-chips-lean");
    clock.removeAttribute("data-chips-none");
    // Two whole, two without their detail, one whole, one without its detail, then none.
    // Two whole, two without their detail, one whole, one without its detail, then none: the
    // same for every turn, so the header does not change its shape from turn to turn.
    const per = [AT_ONCE, 1].find((n) => {
      clock.removeAttribute("data-chips-lean");
      if (fitsEvery(clock, chips, n)) return true;
      clock.setAttribute("data-chips-lean", "");
      return fitsEvery(clock, chips, n);
    });
    clock.toggleAttribute("data-chips-none", per === undefined);
    show(chips, per ?? 1, pageAt(now, CHIP_MS, Math.ceil(chips.length / (per ?? 1))));
  }
}
