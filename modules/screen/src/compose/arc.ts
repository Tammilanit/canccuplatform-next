/**
 * The big moments' holds and the takeover arc of a timed moment (#1184; frames r5-08a, r5-09a–d).
 * The event sets them on its Screens settings: how long a reached milestone and each new photo's
 * pop hold, and the arc's opening and final stretch. A timed takeover (the last call, the finalist
 * intro, the food order's last call) opens full screen, drops to its hero or box, and comes back
 * full screen for the final stretch; a window no longer than both stays full screen (decision 2).
 * Pure, so every screen of a zone and every container agree.
 */
import { DEFAULT_TIMES, timeOf, timesOf } from "./times.js";
import type { Times } from "./times.js";

export interface Holds {
  milestoneMs: number;
  popMs: number;
  openingMs: number;
  finalMs: number;
  /** How long a new surge's hot game holds its region (#1265; #1222: no constant). */
  hotMs: number;
}

type Get = (key: string, fallback: number) => unknown;

/** The event's holds from its Screens settings (contracts/screen.md, Settings; times.ts). */
export function holdsOf(get: Get): Holds {
  return holdsFrom(timesOf(get));
}

export function holdsFrom(t: Times): Holds {
  return {
    milestoneMs: t.milestone_full_seconds * 1000,
    popMs: t.photo_pop_seconds * 1000,
    openingMs: t.takeover_opening_seconds * 1000,
    finalMs: t.takeover_final_minutes * 60_000,
    hotMs: t.hot_game_seconds * 1000,
  };
}

/**
 * The champion's celebration for its whole hold (#1184, r5-06): the tournament's champion and the
 * Finals champions (#1724) play the same four effects.
 */
export const CHAMPION_FX = "confetti-fireworks-streamers-sparkles";

/** The product owner's defaults (r5-08a; decisions 5 and 7). */
export const DEFAULT_HOLDS: Holds = holdsFrom(DEFAULT_TIMES);

/**
 * How long "Pizza is here" holds the full screen, minutes (0: none). Moments places it, but the
 * setting is Screen's, so Moments reads it here (internal-routes.ts, `/internal/screen/food-hold`).
 */
export const foodFullMinutesOf = (get: Get): number => timeOf(get, "food_full_minutes");

export interface ArcStage {
  stage: "opening" | "box" | "final";
  full: boolean;
  /** The full-screen stage's own span, which its bar drains over; null in the box stage. */
  drain: { from: number; until: number } | null;
  /** When the stage next turns, or null: the zone is built again then. */
  next: number | null;
}

/** The stage of a timed takeover from `since` to `until` (its deadline) at `now`. */
export function arcStage(since: number, until: number, now: number, h: Holds): ArcStage {
  const finalFrom = until - h.finalMs;
  // Past the deadline the phase may still be on (an intro until the final's lobby opens, a last
  // call until the scheduler flips it): no turn is left, and a past one would rebuild the zone on
  // every follow.
  const end = now < until ? until : null;
  // No longer than both stages: full screen the whole time, one bar to the deadline.
  if (h.openingMs > 0 && h.finalMs > 0 && until - since <= h.openingMs + h.finalMs)
    return { stage: "final", full: true, drain: { from: since, until }, next: end };
  // A stage turned off (0) leaves the other longer than the window may be: each bar is clamped to
  // the window, so it starts full and runs out at the deadline (decision 3).
  const openEnd = Math.min(since + h.openingMs, until);
  if (now < openEnd) return { stage: "opening", full: true, drain: { from: since, until: openEnd }, next: openEnd }; // prettier-ignore
  if (h.finalMs > 0 && now >= finalFrom)
    return { stage: "final", full: true, drain: { from: Math.max(since, finalFrom), until }, next: end }; // prettier-ignore
  return { stage: "box", full: false, drain: null, next: h.finalMs > 0 ? finalFrom : null };
}

/**
 * A bar's fields as the player's bars read them (templates.ts, `CODE_BAR`): `at` is when it has
 * run out and `end` one span later, so it is full at `from` and empty at `until`.
 */
export function drainView(
  d: { from: number; until: number },
  stage: string,
): Record<string, string> {
  return {
    at: new Date(d.until).toISOString(),
    end: new Date(2 * d.until - d.from).toISOString(),
    stage,
  };
}
