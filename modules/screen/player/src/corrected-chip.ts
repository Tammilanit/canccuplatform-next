/**
 * The standings' "corrected" (#1495, E7; drawing 11 panel 6): the kit's small chip (packages/ui
 * `.lanstage-chip`) on the heading's line at the box's right where it clears the heading's words;
 * else the muted line under the heading (`data-corrected-line`, tourney-card.css), as a heading
 * that fills its line leaves no room. Measured once per width, heading and font set.
 */
import { measureEpoch } from "./fit.js";

const CHIPS = ".lanstage-widget--leaderboard > .lanstage-widget__corrected";

export function fitCorrected(root: ParentNode): void {
  for (const chip of root.querySelectorAll<HTMLElement>(CHIPS)) {
    const box = chip.parentElement;
    if (box === null || box.clientWidth === 0) continue;
    const title = box.querySelector<HTMLElement>(":scope > .lanstage-widget__title");
    const key = `${String(box.clientWidth)}:${title?.textContent ?? ""}:${measureEpoch()}`;
    if (chip.dataset.fit === key) continue;
    delete box.dataset.correctedLine;
    if (title === null || !beside(box, chip, title)) {
      box.dataset.correctedLine = "";
      chip.style.removeProperty("top");
      chip.style.removeProperty("right");
    }
    chip.dataset.fit = key;
  }
}

/**
 * Sets the chip on the heading's line; whether the heading is one line that ends a unit short of
 * it. In layout px from sizes and offset differences only: the box may not be the parts' offset
 * parent yet when it is fitted, and the heading's own entrance moves its drawn rects, so the
 * words' extent is read as a share of the heading's drawn box.
 */
function beside(box: HTMLElement, chip: HTMLElement, title: HTMLElement): boolean {
  const range = document.createRange();
  range.selectNodeContents(title);
  const words = [...range.getClientRects()].filter((r) => r.width > 0);
  const drawn = title.getBoundingClientRect();
  const first = words[0];
  const lead = box.firstElementChild as HTMLElement | null;
  if (first === undefined || lead === null || drawn.width === 0) return false;
  const k = title.offsetWidth / drawn.width;
  const s = getComputedStyle(box);
  const px = (v: string) => parseFloat(v) || 0;
  // The first part starts at the padding's edge; the heading's line is below what comes before it.
  const lineTop = px(s.paddingTop) + title.offsetTop - lead.offsetTop + (first.top - drawn.top) * k;
  chip.style.right = s.paddingRight;
  chip.style.top = `${String(lineTop + (first.height * k - chip.offsetHeight) / 2)}px`;
  const oneLine = words.every((r) => Math.abs(r.top - first.top) < first.height / 2);
  const wordsEnd = px(s.paddingLeft) + (Math.max(...words.map((r) => r.right)) - drawn.left) * k;
  const chipStart = box.clientWidth - px(s.paddingRight) - chip.offsetWidth;
  return oneLine && wordsEnd + (px(s.getPropertyValue("--lanstage-u")) || 8) <= chipStart;
}
