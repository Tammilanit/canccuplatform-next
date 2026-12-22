/**
 * Every time the tournament sets for the hall, with its default and range, in one place
 * (#1184, #1222; contracts/tournament.md, Tournaments): each tournament's own setting. The defaults
 * are the times the screens played before they became settings.
 */
import type { TournamentSettings } from "./types.js";

export const TIMINGS = {
  lobby_minutes: { default: 15, min: 0, max: 120 },
  last_call_minutes: { default: 30, min: 0, max: 240 },
  lobby_hold_minutes: { default: 10, min: 0, max: 60 },
  reveal_minutes: { default: 5, min: 1, max: 30 },
  race_minutes: { default: 90, min: 0, max: 360 },
  champion_minutes: { default: 10, min: 1, max: 60 },
  finalist_intro_minutes: { default: 10, min: 0, max: 60 },
  finalist_card_seconds: { default: 10, min: 5, max: 60 },
} as const;

export type Timing = keyof typeof TIMINGS;
export const TIMING_NAMES = Object.keys(TIMINGS) as Timing[];

export const DEFAULT_TIMINGS = Object.fromEntries(
  TIMING_NAMES.map((k) => [k, TIMINGS[k].default]),
) as { readonly [K in Timing]: number };

/**
 * A tournament's time: its own, or the default for one saved before the time existed or holding
 * a value outside the range, so a screen never breaks on a stored setting.
 */
export function timingOf(s: Partial<TournamentSettings>, k: Timing): number {
  const v: unknown = s[k];
  const { min, max } = TIMINGS[k];
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max
    ? v
    : TIMINGS[k].default;
}
