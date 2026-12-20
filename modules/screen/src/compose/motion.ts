/**
 * A zone's energy level (contracts/screen.md, Motion and burn-in drift): the day's phase from the
 * agenda, the level composed from the event's setting, the zone's pin, Follow the day, quiet hours
 * and the theme's cap, and the next change of that level. Pure: the clock and the items come in.
 */
import { MOTION_LEVELS, legacyMotion } from "@lanstage/ui";
import type { LegacyMotion, MotionLevel } from "@lanstage/ui";
import type { AgendaItem } from "./widgets.js";

// The levels and their three-way form are the shared vocabulary's (packages/ui, motion.ts).
export { MOTION_LEVELS, legacyMotion };
export type { LegacyMotion, MotionLevel };
export type MotionPhase = "quiet_hours" | "wind_down" | "doors" | "peak" | "build_up";
/** The theme's `motion` token, which caps the level (contracts/theming.md). */
export type ThemeMotion = LegacyMotion;

const HOUR_MS = 60 * 60 * 1000;
/** How far ahead the next change is looked for (the Motion card's `next`). */
export const NEXT_HORIZON_MS = 24 * HOUR_MS;
const PEAK_KINDS = new Set(["tournament", "ceremony"]);

export const isMotionLevel = (v: unknown): v is MotionLevel =>
  MOTION_LEVELS.includes(v as MotionLevel);

export function themeMotionOf(tokens: { motion?: unknown } | undefined): ThemeMotion {
  const m = tokens?.motion;
  return m === "calm" || m === "none" ? m : "moderate";
}

const rank = (l: MotionLevel): number => MOTION_LEVELS.indexOf(l);
const atMost = (l: MotionLevel, cap: MotionLevel): MotionLevel => (rank(l) > rank(cap) ? cap : l);

/** The items that set a zone's phase: public, scheduled, of the zone or of no zone. */
export function phaseItems(items: readonly AgendaItem[], zoneKey: string): AgendaItem[] {
  return items.filter(
    (i) =>
      i.visibility === "public" &&
      (i.status ?? "scheduled") === "scheduled" &&
      (i.zone == null || i.zone === zoneKey),
  );
}

/** When an item stops counting: its end; quiet hours without one never run (as the rail has it). */
function endOf(item: AgendaItem): number | null {
  if (item.ends_at !== null) return Date.parse(item.ends_at);
  return item.kind === "quiet_hours" ? null : Date.parse(item.starts_at) + HOUR_MS;
}

const runs = (item: AgendaItem, at: number): boolean => {
  const end = endOf(item);
  return Date.parse(item.starts_at) <= at && end !== null && at < end;
};

/** The day's phase at `at`; `items` already kept to the zone's (phaseItems). The first that holds wins. */
export function phaseAt(items: readonly AgendaItem[], at: number): MotionPhase {
  const quiet = items.filter((i) => i.kind === "quiet_hours");
  if (quiet.some((i) => runs(i, at))) return "quiet_hours";
  if (
    quiet.some((i) => {
      const start = Date.parse(i.starts_at);
      return start > at && start - at <= HOUR_MS;
    })
  ) {
    return "wind_down";
  }
  if (items.some((i) => i.kind === "doors" && runs(i, at))) return "doors";
  if (items.some((i) => PEAK_KINDS.has(i.kind) && runs(i, at))) return "peak";
  return "build_up";
}

export interface LevelInputs {
  /** The event's setting `motion_level`. */
  eventLevel: MotionLevel;
  followTheDay: boolean;
  /** The zone's own `motion_level`, or null. */
  pin: MotionLevel | null;
  themeMotion: ThemeMotion;
}

/** One step calmer (never below `calm`) or livelier (never above `party`); `none` never moves. */
function stepped(base: MotionLevel, step: "calmer" | "livelier"): MotionLevel {
  if (base === "none") return base;
  if (step === "calmer") return base === "calm" ? "calm" : (MOTION_LEVELS[rank(base) - 1] ?? base);
  return MOTION_LEVELS[Math.min(rank(base) + 1, 3)] ?? base;
}

/** Steps 1–2: the base, moved one step by the phase while Follow the day is on and nothing is pinned. */
export function baseLevel(input: LevelInputs, phase: MotionPhase): MotionLevel {
  if (input.pin !== null) return input.pin;
  const base = input.eventLevel;
  if (!input.followTheDay) return base;
  if (phase === "doors" || phase === "wind_down") return stepped(base, "calmer");
  if (phase === "peak") return stepped(base, "livelier");
  return base;
}

/** Step 4, the theme's cap; nothing after the base raises a level. */
function capped(level: MotionLevel, themeMotion: ThemeMotion): MotionLevel {
  if (themeMotion === "none") return "none";
  return themeMotion === "calm" ? atMost(level, "calm") : level;
}

/** Steps 1–4 (the device's reduced motion is the player's). Nothing after the base raises it. */
export function levelOf(input: LevelInputs, phase: MotionPhase): MotionLevel {
  const level = baseLevel(input, phase);
  return capped(phase === "quiet_hours" ? atMost(level, "calm") : level, input.themeMotion);
}

/**
 * Steps 1–4 with a scene in place of the day's phase (D5): while Follow the day is on and nothing
 * is pinned, the scene's level replaces the base or moves it a step; its quiet mode keeps the level
 * at most `calm`, as quiet hours do, also for a pinned zone. The presets give levelOf's answer.
 */
export function sceneLevel(
  input: LevelInputs,
  scene: { motion: MotionLevel | "calmer" | "livelier" | null; quiet: boolean },
): MotionLevel {
  let level = input.pin ?? input.eventLevel;
  const m = scene.motion;
  if (input.pin === null && input.followTheDay && m !== null) {
    level = m === "calmer" || m === "livelier" ? stepped(level, m) : m;
  }
  return capped(scene.quiet ? atMost(level, "calm") : level, input.themeMotion);
}

/** Where the hype moves the level up (#787 D13): calm below the first, lively below the second. */
export const HYPE_BANDS = [0.35, 0.7] as const;

/**
 * The hype's step of the level (#787 D13): the level steps 1–4 compose is the ceiling, and the
 * hype moves the screen from `calm` up to it. `none` never moves. Moments' band rule keeps the
 * hype in one band 5 minutes at least, so the level never flickers.
 */
export function hypedLevel(ceiling: MotionLevel, hype: number): MotionLevel {
  if (ceiling === "none") return "none";
  const band: MotionLevel =
    hype >= HYPE_BANDS[1] ? "party" : hype >= HYPE_BANDS[0] ? "lively" : "calm";
  return atMost(band, ceiling);
}

/** Every time the phase may change after `at`: each item's start and end, and an hour before quiet hours. */
function boundaries(items: readonly AgendaItem[], at: number, until: number): number[] {
  const times = new Set<number>();
  for (const i of items) {
    const start = Date.parse(i.starts_at);
    const end = endOf(i);
    const candidates = [start, end, i.kind === "quiet_hours" ? start - HOUR_MS : null];
    for (const t of candidates) if (t !== null && t > at && t <= until) times.add(t);
  }
  return [...times].sort((a, b) => a - b);
}

export interface ZoneMotion {
  level: MotionLevel;
  phase: MotionPhase;
  /** The next change of the level within NEXT_HORIZON_MS, or null. */
  next: { level: MotionLevel; phase: MotionPhase; at: number } | null;
}

/** The zone's level and phase at `at`, and when the level next changes. */
export function zoneMotion(
  input: LevelInputs,
  items: readonly AgendaItem[],
  at: number,
): ZoneMotion {
  const phase = phaseAt(items, at);
  const level = levelOf(input, phase);
  for (const t of boundaries(items, at, at + NEXT_HORIZON_MS)) {
    const p = phaseAt(items, t);
    const l = levelOf(input, p);
    if (l !== level) return { level, phase, next: { level: l, phase: p, at: t } };
  }
  return { level, phase, next: null };
}

/**
 * The next time the day's phase changes, whatever the level does (a pinned zone's level never
 * moves): what reads the phase, such as "Today in numbers" at wind-down, is rebuilt then.
 */
export function nextPhaseAt(items: readonly AgendaItem[], at: number): number | null {
  const phase = phaseAt(items, at);
  for (const t of boundaries(items, at, at + NEXT_HORIZON_MS)) {
    if (phaseAt(items, t) !== phase) return t;
  }
  return null;
}

/** The event's motion settings as Screen reads them, defaults for anything else. */
export function eventMotion(settings: { get(key: string, fallback: unknown): unknown }): {
  eventLevel: MotionLevel;
  followTheDay: boolean;
} {
  const level = settings.get("motion_level", "lively");
  return {
    eventLevel: isMotionLevel(level) ? level : "lively",
    followTheDay: settings.get("follow_the_day", true) !== false,
  };
}
