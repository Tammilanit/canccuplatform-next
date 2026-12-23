/**
 * Heats' progress in a box too small for all of it (#1495, drawing 06; the never-cut rule): after
 * the type steps down (fit-text.ts), the "Tournament" kicker goes (the title names the cup; in the
 * heading face one word of it is wider than a small box), then "Heat 1 done · heat 2 live", then
 * "Final at 22:30", each time the size fitted again from the top, so what shows keeps its padding
 * and the bar outlasts the sentence.
 */
const PROGRESS = ".lanstage-widget--tournament_progress";
const DROPS = [
  ":scope > .lanstage-widget__kicker",
  ".lanstage-widget__progress-line",
  ".lanstage-widget__progress-final",
];

export const isProgress = (box: HTMLElement): boolean => box.matches(PROGRESS);

/** The lines the last fit dropped, back, so a larger box shows them again. */
export function clearDrops(box: HTMLElement): void {
  for (const el of box.querySelectorAll<HTMLElement>("[data-fit-gone]")) delete el.dataset.fitGone;
}

/** Drops a line at a time while `over`, fitting the size again after each with `refit`. */
export function dropLines(box: HTMLElement, over: () => boolean, refit: () => void): void {
  for (const selector of DROPS) {
    if (!over()) return;
    const el = box.querySelector<HTMLElement>(selector);
    if (el === null) continue;
    el.dataset.fitGone = "";
    refit();
  }
}
