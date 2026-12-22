/**
 * The Director's queue jumps on the screen (contracts/screen.md, The Director): the server's
 * src/compose/director.ts, which the player cannot import, repeated so a jump starts and ends on
 * every screen of a zone at once, also offline. test/compose-director.test.ts holds the two to
 * one answer. The order of the features comes from the server, in `order`.
 */
import { DEFAULT_TIMES, milestoneHoldMs } from "../../src/compose/times.js";
import { times } from "./times.js";

const SURGE_JUMP_MS = DEFAULT_TIMES.hot_game_seconds * 1000;
/** A new photo's pop slot when its view names no start: the event's `photo_pop_seconds`. */
const popMs = (): number => times().photo_pop_seconds * 1000;

const timeOf = (v: unknown): number => (typeof v === "string" ? Date.parse(v) : NaN);

/** A jump's turn: which widget, and from when until when (the turn indicator fills over it). */
export interface Jump {
  index: number;
  from: number;
  until: number;
}

/** The types whose jump holds a box of any rotation, and how long it holds (#919; times.ts). */
const ANY_ROTATION: Record<string, () => number> = {
  photo_pop: popMs,
  milestone: () => milestoneHoldMs(times()),
};

function jumpOf(
  widget: string,
  view: Record<string, unknown>,
  nowMs: number,
  director: boolean,
): number | null {
  if (widget in ANY_ROTATION) {
    const until = timeOf(view.until);
    return nowMs < until ? until : null;
  }
  if (!director) return null;
  if (widget === "hot_game") {
    // The event's `hot_game_seconds` (#1265): the view's `hold_until`, else the default minute.
    const since = timeOf(view.since);
    const held = timeOf(view.hold_until);
    const until = Number.isFinite(held) ? held : since + SURGE_JUMP_MS;
    return since <= nowMs && nowMs < until ? until : null;
  }
  if (widget === "photo" && view.featured === true) {
    // The server ends a pop slot while the photo is under 2 minutes old (src/compose/photos.ts,
    // popUntil), so following `featured_until` keeps that cap here too, also offline.
    const until = timeOf(view.featured_until);
    return nowMs < until ? until : null;
  }
  return null;
}

/**
 * The feature that jumps the queue at `nowMs` among those in `order`, the surge first; `director`:
 * the region turns by the Director, where every jump holds.
 */
export function jumpAt(
  widgets: readonly { widget?: string; view?: Record<string, unknown> }[],
  order: readonly number[],
  nowMs: number,
  director = true,
): Jump | null {
  let best: (Jump & { rank: number }) | null = null;
  for (const index of order) {
    const w = widgets[index];
    if (w?.widget === undefined || w.view === undefined) continue;
    const until = jumpOf(w.widget, w.view, nowMs, director);
    const surge = w.widget === "hot_game";
    const span = surge ? times().hot_game_seconds * 1000 : (ANY_ROTATION[w.widget] ?? popMs)();
    // A pop names its slot's start (the event's `photo_pop_seconds`, #1184), a surge its own: the
    // indicator fills over it.
    const since = timeOf(w.widget === "photo" ? w.view.featured_since : w.widget === "photo_pop" || surge ? w.view.since : null); // prettier-ignore
    const from = until === null ? 0 : Number.isFinite(since) ? since : until - span;
    if (until !== null && (best === null || Number(!surge) < best.rank))
      best = { index, from, until, rank: Number(!surge) };
  }
  return best === null ? null : { index: best.index, from: best.from, until: best.until };
}
