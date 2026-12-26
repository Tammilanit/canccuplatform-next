/**
 * The activity graph as sheet 16 draws it (#987; contracts/screen.md, Widgets: `activity_graph`;
 * docs/design/widgets.md): online, in voice, chat or games played, over the last 24 hours, the
 * whole event or a custom number of hours, as bars, an area or hour by day, and each bar in the
 * colour of the game most played that hour. The plain 24-hour bars of online, voice and chat stay
 * on Screen's own counts, which grow by the minute (stats.ts); every other graph reads the bot's
 * hours (bot-hours.ts), which carry the week, player-hours and each hour's top game.
 */
import type { BotHour } from "./bot-hours.js";
import { graphOf } from "./graph.js";
import { localGraph } from "./words.js";
import type { Bar, Hour } from "./graph.js";
import type { Props } from "./layouts.js";
import type { Language } from "@lanstage/kit/i18n";
import { localTime, weekday, words } from "./words.js";
import type { Say, ScreenKey } from "./words.js";

export type Metric = "online" | "in_voice" | "messages" | "games";
export type GraphType = "bars" | "area" | "hour_by_day";

export interface GraphSettings {
  metric: Metric;
  /** Hours back from now, or the event's own statistics window (the bot's `window_hours`). */
  window: number | "event";
  type: GraphType;
  /** Each bar in the colour of its hour's top game (`colour: top_game`); bars only. */
  byGame: boolean;
}

const METRICS: readonly Metric[] = ["online", "in_voice", "messages", "games"];
const TYPES: readonly GraphType[] = ["bars", "area", "hour_by_day"];
/** The bot keeps a week by the hour for the screens (contracts/bot.md), so no window is longer. */
export const MAX_WINDOW_HOURS = 168;
/** Fewer hours than this are not yet a graph (widgets.md: "Collecting…"); the box waits. */
export const GRAPH_MIN_HOURS = 3;
/** More bars than this close up: at two days a bar is about a unit wide (director.css). */
const DENSE_BARS = 48;
/** The legend's games; every other top game shares the fifth colour. */
/** Bars between two initials, at least: each is two letters over a bar about a letter wide. */
const INITIALS_APART = 3;
const LEGEND_GAMES = 4;
const HOUR_MS = 3600_000;

const NAMES: Record<Metric, ScreenKey> = {
  online: "activity.metric.online",
  in_voice: "activity.metric.in_voice",
  messages: "activity.metric.messages",
  games: "activity.metric.games",
};

/** A box's props as the graph's settings; anything not one of them is its default. */
export function graphSettings(props: Props): GraphSettings {
  const metric = METRICS.find((m) => m === props.metric) ?? "online";
  const type = TYPES.find((t) => t === props.type) ?? "bars";
  const w = props.window;
  const custom = typeof w === "number" && Number.isInteger(w) && w >= 1 && w <= MAX_WINDOW_HOURS;
  const window = w === "event" ? "event" : custom ? w : 24;
  return { metric, window, type, byGame: props.colour === "top_game" };
}

/** Whether Screen's own counts draw it: the plain 24-hour bars of online, voice or chat. */
export const drawnLive = (s: GraphSettings): boolean =>
  s.metric !== "games" && s.window === 24 && s.type === "bars" && !s.byGame;

/**
 * "Online · 24 h", "In voice · whole event", "Games · hour by day", "Games · hour by day · 48 h",
 * "Online · 24 h · by top game". The player keys a graph by its label and its type (bars or area),
 * so the window and the colouring are part of the graph's identity (#1257).
 */
export function labelOf(s: GraphSettings, say: Say = words()): string {
  const over = s.window === "event" ? say("activity.window.event") : say("activity.window.hours", { n: s.window }); // prettier-ignore
  const parts = [say(NAMES[s.metric])];
  if (s.type === "hour_by_day") parts.push(say("activity.hour_by_day"));
  if (s.type !== "hour_by_day" || s.window !== "event") parts.push(over);
  if (s.byGame) parts.push(say("activity.by_game"));
  return parts.join(" · ");
}

/** What the box shows in Studio's preview while it waits: its label and "Collecting…". */
export const collectingView = (s: GraphSettings, say?: Say): Record<string, unknown> => ({
  metric: s.metric,
  type: s.type,
  label: labelOf(s, say),
  collecting: true,
  scale: [],
  points: [],
});

interface Point {
  at: number;
  value: number;
  top: string | null;
}

function valueOf(h: BotHour, metric: Metric): number | null {
  if (metric === "games") return Math.round(h.player_hours * 10) / 10;
  const v = h[metric];
  return v === null ? null : Math.round(v);
}

/** The window's hours that carry the metric, oldest first: an hour without it is no zero. */
function pointsOf(hours: readonly BotHour[], s: GraphSettings, nowMs: number, windowHours: number) {
  const from = nowMs - windowHours * HOUR_MS;
  const points: Point[] = [];
  for (const h of hours) {
    const at = Date.parse(h.hour);
    const value = valueOf(h, s.metric);
    if (at > from && at <= nowMs && value !== null) points.push({ at, value, top: h.top_game });
  }
  return points.sort((a, b) => a.at - b.at);
}

/**
 * The event's wall clock: an hour's `HH:MM`, its weekday and its date. `time` stays `HH:MM` for
 * the reckoning; `said` is the time as `lang` writes it.
 */
function clockOf(timeZone: string, lang: Language) {
  const parts = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone, ...o }); // prettier-ignore
  const time = parts({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const weekdays = parts({ weekday: "short" });
  const date = parts({ year: "numeric", month: "2-digit", day: "2-digit" });
  return {
    time: (ms: number) => time.format(ms),
    said: (ms: number) => localTime(time.format(ms), lang),
    weekday: (ms: number) => (lang === "en" ? weekdays.format(ms) : weekday(ms, timeZone, lang)),
    date: (ms: number) => date.format(ms),
    hour: (ms: number) => Number.parseInt(time.format(ms), 10),
  };
}

type Clock = ReturnType<typeof clockOf>;

/** The highest point, first reached; none while nothing was above 0. */
function peakOf(points: readonly Point[]): Point | undefined {
  let best: Point | undefined;
  for (const p of points) if (best === undefined || p.value > best.value) best = p;
  return best !== undefined && best.value > 0 ? best : undefined;
}

/** "peak 231 · 01:00", with the weekday over more than a day; "h" for player-hours. */
function peakText(peak: Point | undefined, s: GraphSettings, days: boolean, c: Clock, say: Say) {
  if (peak === undefined) return {};
  const when = days ? `${c.weekday(peak.at)} ${c.said(peak.at)}` : c.said(peak.at);
  const key = s.metric === "games" ? "activity.peak_hours" : "activity.peak";
  return { meta: say(key, { value: String(peak.value), when }) };
}

const letters = new Intl.Segmenter("en");

/**
 * "Demo Game" → "DG": the first letters of its first two words, so two games stay apart; a letter
 * as one reads it, an accent or an emoji whole.
 */
const initialsOf = (name: string): string =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => letters.segment(w)[Symbol.iterator]().next().value?.segment ?? "")
    .join("");

/**
 * The legend: the games that top the most hours (then the most counted), each a colour 1–4;
 * every other game's bars take colour 5. Each legend game's highest bar carries its initials.
 */
function byGame(points: readonly Point[], bars: readonly Bar[]) {
  const tops = new Map<string, { hours: number; value: number }>();
  for (const p of points) {
    if (p.top === null) continue;
    const t = tops.get(p.top) ?? { hours: 0, value: 0 };
    tops.set(p.top, { hours: t.hours + 1, value: t.value + p.value });
  }
  const games = [...tops.entries()]
    .sort(([a, x], [b, y]) => y.hours - x.hours || y.value - x.value || a.localeCompare(b))
    .slice(0, LEGEND_GAMES)
    .map(([name], i) => ({ name, colour: i + 1 }));
  const colour = new Map(games.map((g) => [g.name, g.colour]));
  const highest = new Map<string, number>();
  points.forEach((p, i) => {
    const best = highest.get(p.top ?? "");
    if (p.top !== null && colour.has(p.top) && (best === undefined || p.value > (points[best] as Point).value)) highest.set(p.top, i); // prettier-ignore
  });
  // Initials a few bars apart, the highest bars first: closer, two would run into each other.
  const initials = new Map<number, string>();
  const byHeight = [...highest.entries()].sort(([, a], [, b]) => (points[b] as Point).value - (points[a] as Point).value); // prettier-ignore
  for (const [name, i] of byHeight)
    if ([...initials.keys()].every((j) => Math.abs(i - j) >= INITIALS_APART))
      initials.set(i, initialsOf(name));
  const coloured = bars.map((b, i) => {
    const top = points[i]?.top ?? null;
    const label = initials.get(i);
    return {
      ...b,
      ...(top === null ? {} : { game: colour.get(top) ?? LEGEND_GAMES + 1 }),
      ...(label === undefined ? {} : { initial: label }),
    };
  });
  return { games, points: coloured };
}

/** Hour by day: a row a day of the window, 24 cells each, its level against the busiest hour. */
function hourByDay(points: readonly Point[], nowMs: number, c: Clock, say: Say) {
  const peak = peakOf(points);
  const top = peak?.value ?? 0;
  const days: { key: string; day_text: string; cells: { level: number; state: string }[] }[] = [];
  // Hour by hour, so a change of summer time never skips nor repeats a date.
  for (let at = points[0]?.at ?? nowMs; at <= nowMs; at += HOUR_MS) {
    const key = c.date(at);
    if (days.at(-1)?.key !== key) days.push({ key, day_text: c.weekday(at), cells: [] });
  }
  const today = c.date(nowMs);
  const hourNow = c.hour(nowMs);
  for (const day of days) {
    day.cells = Array.from({ length: 24 }, (_, h) => {
      const ahead = day.key === today && h > hourNow;
      return { level: 0, state: ahead ? "ahead" : "none" };
    });
  }
  // The night clocks go back has one hour of the day twice: its cell shows the busier, the first
  // on a tie, so the busiest hour keeps its ring (#1257).
  const shown = new Map<object, number>();
  for (const p of points) {
    const cell = days.find((d) => d.key === c.date(p.at))?.cells[c.hour(p.at)];
    if (cell === undefined || (shown.get(cell) ?? -1) >= p.value) continue;
    shown.set(cell, p.value);
    cell.level = top > 0 ? Math.round((10 * p.value) / top) : 0;
    cell.state = p === peak ? "peak" : "past";
  }
  return {
    days: days.map(({ day_text, cells }) => ({ day_text, cells })),
    ...(peak === undefined
      ? {}
      : { meta: say("activity.busiest", { when: `${c.weekday(peak.at)} ${c.said(peak.at)}` }) }),
  };
}

/**
 * The graph over the bot's hours (`windowHours`: the event's statistics window), in a box
 * `unitsWide` units wide; null under three hours.
 */
export function botGraphFields(
  s: GraphSettings,
  hours: readonly BotHour[],
  windowHours: number,
  timeZone: string,
  nowMs: number,
  unitsWide: number,
  lang: Language = "en",
): Record<string, unknown> | null {
  const say = words(lang);
  const span = s.window === "event" ? windowHours : s.window;
  const points = pointsOf(hours, s, nowMs, span);
  if (points.length < GRAPH_MIN_HOURS) return null;
  const c = clockOf(timeZone, lang);
  const head = { metric: s.metric, type: s.type, label: labelOf(s, say) };
  if (s.type === "hour_by_day") return { ...head, ...hourByDay(points, nowMs, c, say), scale: [], points: [] }; // prettier-ignore
  const series: Hour[] = points.map((p) => ({ time_text: c.time(p.at), value: p.value }));
  // Over more than a day, each first hour of a day is named by its weekday instead of its time;
  // while the hours hold no day's change yet (begun today), by their times as a day's (#1257).
  const starts = points.map((p, i) => (i > 0 && c.date(p.at) !== c.date((points[i - 1] as Point).at) ? c.weekday(p.at) : undefined)); // prettier-ignore
  const days = span > 24 && starts.some((d) => d !== undefined) ? starts : undefined;
  const graph = localGraph(graphOf(series, unitsWide, days, c.time(nowMs)), lang);
  const meta = peakText(peakOf(points), s, span > 24, c, say);
  if (s.type === "area") {
    // Each column of the area rises from the point before it to its own (director.css).
    const area = graph.points.map((p, i) => ({ ...p, from: (graph.points[i - 1] ?? p).level }));
    return { ...head, shape: "area", ...meta, scale: graph.scale, points: area };
  }
  const shape = points.length > DENSE_BARS ? "dense" : "bars";
  if (!s.byGame) return { ...head, shape, ...meta, ...graph };
  return { ...head, shape, ...meta, scale: graph.scale, ...byGame(points, graph.points) };
}
