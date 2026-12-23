/**
 * A late box's "as of 19:40" (#1493, E1; contracts/screen.md, Widgets, Late numbers; mockup 11,
 * panel 1): Screen sends `as_of_text` with a bot box whose numbers are late, and the box is dimmed
 * (`stale`). The player draws it whatever template drew the box, so no theme has to: on the
 * heading's line at the box's right, where a box's subtitle stands, which it stands in for
 * (as-of.css); in a graph's head, which lays its line out itself (fit-text.ts, fitHeads).
 */
import type { View } from "./widget.js";

export function markAsOf(el: HTMLElement, view: View): void {
  if (view.stale !== true || typeof view.as_of_text !== "string") return;
  const mark = document.createElement("span");
  mark.className = "lanstage-widget__as-of";
  mark.textContent = view.as_of_text;
  (el.querySelector(":scope > .lanstage-widget__head") ?? el).append(mark);
}
