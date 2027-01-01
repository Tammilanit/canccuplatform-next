/**
 * The header's schedule chips (#1088; r2-style.md, Header: schedule chips; compose/chips.ts):
 * the clock's view carries every chip due, nearest first, and the header shows two at a time,
 * turning every 8 s on the server's clock (so every screen of a zone shows the same ones). A chip
 * never covers the date and time, and never takes the date's place (the lead's plan-vs-build
 * check: the frames show chip, date and time together): short of room the chips drop their
 * detail first, then the second chip goes (one at a time, turning, its detail back if it fits),
 * then the time steps down to the band step (in the half header at 1920 a wide face left no room
 * for the one chip), then a Finals tag goes (#1730), and with no room at all none shows.
 */
import { pageAt } from "./fit-cascade.js";
import { measureEpoch } from "./fit.js";
import { pageMs } from "./times.js";

/** A chip's turn, as a list's page (the PO's rq2), at the event's pace (times.ts). */
export const CHIP_MS = 8000;
/** Chips side by side at most. */
const AT_ONCE = 2;
const AWAY = "data-chip-away";
const LEAN = "data-chips-lean";
const SMALL = "data-chips-small";
const FINALS = "lanstage-widget__chip--finals";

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
    ...clock.querySelectorAll(":scope > .lanstage-widget__meta, :scope > .lanstage-widget__big"),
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

const TURN_AWAY = "data-turn-away";
const SHORT = "data-chip-short";

/**
 * Which of a chip's turns shows: for the fit its longest, in its long or its short words, or its
 * first turn alone, in its short words; else the clock's, in the words the fit chose.
 */
type TurnMode = "longest" | "short" | "first" | "clock";

/**
 * A chip whose words take turns (Finals' sign-up: how to join, then the places left; #1730) shows
 * one of them each time the chip shows: with `pages` pages of chips it shows every `pages` turns,
 * so its words turn at that pace, never the same words at each showing. The fit measures its
 * longest turn; where that has no room, the turns' short forms (Join: /finals) take turns; where
 * even those have none, only its first turn shows, how to join, the tag's main job (the lead), never
 * the places left though they are shorter; with no room for that either, the tag gives way.
 */
function turnWords(chips: HTMLElement[], now: number, mode: TurnMode, pages = 1): void {
  for (const chip of chips) {
    const turns = [...chip.querySelectorAll<HTMLElement>(".lanstage-widget__chip-turn")];
    if (turns.length === 0) continue;
    if (mode !== "clock") chip.toggleAttribute(SHORT, mode !== "longest");
    // The words a turn shows now: its short form where the chip is short of room and it has one.
    const words = (t: HTMLElement) => (chip.hasAttribute(SHORT) ? t.querySelector(".lanstage-widget__chip-short") : null) ?? t.querySelector(".lanstage-widget__chip-long") ?? t; // prettier-ignore
    const len = (t: HTMLElement) => words(t).textContent.length;
    const longest = () => turns.indexOf(turns.reduce((a, b) => (len(b) > len(a) ? b : a)));
    const on = mode === "clock" ? pageAt(now, pageMs(CHIP_MS) * pages, turns.length) : mode === "first" ? 0 : longest(); // prettier-ignore
    turns.forEach((t, i) => t.toggleAttribute(TURN_AWAY, i !== on));
  }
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
  for (const clock of root.querySelectorAll<HTMLElement>(".lanstage-widget--clock")) {
    const chips = [...clock.querySelectorAll<HTMLElement>(":scope > .lanstage-widget__chip")];
    // With the last chip gone the clock was redrawn, its chips' marks with it (slots.ts, refillSlot).
    if (chips.length === 0 || clock.clientWidth === 0) continue;
    const turn = Math.floor(now / pageMs(CHIP_MS));
    const key = `${String(clock.clientWidth)}:${String(chips.length)}:${String(turn)}:${measureEpoch()}`;
    if (clock.dataset.chipsKey === key) continue;
    clock.dataset.chipsKey = key;
    clock.removeAttribute("data-chips-none");
    // Two whole, two without their detail, one whole, one without its detail, the same with a
    // smaller time, then none: the same for every turn, so the header keeps its shape.
    const tries: [number, ...string[]][] = [[AT_ONCE], [AT_ONCE, LEAN], [1], [1, LEAN], [1, LEAN, SMALL]]; // prettier-ignore
    let shown = chips;
    const fits = ([n, ...marks]: [number, ...string[]]) => {
      for (const mark of [LEAN, SMALL]) clock.toggleAttribute(mark, marks.includes(mark));
      return fitsEvery(clock, shown, n);
    };
    turnWords(chips, now, "longest");
    let fit = tries.find(fits);
    const turning = chips.some((c) => c.querySelector(".lanstage-widget__chip-turn") !== null);
    if (fit === undefined && turning) {
      turnWords(chips, now, "short");
      fit = tries.find(fits);
    }
    const first = fit === undefined && turning;
    if (first) {
      turnWords(chips, now, "first");
      fit = tries.find(fits);
    }
    // A Finals tag with no room gives way alone: the food and quiet hours chips keep their places
    // (#1730), where hiding every chip would take them away for the whole season.
    const timed = chips.filter((c) => !c.classList.contains(FINALS));
    if (fit === undefined && timed.length > 0 && timed.length < chips.length) {
      for (const c of chips) c.toggleAttribute(AWAY, !timed.includes(c));
      shown = timed;
      fit = tries.find(fits);
    }
    if (fit === undefined) for (const mark of [LEAN, SMALL]) clock.removeAttribute(mark);
    const per = fit?.[0] ?? 1;
    clock.toggleAttribute("data-chips-none", fit === undefined);
    const pages = Math.ceil(shown.length / per);
    show(shown, per, pageAt(now, pageMs(CHIP_MS), pages));
    turnWords(chips, now, first && fit !== undefined ? "first" : "clock", pages);
  }
}
