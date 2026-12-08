/**
 * The moment's weights for the pool (contracts/screen.md, The pool; #923 D7): inputs Screen
 * already composes (the hype, the agenda, the food orders, the day's phase), so the pool needs no
 * source of its own. 1 is a turn a cycle; 2 and 3 more often; 0 leaves the widget out. The highest
 * reason wins and nothing passes 3, so two reasons never multiply into a box of one widget.
 */
import type { MotionPhase } from "./motion.js";
import { kindOf } from "./pool.js";

export interface WeightInputs {
  now: Date;
  /** `display.hype.phase` as Moments sent it, or null. */
  hypePhase: string | null;
  phase: MotionPhase | null;
  /** When the zone's next public items start (ISO). */
  nextStarts: readonly string[];
  /** Open food orders' close times (ISO). */
  closes: readonly string[];
  /** The box's own picks: the pool keys its layout lists for it. */
  home: readonly string[];
  exclude: readonly string[];
}

const TWO_HOURS = 2 * 3600_000;
const HALF_HOUR = 30 * 60_000;

const within = (iso: string, now: number, span: number): boolean => {
  const t = Date.parse(iso);
  return t >= now && t - now <= span;
};

/** The weight of pool entry `key` (`poolKey`), of widget type `widget`. */
export function weightOf(key: string, widget: string, w: WeightInputs): number {
  if (w.exclude.includes(widget)) return 0;
  const now = w.now.getTime();
  let weight = w.home.includes(key) ? 2 : 1;
  const raise = (to: number) => (weight = Math.max(weight, to));
  if (kindOf(widget) === "tournament" || key === "countdown:highlight") {
    if (w.hypePhase === "building") raise(2);
    if (w.hypePhase === "live") raise(3);
  }
  if (widget === "agenda_timeline" && w.nextStarts.some((s) => within(s, now, TWO_HOURS))) raise(2);
  if (widget === "food_status" && w.closes.some((s) => within(s, now, HALF_HOUR))) raise(2);
  if (widget === "today_numbers" && w.phase === "wind_down") raise(2);
  return Math.min(3, weight);
}
