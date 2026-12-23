/**
 * A late box's "as of 19:40" (#1493, E1; contracts/screen.md, Widgets, Late numbers; mockup 11,
 * panel 1): Screen sends `as_of_text` with a bot box whose numbers are late, and the box is dimmed
 * (`stale`). The player draws it whatever template drew the box, so no theme has to: on the
 * heading's line at the box's right, where a box's subtitle stands, which it stands in for
 * (as-of.css); in a graph's head, which lays its line out itself (fit-text.ts, fitHeads).
 * A box Studio's preview filled with sample data (#1498, `sample`) says "Sample" in that place,
 * so nobody takes made-up numbers for the event's; no screen's state ever carries it.
 */
import type { View } from "./widget.js";

export function markAsOf(el: HTMLElement, view: View): void {
  if (view.sample === true) mark(el, "lanstage-widget__sample", "Sample");
  else if (view.stale === true && typeof view.as_of_text === "string")
    mark(el, "lanstage-widget__as-of", view.as_of_text);
}

function mark(el: HTMLElement, className: string, text: string): void {
  const span = document.createElement("span");
  span.className = className;
  span.textContent = text;
  (el.querySelector(":scope > .lanstage-widget__head") ?? el).append(span);
}
