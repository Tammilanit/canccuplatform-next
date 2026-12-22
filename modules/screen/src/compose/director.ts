/**
 * The Director (contracts/screen.md, The Director; design guideline sheet 13): what the hero
 * plays next. Its rotation is `sequence`'s, epoch-anchored, over the features in the sheet's
 * order, so taking turns already plays the one shown longest ago first; a surge's first minute and
 * a new photo's pop jump the queue. A `photo_pop` and a `milestone` (#919) jump the queue of any
 * rotation: they hold a box only while they have something to cheer. Every input is in the composed state, so the player repeats
 * the rule (player/src/director.ts) and all screens of a zone agree, also offline.
 */
import { DEFAULT_TIMES } from "./times.js";

/**
 * The type order for a layout's own list: the idle rotation's (#787 D1), then sheet 13's other
 * features; a type not listed comes after these, in its place order.
 */
const FEATURES = [
  "countdown",
  "agenda_timeline",
  "food_status",
  "leaderboard",
  "now_playing",
  "photo",
  "photo_pop",
  "playlist",
  "stats",
  "milestone",
  "bracket",
  "tournament_progress",
  "finalist_cards",
  "player_spotlight",
  "stat_highlight",
  "rivalry",
  "climber",
  "session_recap",
  "best_moments",
  "hot_game",
  "today_numbers",
];

/** How long a surge holds the hero: the minute its stage tint washes in its art (The stage). */
export const SURGE_JUMP_MS = DEFAULT_TIMES.hot_game_seconds * 1000;

const rankOf = (widget: string): number => {
  const rank = FEATURES.indexOf(widget);
  return rank === -1 ? FEATURES.length : rank;
};

/**
 * The widgets taking part (`sequence`, in place order) as the Director turns through them. A list
 * the zone set is the organiser's order and is played as placed (#787 D3); a layout's list in the
 * type order, so a theme's layout plays the features as the built-ins do.
 */
export function directorOrder(
  widgets: readonly { widget: string }[],
  sequence: readonly number[],
  zoneOwn = false,
): number[] {
  if (zoneOwn) return [...sequence];
  const rank = (i: number): number => rankOf(widgets[i]?.widget ?? "");
  return [...sequence].sort((a, b) => rank(a) - rank(b) || a - b);
}

export interface Jump {
  index: number;
  until: number;
}

const timeOf = (v: unknown): number => (typeof v === "string" ? Date.parse(v) : NaN);

/** The types whose jump holds a box of any rotation, not only the Director's (#919). */
const ANY_ROTATION = new Set(["photo_pop", "milestone"]);

/**
 * The jump `widget` holds at `nowMs`, if any: the surge's first minute, the photo's pop, the
 * milestone's card. In another rotation than the Director's, only the types of ANY_ROTATION jump.
 */
function jumpOf(
  widget: string,
  view: Record<string, unknown>,
  nowMs: number,
  director: boolean,
): number | null {
  if (ANY_ROTATION.has(widget)) {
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
  widgets: readonly { widget: string; view: Record<string, unknown> }[],
  order: readonly number[],
  nowMs: number,
  director = true,
): Jump | null {
  let best: (Jump & { rank: number }) | null = null;
  for (const index of order) {
    const w = widgets[index];
    if (w === undefined) continue;
    const until = jumpOf(w.widget, w.view, nowMs, director);
    const rank = w.widget === "hot_game" ? 0 : 1;
    if (until !== null && (best === null || rank < best.rank)) best = { index, until, rank };
  }
  return best === null ? null : { index: best.index, until: best.until };
}
