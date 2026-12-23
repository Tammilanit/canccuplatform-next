/**
 * News for the pool (contracts/screen.md, The pool, News; #923 D10): when a pool widget's notable
 * content changes (new standings, a result, a food order's step, a new leader in the top games or
 * the top three playing, a milestone online), its widgets carry `news_at`, and the player gives it
 * the next turn of the box that turns first (player/src/news.ts). The last fingerprint of each type
 * is kept per event in Valkey, so every zone and container marks the same moment; a first sight is
 * no news, as nothing changed that anyone saw.
 */
import { platformKey } from "@lanstage/kit";
import type { Kv } from "../kv.js";
import { DEFAULT_TIMES } from "./times.js";

/**
 * How long a mark is news unless the event sets its `news_seconds` (times.ts): the player looks
 * at it as long (player/src/news.ts, from the state's `display.times`).
 */
export const NEWS_MS = DEFAULT_TIMES.news_seconds * 1000;
const KEEP_MS = 6 * 3600_000;

/** Round figures online worth a cheer: 50 to 300 by fifty, 400, 500, then every 250. */
export function milestoneOf(online: number): number {
  const steps = [50, 100, 150, 200, 250, 300, 400, 500];
  if (online >= 500) return Math.floor(online / 250) * 250;
  return [...steps].reverse().find((s) => online >= s) ?? 0;
}

const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? (v as Record<string, unknown>[]) : [];

/** What counts as news in a view: null for a type that has none, or an empty view. */
export function notableKey(widget: string, view: Record<string, unknown>): string | null {
  if (view.empty) return null;
  switch (widget) {
    case "leaderboard":
      return JSON.stringify(list(view.rows).map((r) => [r.rank, r.name, r.points]));
    case "bracket":
      return JSON.stringify(list(view.matches).map((m) => [m.label, m.state, m.results]));
    case "food_status":
      return JSON.stringify(list(view.orders).map((o) => [o.seq, o.state]));
    case "top_games":
      return JSON.stringify(list(view.games)[0]?.name ?? null);
    case "now_playing":
      return JSON.stringify(
        list(view.games)
          .slice(0, 3)
          .map((g) => g.name)
          .sort(),
      );
    case "stats":
      return typeof view.online === "number" ? String(milestoneOf(view.online)) : null;
    default:
      return null;
  }
}

interface Mark {
  key: string;
  at: number | null;
}

/** What a bad read is logged on: the compose's logger (state.ts). */
export interface NewsLog {
  warn(obj: object, msg: string): void;
}

const isMark = (v: unknown): v is Mark =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as Mark).key === "string" &&
  (typeof (v as Mark).at === "number" || (v as Mark).at === null);

/** Each event's bad value last warned about: a preview never rewrites it, so it is read again. */
const warned = new Map<string, string>();

/**
 * The stored marks, or none for a value that is not a JSON object (#1192): a bad value threw in
 * every compose of the event until it expired, 6 h on, and its screens got no new state. Entries
 * that are not a mark go; the next write stores what is left.
 */
function readMarks(store: string, raw: string | null, log?: NewsLog): Record<string, Mark> {
  if (raw === null) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = undefined;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    if (warned.get(store) !== raw) {
      warned.set(store, raw);
      log?.warn({ key: store }, "news marks unreadable; read as none until the next write");
    }
    return {};
  }
  warned.delete(store);
  return Object.fromEntries(Object.entries(parsed).filter(([, v]) => isMark(v)));
}

interface Composed {
  regions: { widgets: { widget: string; view: Record<string, unknown>; news_at?: string }[] }[];
}

/** Whether `next` is news after `prev`: a milestone only going up, anything else changing. */
const isNews = (widget: string, prev: string, next: string): boolean =>
  widget === "stats" ? Number(next) > Number(prev) : next !== prev;

/**
 * The mark a view is kept under: a type, but the standings and a bracket per tournament they name
 * (#1495, D9). Zones may show two tournaments' at once, and each zone's build would mark the
 * other's rows as news again.
 */
function markOf(widget: string, view: Record<string, unknown>): string {
  const id = view.tournament_id;
  const perTournament = widget === "leaderboard" || widget === "bracket";
  return perTournament && typeof id === "string" ? `${widget}:${id}` : widget;
}

/** Marks the zone's views with `news_at`, keeping each type's fingerprint per event. */
export async function markNews(
  kv: Kv,
  tenantId: string,
  views: readonly Composed[],
  now: Date,
  /** False for a preview (another time, a draft): it reads the marks, never moves them. */
  write = true,
  log?: NewsLog,
  newsMs = NEWS_MS,
): Promise<void> {
  const widgets = views.flatMap((v) => v.regions.flatMap((r) => r.widgets));
  const seen = new Map<string, { widget: string; key: string }>();
  // A correction's standings are kept quietly, no news (#1495, E7; the view's `corrected`).
  const quiet = new Set<string>();
  for (const w of widgets) {
    const key = notableKey(w.widget, w.view);
    const mark = markOf(w.widget, w.view);
    if (key === null || seen.has(mark)) continue;
    seen.set(mark, { widget: w.widget, key });
    if (w.view.corrected === true) quiet.add(mark);
  }
  if (seen.size === 0) return;
  const store = platformKey("screen", "news", tenantId);
  const marks = readMarks(store, await kv.get(store), log);
  let changed = false;
  for (const [mark, { widget, key }] of seen) {
    const prev = marks[mark];
    if (prev?.key === key) continue;
    // A milestone's key only goes up, so a dip and a return is not news again.
    const kept = widget === "stats" && prev ? String(Math.max(Number(prev.key), Number(key))) : key;
    const at =
      prev !== undefined && !quiet.has(mark) && isNews(widget, prev.key, key)
        ? now.getTime()
        : (prev?.at ?? null);
    // A dip in a milestone's count leaves the mark as it was: nothing to write.
    if (prev && prev.key === kept && prev.at === at) continue;
    marks[mark] = { key: kept, at };
    changed = true;
  }
  if (changed && write) await kv.set(store, JSON.stringify(marks), KEEP_MS);
  for (const w of widgets) {
    const at = marks[markOf(w.widget, w.view)]?.at;
    if (typeof at === "number" && now.getTime() - at < newsMs) {
      w.news_at = new Date(at).toISOString();
    }
  }
}
