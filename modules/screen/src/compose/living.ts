/**
 * The rule that picks a living zone's shape (#1496; contracts/screen.md, The living layout): a
 * pure function of what the server already composes. The first line that holds wins; the
 * thresholds sit in one table so a later change is one line. Timing (2 minutes of wanting, the
 * minimum time, the turn's end) comes on top, in shape-step.ts.
 */
import type { Shape } from "./layouts-living.js";
import type { MotionPhase } from "./motion.js";

export type Why =
  | "quiet_hours"
  | "stands_out"
  | "late"
  | "nothing_leads"
  | "one_leads"
  | "little_live"
  | "everyday";

export interface LivingInput {
  /** Live pool widget types (liveCount). */
  live: number;
  phase: MotionPhase | undefined;
  /** The scene's `quiet`. */
  sceneQuiet: boolean;
  /** `display.hype.phase`, else the tournament's phase hype; null: none. */
  hype: string | null;
  /** The title that leads: the hype's item, else the running tournament or ceremony item. */
  item: string | null;
  /** A `ceremony` agenda item runs now. */
  ceremony: boolean;
  /** A `tournament` agenda item runs now: something leads, never "it stands out" (decision 1). */
  tournament: boolean;
  /** The zone's slideshow is live (decision 3). */
  slideshow: boolean;
  /** Tonight's highlight starts within 2 hours. */
  highlightWithin2h: boolean;
  /** isLate: 01:00–06:00 in the event's time (decision 2). */
  late: boolean;
  /** The shape playing now, for the margins; null: none yet. */
  current: Shape | null;
}

export interface Wanted {
  shape: Shape;
  why: Why;
  item: string | null;
}

/** The thresholds (plan D1, Q2): entering, and staying one widget lower (the margins). */
const T = { six: 6, busy: 5, quietAtMost: 2, margin: 1 } as const;

export function wantedShape(i: LivingInput): Wanted {
  const at = (shape: Shape, enter: number) => (i.current === shape ? enter - T.margin : enter);
  if (i.phase === "quiet_hours" || i.phase === "wind_down" || i.sceneQuiet)
    return { shape: "quiet", why: "quiet_hours", item: null };
  if (i.hype === "live" || i.ceremony) return { shape: "big", why: "stands_out", item: i.item };
  if (i.late && (i.hype === "quiet" || i.hype === null))
    return { shape: "quiet", why: "late", item: null };
  // Something leads (a tournament, a slideshow, a hype on its way): never Six boxes.
  const leads = i.tournament || i.slideshow || i.highlightWithin2h || i.hype === "building" || i.hype === "after"; // prettier-ignore
  if (!leads && i.live >= at("six", T.six))
    return { shape: "six", why: "nothing_leads", item: null };
  // Busy's hero (1280 × 540 at 1920 × 1080, less the box's padding) cannot show a slide whole at
  // 960 × 540, so a live slideshow takes One big instead (decision 3, Task 3's ruling).
  const busyAt = i.current === "six" ? T.busy - T.margin : at("busy", T.busy);
  if (!i.slideshow && i.live >= busyAt) return { shape: "busy", why: "one_leads", item: i.item };
  if (i.tournament || i.slideshow) return { shape: "big", why: "stands_out", item: i.item };
  if (i.live <= T.quietAtMost) return { shape: "quiet", why: "little_live", item: null };
  return { shape: "big", why: "everyday", item: null };
}

/** A type empty for under this long still counts: a feed's hiccup does not move the shape. */
export const LIVE_GRACE_MS = 60_000;

/** Types that draw as one box's turns: the graphs are one widget's turns, the hours the run of show's page. */
const GROUP: Readonly<Record<string, string>> = { agenda_timeline: "agenda_now" };

/**
 * The number of boxes the pool can fill with different widgets: each pool type the zone does not
 * exclude whose view has content, or had within LIVE_GRACE_MS (`lastLive`, by type).
 */
export function liveCount(
  types: readonly { type: string; empty: boolean }[],
  exclude: readonly string[],
  lastLive: ReadonlyMap<string, number>,
  nowMs: number,
): number {
  const live = new Set<string>();
  for (const { type, empty } of types) {
    if (exclude.includes(type)) continue;
    const seen = lastLive.get(type);
    if (!empty || (seen !== undefined && nowMs - seen < LIVE_GRACE_MS))
      live.add(GROUP[type] ?? type);
  }
  return live.size;
}

/** 01:00 to 06:00 in the event's time (decision 2): a LAN at 23:40 is in full swing. */
export function isLate(nowMs: number, timeZone: string): boolean {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(nowMs),
  );
  return hour >= 1 && hour < 6;
}
