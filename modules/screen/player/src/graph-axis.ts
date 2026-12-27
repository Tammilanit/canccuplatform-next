/**
 * A graph's hours never touch (#1102): graph.ts names them by an estimate of a label's width in
 * the screen's units, but how wide "06:00" is depends on the theme's face, which only the browser
 * knows (the PO's 2560 × 1440, "06:00" and "09:00" run together). So once the axis is laid out,
 * from the newest label back, one that would come within half its height of the label kept after
 * it is hidden (graphs.css, `__hour--off`); the newest keeps its place, the last full hour.
 */
import { measureEpoch } from "./fit.js";

const HOURS = ".lanstage-widget__hours";
const OFF = "lanstage-widget__hour--off";
/**
 * The least gap between two labels, in their line box's height. The guard's axis rule asks a
 * third (`axisProblems`, packages/ui/src/layout-guard-lines.ts); half is a margin over it, so
 * rounding between this measure and the guard's never leaves a kept label the guard flags.
 */
const GAP = 0.5;

function textBox(label: HTMLElement): DOMRect {
  const range = label.ownerDocument.createRange();
  range.selectNodeContents(label);
  return range.getBoundingClientRect();
}

export function fitGraphAxis(root: ParentNode): void {
  for (const axis of root.querySelectorAll<HTMLElement>(HOURS)) {
    const labels = [...axis.querySelectorAll<HTMLElement>(".lanstage-widget__hour")].filter(
      (l) => l.textContent.trim() !== "",
    );
    // Not laid out yet: it waits for a tick on the page.
    if (labels.length < 2 || axis.clientWidth === 0) continue;
    const key = `${String(axis.clientWidth)}:${axis.textContent}:${measureEpoch()}`;
    if (axis.dataset.fit === key) continue;
    for (const l of labels) l.classList.remove(OFF);
    let kept: DOMRect | undefined;
    for (const label of labels.reverse()) {
      const box = textBox(label);
      if (kept !== undefined && box.right + GAP * box.height > kept.left) label.classList.add(OFF);
      else kept = box;
    }
    axis.dataset.fit = key;
  }
}

const HEAT = ".lanstage-widget__heat";
const DAY_NAME = ".lanstage-widget__day-name";

/**
 * Hour by day's weekdays (graph-heat.css): each day is its own grid, and the player's oldest
 * Chromium (esbuild's chrome109) has no subgrid to share a column across them, so the widest
 * weekday is measured and its width set as the column of every row (#1585: "Wed" ran past a
 * fixed 6 units into its first hour). Layout px (offsetWidth), so an entrance's scale never skews
 * it; one px over the rounding.
 */
export function fitHeatDays(root: ParentNode): void {
  for (const heat of root.querySelectorAll<HTMLElement>(HEAT)) {
    const names = [...heat.querySelectorAll<HTMLElement>(DAY_NAME)];
    if (names.length === 0 || heat.clientWidth === 0) continue;
    // The weekday's size follows the unit, which a wide box's height binds and an overlay band
    // changes at the same width (overlay-room.ts), so the size is in the key too (#1644).
    const size = names[0] === undefined ? "" : getComputedStyle(names[0]).fontSize;
    const key = `${String(heat.clientWidth)}:${size}:${names.map((n) => n.textContent).join()}:${measureEpoch()}`;
    if (heat.dataset.fit === key) continue;
    const widest = Math.max(...names.map((n) => n.offsetWidth));
    heat.style.setProperty("--lanstage-heat-name", `${String(widest + 1)}px`);
    heat.dataset.fit = key;
  }
}
