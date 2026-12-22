/**
 * The organiser's times (#1485; contracts/moments.md, Times on the screens): every time the hall
 * sees that Moments sets and the organiser may change, with its default and range, in one place.
 * The event's own sit in `moments_priorities.times`; the pizza rule's and the sound's sit with
 * those settings but take their default and range from here. A stored value that is missing, not
 * a whole number or out of its range reads as the default, so a screen never breaks on it.
 *
 * What stays a constant, and why, is listed in the PR of #1485: technical times (retries, polls,
 * caches, leases) and the motion inside an effect.
 */
import type { SqlClient } from "@lanstage/kit";

export interface Range {
  default: number;
  min: number;
  max: number;
  /** As a refusal names it: "How long the hype builds is 5 to 240 min." */
  says: string;
  unit: "s" | "min";
}

export const TIMES = {
  updated_seconds: {
    default: 60,
    min: 10,
    max: 600,
    says: "How long an edited announcement shows Updated",
    unit: "s",
  },
  all_clear_seconds: {
    default: 60,
    min: 10,
    max: 600,
    says: "How long All clear shows",
    unit: "s",
  },
  hype_build_minutes: {
    default: 60,
    min: 5,
    max: 240,
    says: "How long the hype builds",
    unit: "min",
  },
  hype_fall_minutes: {
    default: 20,
    min: 0,
    max: 120,
    says: "How long the hype falls",
    unit: "min",
  },
} as const satisfies Record<string, Range>;

export type TimeKey = keyof typeof TIMES;
export type Times = Record<TimeKey, number>;
export const TIME_KEYS = Object.keys(TIMES) as TimeKey[];

/** The pizza rule's own: how long On the way stays past its estimate, should the food come late. */
export const PIZZA_LATE: Range = {
  default: 15,
  min: 0,
  max: 120,
  says: "`late_minutes`",
  unit: "min",
};

/** The sound's own: the least time between two ambient sounds on a zone (`ambient_gap`). */
export const AMBIENT_GAP: Range = {
  default: 30,
  min: 0,
  max: 600,
  says: "`ambient_gap_seconds`",
  unit: "s",
};

export const DEFAULT_TIMES: Times = Object.fromEntries(
  TIME_KEYS.map((k) => [k, TIMES[k].default]),
) as Times;

export const inRange = (v: unknown, r: Range): v is number =>
  Number.isInteger(v) && (v as number) >= r.min && (v as number) <= r.max;

/** The stored value, or the default when it is missing or bad. */
export const valueOf = (v: unknown, r: Range): number => (inRange(v, r) ? v : r.default);

/** Why a value is refused: "`late_minutes` is 0 to 120." */
export const refusal = (r: Range): string =>
  `${r.says} is ${String(r.min)} to ${String(r.max)}${r.says.startsWith("`") ? "" : ` ${r.unit}`}.`;

/** The stored times over the defaults, field by field. */
export function timesOf(json: unknown): Times {
  const o = (typeof json === "object" && json !== null ? json : {}) as Record<string, unknown>;
  return Object.fromEntries(TIME_KEYS.map((k) => [k, valueOf(o[k], TIMES[k])])) as Times;
}

/** Why a `PUT`'s `times` is refused, or null; a missing field keeps its stored value. */
export function checkTimes(body: unknown): string | null {
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return "`times` is an object.";
  for (const [k, v] of Object.entries(body)) {
    // Not `k in TIMES`: that also matches inherited names such as `toString`.
    if (!Object.hasOwn(TIMES, k)) return `\`times\` has no \`${k}\`.`;
    const r: Range = TIMES[k as TimeKey];
    if (!inRange(v, r)) return refusal(r);
  }
  return null;
}

/** `patch` over `before`, for storing. */
export const mergeTimes = (before: Times, patch: Record<string, unknown>): Times =>
  timesOf({ ...before, ...patch });

/** The event's times, read where they are used, so a save reaches the next moment at once. */
export async function loadTimes(c: SqlClient): Promise<Times> {
  const { rows } = await c.query(`SELECT times FROM moments_priorities`, []);
  return timesOf(rows[0]?.times);
}
