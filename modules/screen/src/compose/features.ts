/**
 * The hero's own features and the Dashboard's graph (contracts/screen.md, The Director and
 * Widgets; design guideline sheets 10 and 13): tonight's highlight, "Today in numbers" and the
 * activity graph, each from facts the composed state already reads.
 */
import type { MotionPhase } from "./motion.js";
import { dayTextOf } from "./day-text.js";
import { GRAPH_MIN_HOURS, botGraphFields, collectingView, drawnLive, graphSettings, labelOf } from "./activity.js"; // prettier-ignore
import type { GraphSettings } from "./activity.js";
import type { BotHour } from "./bot-hours.js";
import { graphOf } from "./graph.js";
import type { Language } from "@lanstage/kit/i18n";
import { localGraph, localPeak, words } from "./words.js";
import type { Hour } from "./graph.js";
import type { Props } from "./layouts.js";
import type { AgendaItem } from "./widgets.js";

/** The kinds the day's phase calls its peak (Motion and burn-in drift): the evening's big items. */
const BIG_KINDS = new Set(["tournament", "ceremony"]);
const HIGHLIGHT_AHEAD_MS = 12 * 3600_000;

/** The zone's next tournament or ceremony of the next 12 hours; `items` are its phase items. */
export function highlightOf(items: readonly AgendaItem[], nowMs: number): AgendaItem | null {
  const ahead = items.filter((i) => {
    const starts = Date.parse(i.starts_at);
    return BIG_KINDS.has(i.kind) && starts > nowMs && starts <= nowMs + HIGHLIGHT_AHEAD_MS;
  });
  ahead.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  return ahead[0] ?? null;
}

/**
 * The next time highlightOf's answer may change: the soonest big item starting (it leaves) or
 * coming within 12 hours (it may enter). The zone is rebuilt then, as at a phase change.
 */
export function highlightChangeAt(items: readonly AgendaItem[], nowMs: number): number | null {
  let soonest: number | null = null;
  for (const i of items) {
    if (!BIG_KINDS.has(i.kind)) continue;
    const starts = Date.parse(i.starts_at);
    for (const t of [starts - HIGHLIGHT_AHEAD_MS, starts]) {
      if (t > nowMs && (soonest === null || t < soonest)) soonest = t;
    }
  }
  return soonest;
}

/** Screen's presence counts as the graphs read them (compose/stats.ts, presenceFacts). */
export interface Presence {
  online: Hour[];
  in_voice: Hour[];
  /** Absent from facts built before chat was counted: none. */
  messages?: Hour[];
  online_peak?: unknown;
  in_voice_peak?: unknown;
  messages_peak?: unknown;
}

/** What the features read of a zone's facts. */
export interface FeatureFacts {
  now: Date;
  timeZone: string;
  /** The event's language (#1606); absent: English. */
  lang?: Language;
  /** The zone's day phase (Motion and burn-in drift): "Today in numbers" plays at wind-down. */
  phase?: MotionPhase;
  /** The graphs' hours and the peaks of the last 24 hours (stats.ts, presenceFacts). */
  presence?: Presence | null;
  /** The bot's hours (bot-hours.ts) and the event's statistics window; null: no answer. */
  activity?: { hours: BotHour[]; window_hours: number } | null;
  /** A Studio preview: a graph still collecting says so instead of waiting (#987). */
  collecting?: boolean;
  /** Photos shared in the last 24 hours; absent while the wall is off or not read. */
  photosToday?: number | null;
  /** The player-hours of the event's window (top-games.ts, hoursPlayedOf); null: unknown. */
  hoursPlayed?: { hours: number; window_hours: number } | null;
}

/**
 * "Today in numbers" at wind-down (sheet 13): the last 24 hours, as the peaks count them, so a
 * night past midnight keeps its evening.
 */
export function todayFields(
  facts: FeatureFacts,
  unitsWide: number,
): Record<string, unknown> | null {
  if (facts.phase !== "wind_down") return null;
  const peak = facts.presence?.online_peak;
  const photos = facts.photosToday ?? 0;
  const played = facts.hoursPlayed ?? null;
  if (peak === undefined && photos === 0 && played === null) return null;
  return {
    title: words(facts.lang)("today.title"),
    day_text: dayTextOf(facts.now.getTime(), facts.timeZone, facts.lang),
    ...(played === null ? {} : { hours_played: played.hours, window_hours: played.window_hours }),
    ...(peak === undefined ? {} : { online_peak: localPeak(peak, facts.lang) }),
    // Left out at 0, as the hero rail leaves out a delay of 0: a template's section shows for
    // any number, so 0 would read "0 photos shared".
    ...(photos === 0 ? {} : { photos }),
    ...localGraph(graphOf(facts.presence?.online ?? [], unitsWide, undefined, timeTextOf(facts)), facts.lang), // prettier-ignore
  };
}

/**
 * The activity graph (`props`: its metric, window, type and colour; activity.ts) in a box
 * `unitsWide` units wide. The plain 24-hour bars of online, voice and chat are Screen's own
 * counts, each bar of `messages` its hour's total; every other graph is the bot's hours. Under
 * three hours it waits, and Studio's preview says "Collecting…" instead (`facts.collecting`).
 */
export function graphFields(
  props: Props,
  facts: FeatureFacts,
  unitsWide: number,
): Record<string, unknown> | null {
  const s = graphSettings(props);
  const found = drawnLive(s) ? liveGraph(s, facts, unitsWide) : botGraph(s, facts, unitsWide);
  return found ?? (facts.collecting === true ? collectingView(s, words(facts.lang)) : null);
}

const PEAKS = { online: "online_peak", in_voice: "in_voice_peak", messages: "messages_peak" } as const; // prettier-ignore

function liveGraph(s: GraphSettings, facts: FeatureFacts, unitsWide: number) {
  const key = s.metric === "games" ? "online" : s.metric;
  const hours = facts.presence?.[key] ?? [];
  if (hours.length < GRAPH_MIN_HOURS) return null;
  const peak = facts.presence?.[PEAKS[key]];
  return {
    metric: key,
    type: s.type,
    label: labelOf(s, words(facts.lang)),
    ...(peak === undefined ? {} : { peak: localPeak(peak, facts.lang) }),
    ...localGraph(graphOf(hours, unitsWide, undefined, timeTextOf(facts)), facts.lang),
  };
}

function botGraph(s: GraphSettings, facts: FeatureFacts, unitsWide: number) {
  const a = facts.activity;
  if (a == null) return null;
  return botGraphFields(s, a.hours, a.window_hours, facts.timeZone, facts.now.getTime(), unitsWide, facts.lang); // prettier-ignore
}

/** The event's wall clock at the build, `HH:MM`, as the graphs' hours read (stats.ts, hourlyOf). */
function timeTextOf(facts: FeatureFacts): string {
  const time = { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: facts.timeZone } as const; // prettier-ignore
  return new Intl.DateTimeFormat("en-GB", time).format(facts.now);
}
