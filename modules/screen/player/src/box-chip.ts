/**
 * A chip inside a box (#919; contracts/screen.md, `next_chip`): "Semifinals starts in 12 min",
 * drawn over whatever the box's rotation shows, never a turn of its own (the server leaves it out
 * of `order`). It keeps its element while the box turns, so its spotlight in the last 5 minutes
 * (motion.ts) is not restarted at every turn, and steps aside while the box itself counts down to
 * the same start, so the hall never reads one time twice. Once its item has started it goes, also
 * offline, until a new state names the next one.
 */
import type { Region } from "./state.js";
import { drawWidget } from "./widget.js";

/** The types drawn this way (src/compose/build.ts, CHIPS). */
const CHIPS = new Set(["next_chip"]);

const drawnJson = new WeakMap<HTMLElement, string>();
/** Each box's chip element, kept across ticks. */
const chips = new WeakMap<HTMLElement, HTMLElement>();

/** The box's chip at `nowMs`: drawn, kept or removed; null when the box has none to show. */
export function syncChip(
  box: HTMLElement,
  region: Region,
  templates: unknown,
  nowMs: number,
): HTMLElement | null {
  const chip = chips.get(box) ?? null;
  const entry = region.widgets.find(
    (w) => CHIPS.has(w.widget) && w.enabled !== false && w.view.empty !== true,
  );
  if (entry === undefined) {
    chip?.remove();
    chips.delete(box);
    return null;
  }
  const json = JSON.stringify([entry.widget, entry.template, entry.view, templates]);
  let held = chip;
  if (held === null || drawnJson.get(held) !== json) {
    const fresh = document.createElement("div");
    fresh.className = "lanstage-region__chip";
    const widget = drawWidget(entry.widget, entry.template ?? null, entry.view, templates);
    widget.classList.add("lanstage-is-active");
    fresh.append(widget);
    drawnJson.set(fresh, json);
    held?.remove();
    held = fresh;
    chips.set(box, fresh);
  }
  if (held.parentElement !== box) box.append(held);
  const target = Date.parse(String(entry.view.target_at));
  const times = box.querySelectorAll(":scope > .lanstage-widget.lanstage-is-active time[datetime]");
  const told = [...times].some((t) => Date.parse(t.getAttribute("datetime") ?? "") === target);
  held.hidden = !(target > nowMs) || told;
  return held;
}
