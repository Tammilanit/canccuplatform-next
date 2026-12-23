/**
 * The calm move (#1496 D6; contracts/screen.md, The living layout): when a new state gives regions
 * other areas (a living zone's shape changing, a showcase taking over or handing back, growth, the
 * hand-over), a box that stays moves from where it was to its new cells instead of jumping (FLIP:
 * measured before the new `grid-area`, animated from the old rect). Its content goes out first and
 * comes back after the move, re-fitted at the new size by the fits of the tick that placed it, so
 * text is never drawn scaled. A box that leaves fades out, one that joins fades in after the move.
 * At level `none` (reduced motion included, motion.ts) nothing moves: each changed box fades in
 * at its new place over the 400 ms "Never a hard cut" already gives a turn there.
 */
import type { Level } from "./motion.js";
import type { Area, Region } from "./state.js";

/** About a turn's crossfade: long enough to follow, short enough not to hold the hall's eye. */
export const MOVE_MS = 1200;
/** The fade at `none`: the same as a turn's there (smoothness.ts). */
export const STILL_FADE_MS = 400;

const sameArea = (a: Area | undefined, b: Area | undefined): boolean =>
  a !== undefined &&
  b !== undefined &&
  a.column === b.column &&
  a.row === b.row &&
  a.columns === b.columns &&
  a.rows === b.rows;

/** The boxes (by id) whose areas the next state changes: what to measure before it is placed. */
export function movedIds(
  before: ReadonlyMap<string, Area>,
  after: readonly { id: string; area: Area }[],
): string[] {
  return after
    .filter((r) => before.has(r.id) && !sameArea(before.get(r.id), r.area))
    .map((r) => r.id);
}

/** Each moving box's rect now, before its new area is set. */
export function measure(
  els: ReadonlyMap<string, HTMLElement>,
  ids: readonly string[],
): Map<string, DOMRect> {
  const rects = new Map<string, DOMRect>();
  for (const id of ids) {
    const el = els.get(id);
    if (el !== undefined) rects.set(id, el.getBoundingClientRect());
  }
  return rects;
}

const canAnimate = (el: Element): boolean => typeof el.animate === "function";

/**
 * Animates each measured box from its old rect to where it is now. Call after the new areas are
 * placed (placeRegions) and fitted. Returns whether anything moved, for the choreographer.
 */
export function moveRegions(
  els: ReadonlyMap<string, HTMLElement>,
  before: ReadonlyMap<string, DOMRect>,
  level: Level,
): boolean {
  let moved = false;
  for (const [id, from] of before) {
    const el = els.get(id);
    if (el === undefined || !canAnimate(el)) continue;
    moved = true;
    if (level === "none") {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: STILL_FADE_MS, easing: "linear" });
      continue;
    }
    const to = el.getBoundingClientRect();
    if (to.width <= 0 || to.height <= 0) continue;
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    const sx = from.width / to.width;
    const sy = from.height / to.height;
    // The box's ground moves; its content sits out the move, so no text is ever seen scaled.
    el.animate(
      [
        { transformOrigin: "0 0", transform: `translate(${px(dx)}, ${px(dy)}) scale(${String(sx)}, ${String(sy)})` }, // prettier-ignore
        { transformOrigin: "0 0", transform: "none" },
      ],
      { duration: MOVE_MS, easing: "cubic-bezier(0.4, 0, 0.2, 1)" },
    );
    for (const child of el.children) {
      if (!canAnimate(child)) continue;
      child.animate([{ opacity: 0 }, { opacity: 0, offset: 0.8 }, { opacity: 1 }], {
        duration: MOVE_MS * 1.25,
        easing: "ease-out",
      });
    }
  }
  return moved;
}

const px = (n: number): string => `${String(Math.round(n * 100) / 100)}px`;

/** A box that joins with a move under way fades in once the move is over. */
export function joinAfterMove(el: HTMLElement, level: Level): void {
  if (!canAnimate(el)) return;
  const duration = level === "none" ? STILL_FADE_MS : MOVE_MS / 2;
  const delay = level === "none" ? 0 : MOVE_MS;
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration, delay, fill: "backwards" });
}

/**
 * A box that leaves fades out where it was and is then removed. It is no longer a region of the
 * screen (`data-leaving`, out of the fits' and turns' reach), so a quick next state never meets it.
 */
export function leave(el: HTMLElement, level: Level): void {
  if (!canAnimate(el)) {
    el.remove();
    return;
  }
  el.dataset.leaving = "";
  el.style.setProperty("pointer-events", "none");
  const duration = level === "none" ? STILL_FADE_MS : MOVE_MS / 2;
  const fade = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration, fill: "forwards" });
  fade.onfinish = () => {
    el.remove();
  };
}

/**
 * Brings the drawn regions to the next state's: measures the boxes that will move, lets the ones
 * not in it leave and the new ones join (`place` draws a region). With `kept` false (a new grid)
 * nothing is measured or faded: the screen starts over. Synthetic regions (`_full`, `_overlay`)
 * come and go with their claims, which have their own entrances.
 */
export function shiftRegions(
  drawn: Map<string, { el: HTMLElement; state: Region }>,
  next: readonly Region[],
  kept: boolean,
  level: Level,
  place: (r: Region) => void,
): Map<string, DOMRect> {
  const els = elsOf(drawn);
  const areas = new Map([...drawn].map(([id, d]) => [id, d.state.area]));
  const moving = kept ? measure(els, movedIds(areas, next)) : new Map<string, DOMRect>();
  const ids = new Set(next.map((r) => r.id));
  for (const [id, d] of drawn) {
    if (ids.has(id)) continue;
    if (kept && !id.startsWith("_")) leave(d.el, level);
    else d.el.remove();
    drawn.delete(id);
  }
  for (const r of next) {
    const joins = !drawn.has(r.id);
    place(r);
    const el = drawn.get(r.id)?.el;
    if (joins && kept && moving.size > 0 && el !== undefined && !r.id.startsWith("_")) joinAfterMove(el, level); // prettier-ignore
  }
  return moving;
}

export const elsOf = (drawn: ReadonlyMap<string, { el: HTMLElement }>): Map<string, HTMLElement> =>
  new Map([...drawn].map(([id, d]) => [id, d.el]));
