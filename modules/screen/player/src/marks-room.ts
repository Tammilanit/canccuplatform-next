/**
 * The turn marks' own strip (#977, the PO's): a widget in a box that shows them keeps its content
 * above them. The box's padding and the Dashboard hero's spacer leave the strip's room; content
 * taller than the rest (Right now's numbers in a hero, its marks taking a row of its height) has
 * its unit scaled down a step at a time until it fits, as the rows fit their boxes (rows-fit.ts):
 * the content's unit only, so the card's padding and spacer keep the strip's room, and never its
 * type under the readable floor.
 */
import { overflows, readable } from "./rows-fit.js";

const SCALES = [0.95, 0.9, 0.85, 0.8, 0.75, 0.7];

export function fitAboveMarks(root: ParentNode): void {
  for (const marks of root.querySelectorAll<HTMLElement>(".lanstage-region > .lanstage-rotation")) {
    const region = marks.parentElement;
    if (region === null) continue;
    for (const w of region.querySelectorAll<HTMLElement>(":scope > .lanstage-widget")) {
      if (w.clientHeight === 0) continue;
      const key = `${String(w.clientWidth)}x${String(w.clientHeight)}`;
      if (w.dataset.marksFit === key && (!overflows(w) || w.dataset.marksOver === key)) continue;
      // The content's unit, not the card's: its padding and spacer keep the marks' room.
      const parts = [...w.children].filter((c): c is HTMLElement => c instanceof HTMLElement);
      for (const p of parts) p.style.removeProperty("--lanstage-u");
      const unit = getComputedStyle(w).getPropertyValue("--lanstage-u").trim();
      const scaled = (scale: number) => {
        for (const p of parts) {
          if (scale === 1) p.style.removeProperty("--lanstage-u");
          else p.style.setProperty("--lanstage-u", `calc(${unit} * ${String(scale)})`);
        }
      };
      let last = 1;
      for (const scale of SCALES) {
        if (unit === "" || !overflows(w)) break;
        scaled(scale);
        if (!readable(w)) {
          scaled(last);
          break;
        }
        last = scale;
      }
      w.dataset.marksFit = key;
      if (overflows(w)) w.dataset.marksOver = key;
      else delete w.dataset.marksOver;
    }
  }
}
