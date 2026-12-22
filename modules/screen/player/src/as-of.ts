/**
 * A late box's "as of 19:40" (#1493, E1; contracts/screen.md, Widgets, Late numbers; mockup 11,
 * panel 1): Screen sends `as_of_text` with a bot box whose numbers are late, and the box is dimmed
 * (`stale`). The mark stands in the box's heading, whatever template drew it, so no theme has to
 * draw it; a template with no heading gets it at its head.
 */
import type { View } from "./widget.js";

export function markAsOf(el: HTMLElement, view: View): void {
  if (view.stale !== true || typeof view.as_of_text !== "string") return;
  const mark = document.createElement("span");
  mark.className = "lanstage-widget__as-of";
  mark.textContent = view.as_of_text;
  const title = el.querySelector(".lanstage-widget__title");
  if (title === null) el.prepend(mark);
  else title.append(mark);
}
