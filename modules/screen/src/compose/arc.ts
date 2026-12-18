/**
 * The big moments' holds and the takeover arc of a timed moment (#1184; frames r5-08a, r5-09a–d).
 * The event sets them on its Screens settings: how long a reached milestone and each new photo's
 * pop hold, and the arc's opening and final stretch. A timed takeover (the last call, the finalist
 * intro, the food order's last call) opens full screen, drops to its hero or box, and comes back
 * full screen for the final stretch; a window no longer than both stays full screen (decision 2).
 * Pure, so every screen of a zone and every container agree.
 */

export interface Holds {
  milestoneMs: number;
  popMs: number;
  openingMs: number;
  finalMs: number;
  /** How long a new surge's hot game holds its region (#1265; #1222: no constant). */
  hotMs: number;
}

/** The product owner's defaults (r5-08a; decisions 5 and 7). */
export const DEFAULT_HOLDS: Holds = {
  milestoneMs: 60_000,
  popMs: 45_000,
  openingMs: 90_000,
  finalMs: 300_000,
  hotMs: 60_000,
};

type Get = (key: string, fallback: number) => unknown;

/** A whole number in its range, else the default: a bad stored value never breaks a screen. */
function whole(get: Get, key: string, min: number, max: number, fallback: number): number {
  const v = get(key, fallback);
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : fallback;
}

/** The event's holds from its Screens settings (contracts/screen.md, Settings). */
export function holdsOf(get: Get): Holds {
  return {
    milestoneMs: whole(get, "milestone_full_seconds", 0, 300, 60) * 1000,
    popMs: whole(get, "photo_pop_seconds", 30, 120, 45) * 1000,
    openingMs: whole(get, "takeover_opening_seconds", 0, 300, 90) * 1000,
    finalMs: whole(get, "takeover_final_minutes", 0, 15, 5) * 60_000,
    hotMs: whole(get, "hot_game_seconds", 15, 300, 60) * 1000,
  };
}

/**
 * How long "Pizza is here" holds the full screen, minutes (0: none). Moments places it, but the
 * setting is Screen's, so Moments reads it here (internal-routes.ts, `/internal/screen/food-hold`).
 */
export const foodFullMinutesOf = (get: Get): number => whole(get, "food_full_minutes", 0, 30, 5);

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
