/**
 * The hero's rotation marks (#375, mockup 02) and the Director's turn indicator (sheet 13, Q22):
 * as a thin line, a bar through the shown widget's time and a dot per widget, the shown one
 * active; as a ring, a ring filling over that time; or nothing (widgets.css draws them). A queue
 * jump's turn fills over the jump's own time.
 */
import { holdGlide, setGlide } from "./glide.js";
import { orderAt, shownAt } from "./rotation.js";
import type { Region } from "./state.js";

function rotationMarks(count: number, ring: boolean): HTMLElement {
  const marks = document.createElement("div");
  marks.className = ring ? "lanstage-rotation lanstage-rotation--ring" : "lanstage-rotation";
  const part = (cls: string): HTMLElement => {
    const span = document.createElement("span");
    span.className = cls;
    return span;
  };
  marks.append(part("lanstage-rotation__bar"));
  for (let i = 0; i < count; i++) marks.append(part("lanstage-rotation__dot"));
  return marks;
}

/**
 * The marks of `region` drawn in `el` at `now`, `current` reused when it fits: only while a hero's
 * rotation shows more than one thing and a widget of it is shown (`shown`, its index; a claim and
 * the idle choice have none), else none. Answers the marks now on the page.
 */
export function syncMarks(
  current: HTMLElement | null,
  el: HTMLElement,
  region: Region,
  shown: number | null,
  zoneKey: string,
  now: number,
): HTMLElement | null {
  // One dot per widget, not per place: a pool cycle brings a weight-2 widget twice (#977).
  const plain = [...new Set(orderAt(region, now))].sort((x, y) => x - y);
  const at =
    shown !== null && region.role === "hero" && plain.length > 1 && region.indicator !== "off"
      ? shownAt(region, zoneKey, now)
      : null;
  if (at === null || at.index === null) {
    current?.remove();
    return null;
  }
  let marks = current;
  const ring = region.indicator === "ring";
  if (
    marks?.childElementCount !== plain.length + 1 ||
    marks.classList.contains("lanstage-rotation--ring") !== ring
  ) {
    marks?.remove();
    marks = rotationMarks(plain.length, ring);
    el.append(marks);
  }
  const dwellMs = (region.widgets[at.index]?.dwell_seconds ?? 0) * 1000;
  const turnMs = at.from === undefined ? dwellMs : at.until - at.from;
  // A widget still shown after the rotation moved on (the choreographer holds its change back,
  // pacing.ts) has had its turn: its line stays full until it goes, never ahead of the screen.
  // Within its turn the line glides from the turn's start to its end (glide.ts, #922).
  if (at.index !== shown) holdGlide(marks, "--lanstage-progress", 1);
  else if (turnMs > 0) setGlide(marks, "--lanstage-progress", at.until - turnMs, at.until, now);
  else holdGlide(marks, "--lanstage-progress", 0);
  // The dots follow the place order, so a shuffled cycle still lights the widget it shows.
  marks.querySelectorAll(".lanstage-rotation__dot").forEach((dot, i) => {
    dot.classList.toggle("lanstage-is-active", plain[i] === shown);
  });
  return marks;
}
