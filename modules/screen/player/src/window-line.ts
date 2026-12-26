/**
 * Top games' window, "last 96 h" (#1030), stands on the heading's line at the box's right
 * (games.css) where it clears the heading's words; else on its own line under the heading
 * (`data-window-line`), as a heading in a wide face, or a Finnish one beside "viimeiset 96 h",
 * leaves it no room (#1606). Measured once per width, texts and font set.
 */
import { headingLine } from "./corrected-chip.js";
import { measureEpoch } from "./fit.js";

const WINDOWS = ".lanstage-widget--top_games > .lanstage-widget__subtitle";

export function fitWindowLine(root: ParentNode): void {
  for (const span of root.querySelectorAll<HTMLElement>(WINDOWS)) {
    const box = span.parentElement;
    if (box === null || box.clientWidth === 0) continue;
    const title = box.querySelector<HTMLElement>(":scope > .lanstage-widget__title");
    const key = `${String(box.clientWidth)}:${title?.textContent ?? ""}:${span.textContent}:${measureEpoch()}`; // prettier-ignore
    if (span.dataset.fit === key) continue;
    delete box.dataset.windowLine;
    const line = title === null ? null : headingLine(box, title);
    // Its start from the box's right edge, as games.css sets it there: no offset parent needed.
    const start = box.clientWidth - span.offsetWidth - (parseFloat(getComputedStyle(span).right) || 0); // prettier-ignore
    if (line !== null && !(line.oneLine && line.end + line.gap <= start))
      box.dataset.windowLine = "";
    span.dataset.fit = key;
  }
}
