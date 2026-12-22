/**
 * Every time the hall sees, as the event's Screens settings (#1486): each one's range and default
 * in this one table, which admin's declaration (modules/admin/declarations/screen.yaml) and
 * contracts/screen.md, Settings, repeat. The service reads them here and sends them to the player
 * in `display.times`; the player reads that with this same file (player/src/times.ts), so a
 * default is written once. Technical times (retries, caches, polls, leases) and the motion inside
 * an effect stay constants where they are used. No imports: the player bundles this file.
 */

export interface TimeRange {
  min: number;
  max: number;
  /** Today's value, and what a value never saved or out of range reads as. */
  fallback: number;
}

const range = (min: number, max: number, fallback: number): TimeRange => ({ min, max, fallback });

export const TIMES = {
  // The big moments' holds and the takeover arc (#1184, frame r5-08a; arc.ts).
  food_full_minutes: range(0, 30, 5),
  milestone_full_seconds: range(0, 300, 60),
  photo_pop_seconds: range(30, 120, 45),
  takeover_opening_seconds: range(0, 300, 90),
  takeover_final_minutes: range(0, 15, 5),
  hot_game_seconds: range(15, 300, 60),
  /** A box's turn where neither the widget, the zone nor the layout names one (region.ts). */
  box_turn_seconds: range(5, 300, 15),
  /** The built-in layouts' hero, and the venue rail that turns with it (#787 D4, layouts.ts). */
  hero_turn_seconds: range(15, 300, 45),
  /**
   * A long list's page; every other paged view keeps today's share of it (player/src/times.ts,
   * `pageMs`): the header chips and the food box's views as long, the run of show, the hot game
   * and the tournament's pages longer.
   */
  page_seconds: range(4, 30, 8),
  /** The band at the hero's foot over the slideshow (player/src/lower-third.ts). */
  lower_third_seconds: range(5, 60, 15),
  /** How long a fresh mark counts as news and takes a box's next turn (news.ts). */
  news_seconds: range(30, 600, 90),
  /** How early a header chip shows what starts (chips.ts). */
  chip_lead_minutes: range(5, 180, 30),
  /** How early the hero's band names the next item (player/src/lower-third.ts). */
  lower_third_lead_minutes: range(0, 60, 15),
  /** How early a running countdown is spotlit (player/src/motion.ts); 0: never. */
  spotlight_lead_minutes: range(0, 30, 5),
  /** How long a reached milestone's card stays, its full screen included (milestones.ts). */
  milestone_minutes: range(1, 30, 5),
  /** How long a tournament's lobby, teams or called phase keeps the whole zone (tourney.ts). */
  tourney_hot_seconds: range(0, 300, 60),
} as const satisfies Record<string, TimeRange>;

export type TimeKey = keyof typeof TIMES;
export type Times = Record<TimeKey, number>;

type Get = (key: string, fallback: number) => unknown;

/** A whole number in its range, else the default: a bad stored value never breaks a screen. */
export function timeOf(get: Get, key: TimeKey): number {
  const { min, max, fallback } = TIMES[key];
  const v = get(key, fallback);
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : fallback;
}

export function timesOf(get: Get): Times {
  const out = {} as Times;
  for (const key of Object.keys(TIMES) as TimeKey[]) out[key] = timeOf(get, key);
  return out;
}

export const DEFAULT_TIMES: Readonly<Times> = timesOf((_key, fallback) => fallback);

/** The card's hold never ends before its full screen does. */
export const milestoneHoldMs = (t: Times): number =>
  Math.max(t.milestone_minutes * 60_000, t.milestone_full_seconds * 1000);
