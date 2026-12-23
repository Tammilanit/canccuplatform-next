/**
 * The Live data list (#1498, U5 C, E2, O8; the drawing the product owner accepted on 2026-12-22):
 * each feed the boxes draw from, in plain words. A problem says what is wrong, which boxes it
 * empties and until when, with the page where it is fixed; what works folds into one line; a
 * feed the event switched off is "not used". The tones carry the meaning in the words too:
 * `down` broken or missing (boxes are empty because of it), `late` needs time or a small thing,
 * `info` starts by itself, `ok` coming in. Pure: live-data-read.ts gathers the facts.
 */
import { GRAPH_MIN_HOURS } from "../compose/activity.js";
import type { FoodOrder } from "../compose/food.js";
import { BOT_GONE_MS, freshnessOf } from "../compose/fresh.js";
import type { BotFeed } from "../compose/fresh.js";
import type { AgendaItem } from "../compose/widgets.js";
import { counted, nameOf } from "./messages.js";
import type { MessageKey, Translate } from "./messages.js";
import { clockDay, since, STUDIO } from "./views.js";

export type Tone = "down" | "late" | "info" | "ok";
export type Source = "discord" | "graph" | "agenda" | "food" | "tournament" | "photos" | "slideshow"; // prettier-ignore
/** The parts live-data-read.ts reads apart: `stored` holds food, photos and the slideshow. */
export type Part = "bot" | "stored" | "tournament";

/** What the list reads: each feed's state as Screen knows it now. */
export interface LiveFacts {
  nowMs: number;
  timeZone: string;
  flags: Readonly<Record<string, boolean>>;
  bot: {
    /** Each feed's last minute count (fresh.ts); null: none heard in a day. */
    presence: number | null;
    voice: number | null;
    /** The last count's people online; null: none kept. */
    online: number | null;
    /** The bot's own word while it never counted: null when it was not asked or did not answer. */
    available: boolean | null;
    /**
     * Hours of counts the activity graph has from the feeds that are on (stats.ts, hourlyOf):
     * presence, else chat; null while neither is on.
     */
    hours: number | null;
  };
  /** The run of show; null: it did not answer. */
  agenda: readonly AgendaItem[] | null;
  food: readonly FoodOrder[];
  /** The tournament's read; null: none to read here. */
  tourney: { answered: boolean; lateSince: number | null } | null;
  photos: { count: number; lastAt: number | null };
  slideshow: { playlists: number; idle: readonly string[]; playing: number };
  /** The parts that could not be read just now: their lines say so, never what their fallback looks like. */
  unread: ReadonlySet<Part>;
}

export interface LiveRow {
  source: Source;
  tone: Tone;
  title: string;
  meta: string;
  /** Where it is fixed, for a holder of `right` only. */
  fix?: { href: string; right: string; label: string };
}

export interface LiveData {
  /** The problems, broken first, then what needs time, then what starts by itself. */
  rows: LiveRow[];
  ok: LiveRow[];
  /** "Tournament (switched off for this event)". */
  off: string[];
}

type Verdict = LiveRow | { off: MessageKey } | null;

const TONES: readonly Tone[] = ["down", "late", "info"];
/** The bot's boxes, in the order the list names them, by the feed whose count dates them. */
const BOT_BOXES: readonly [string, BotFeed][] = [
  ["now_playing", "presence"],
  ["stats", "presence"],
  ["voice_rooms", "voice"],
  ["top_games", "presence"],
  ["activity_graph", "presence"],
];

const HOUR_MS = 3_600_000;
const FEEDS: readonly BotFeed[] = ["presence", "voice"];

function joined(t: Translate, items: readonly string[]): string {
  if (items.length < 2) return items.join("");
  return t("ld.and", { list: items.slice(0, -1).join(", "), last: items[items.length - 1] ?? "" });
}

function clock(f: LiveFacts, ms: number): string {
  return clockDay(new Date(ms).toISOString(), f.nowMs, f.timeZone);
}

function duration(t: Translate, ms: number): string {
  const all = Math.max(1, Math.ceil(ms / 60_000));
  return all < 60 ? t("ld.time_min", { m: all }) : t("ld.time_h", { h: Math.floor(all / 60), m: all % 60 }); // prettier-ignore
}

/** How far `nowMs` is into its hour on the event's clock (a zone half an hour off UTC too). */
function intoHour(nowMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, minute: "2-digit", second: "2-digit" }).formatToParts(new Date(nowMs)); // prettier-ignore
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return (part("minute") * 60 + part("second")) * 1000 + (nowMs % 1000);
}

function boxesOf(t: Translate, feeds: ReadonlySet<BotFeed>): string[] {
  return BOT_BOXES.filter(([, feed]) => feeds.has(feed)).map(([type]) => nameOf(t, "widget", type));
}

const bot = (label: MessageKey, t: Translate) => ({ href: "/bot/", right: "bot.connection.read", label: t(label) }); // prettier-ignore
const health = (t: Translate) => ({ href: "/admin/health-view", right: "admin.health.read", label: t("ld.health") }); // prettier-ignore

const unread = (t: Translate, source: Source): LiveRow => ({ source, tone: "info", title: t(`ld.name.${source}`), meta: t("ld.unread") }); // prettier-ignore

/** A feed's state: `none` while it sent no count in a day. */
function stateOf(f: LiveFacts, feed: BotFeed): "none" | "live" | "late" | "gone" {
  const at = f.bot[feed];
  return at === null ? "none" : freshnessOf(at, f.nowMs);
}

/**
 * Each feed that is on gets its own line and state (#1505): one that sends nothing while the
 * other counts says so, and one late is never called gone because the other is. Feeds in the
 * same state since the same minute share one line, as when the bot stops.
 */
function discord(t: Translate, f: LiveFacts): Verdict[] {
  const on = FEEDS.filter((feed) => f.flags[`bot.${feed}`] !== false);
  if (f.flags["bot.enabled"] === false || on.length === 0) return [{ off: "ld.off.switched" }];
  if (f.unread.has("bot")) return [unread(t, "discord")];
  const base = { source: "discord" as const };
  const check = bot("ld.discord.check", t);
  if (on.every((feed) => stateOf(f, feed) === "none")) {
    if (f.bot.available === true) return [{ ...base, tone: "info", title: t("ld.discord.first"), meta: t("ld.nothing") }]; // prettier-ignore
    const empty = t("ld.discord.empty", { boxes: joined(t, boxesOf(t, new Set(on))) });
    return f.bot.available === false
      ? [{ ...base, tone: "down", title: t("ld.discord.off"), meta: empty, fix: bot("ld.discord.connect", t) }] // prettier-ignore
      : [{ ...base, tone: "down", title: t("ld.discord.silent"), meta: empty, fix: check }];
  }
  const groups = new Map<string, BotFeed[]>();
  for (const feed of on) {
    const state = stateOf(f, feed);
    if (state === "live") continue;
    const key = state === "none" ? feed : `${state} ${clock(f, f.bot[feed] ?? 0)}`;
    groups.set(key, [...(groups.get(key) ?? []), feed]);
  }
  const rows: Verdict[] = [...groups.values()].map((feeds) => {
    const [feed = "presence"] = feeds;
    const boxes = boxesOf(t, new Set(feeds));
    const one = feeds.length < on.length;
    const at = f.bot[feed];
    if (at === null) {
      const meta = counted(t, "ld.discord.empty", boxes.length, { boxes: joined(t, boxes) });
      return { ...base, tone: "down", title: t(`ld.discord.none.${feed}`), meta, fix: check };
    }
    const values = { boxes: joined(t, boxes), from: clock(f, at), hide: clock(f, at + BOT_GONE_MS) }; // prettier-ignore
    const key = freshnessOf(at, f.nowMs) === "late" ? "ld.discord.late" : "ld.discord.gone";
    const title = one ? t(`ld.discord.stopped.${feed}`) : t("ld.discord.stopped");
    return { ...base, tone: "down", title, meta: counted(t, key, boxes.length, values), fix: check }; // prettier-ignore
  });
  const live = on.filter((feed) => stateOf(f, feed) === "live");
  if (live.length > 0) {
    const ago = since(t, new Date(Math.max(...live.map((feed) => f.bot[feed] ?? 0))).toISOString(), f.nowMs); // prettier-ignore
    // People online come with the presence count: shown only while it is live.
    const meta = !live.includes("presence") || f.bot.online === null ? t("ld.discord.ok_counted", { ago }) : t("ld.discord.ok", { online: f.bot.online, ago }); // prettier-ignore
    rows.push({ ...base, tone: "ok", title: t("ld.name.discord"), meta });
  }
  return rows;
}

/**
 * While the bot counts and the graph's own feed is live: otherwise Discord's line names the graph,
 * or no feed of the graph is on.
 */
function graph(t: Translate, f: LiveFacts, counting: boolean): Verdict {
  const n = f.bot.hours;
  if (!counting || n === null || f.unread.has("bot")) return null;
  if (f.flags["bot.presence"] !== false && stateOf(f, "presence") !== "live") return null;
  const base = { source: "graph" as const };
  if (n >= GRAPH_MIN_HOURS) return { ...base, tone: "ok", title: t("ld.name.graph"), meta: t("ld.graph.ok", { n }) }; // prettier-ignore
  // A new hour's bar starts on the event's clock hour (stats.ts, hourlyOf).
  const left = HOUR_MS - intoHour(f.nowMs, f.timeZone) + (GRAPH_MIN_HOURS - 1 - n) * HOUR_MS;
  return { ...base, tone: "late", title: t("ld.graph.collecting"), meta: t("ld.graph.to_go", { time: duration(t, left) }) }; // prettier-ignore
}

function agenda(t: Translate, f: LiveFacts): Verdict {
  const base = { source: "agenda" as const };
  if (f.agenda === null)
    return { ...base, tone: "down", title: t("ld.agenda.silent"), meta: t("ld.agenda.nothing_meta"), fix: health(t) }; // prettier-ignore
  const items = f.agenda.filter((i) => i.status !== "cancelled");
  const starts = (i: AgendaItem) => Date.parse(i.starts_at);
  const now = items.filter((i) => starts(i) <= f.nowMs && i.ends_at !== null && Date.parse(i.ends_at) > f.nowMs); // prettier-ignore
  if (now.length > 0) {
    const last = now.reduce((a, b) => (starts(b) > starts(a) ? b : a));
    return { ...base, tone: "ok", title: t("ld.name.agenda"), meta: t("ld.agenda.now", { title: last.title }) }; // prettier-ignore
  }
  const next = items.filter((i) => starts(i) > f.nowMs).sort((a, b) => starts(a) - starts(b))[0];
  if (next !== undefined)
    return { ...base, tone: "ok", title: t("ld.name.agenda"), meta: t("ld.agenda.next", { title: next.title, time: clock(f, starts(next)) }) }; // prettier-ignore
  const fix = { href: "/agenda/", right: "agenda.items.write", label: t("ld.agenda.open") };
  return { ...base, tone: "late", title: t("ld.agenda.nothing"), meta: t("ld.agenda.nothing_meta"), fix }; // prettier-ignore
}

function food(t: Translate, f: LiveFacts): Verdict {
  if (f.flags["pizza.enabled"] === false) return { off: "ld.off.switched" };
  if (f.unread.has("stored")) return unread(t, "food");
  const open = f.food.filter((o) => o.state === "open").length;
  const meta = open === 0 ? t("ld.food.none") : counted(t, "ld.food.open", open, { n: open });
  return { source: "food", tone: "ok", title: t("ld.name.food"), meta };
}

function tournament(t: Translate, f: LiveFacts): Verdict {
  if (f.flags["tournament.enabled"] === false) return { off: "ld.off.switched" };
  if (f.unread.has("tournament")) return unread(t, "tournament");
  if (f.tourney === null) return null;
  const base = { source: "tournament" as const };
  if (f.tourney.lateSince === null) return { ...base, tone: "ok", title: t("ld.name.tournament"), meta: t("ld.tournament.ok") }; // prettier-ignore
  const time = clock(f, f.tourney.lateSince);
  const meta = f.tourney.answered ? t("ld.tournament.kept", { time }) : t("ld.tournament.empty", { time }); // prettier-ignore
  return { ...base, tone: "down", title: t("ld.tournament.silent"), meta, fix: health(t) };
}

function photos(t: Translate, f: LiveFacts): Verdict {
  // The wall is off unless the event switched it on (contracts/screen.md, Photos).
  if (f.flags["screen.photos"] !== true) return { off: "ld.off.switched" };
  if (f.unread.has("stored")) return unread(t, "photos");
  const base = { source: "photos" as const };
  if (f.photos.count === 0 || f.photos.lastAt === null)
    return { ...base, tone: "info", title: t("ld.photos.first"), meta: t("ld.nothing") };
  return { ...base, tone: "ok", title: t("ld.name.photos"), meta: t("ld.photos.ok", { time: clock(f, f.photos.lastAt) }) }; // prettier-ignore
}

function slideshow(t: Translate, f: LiveFacts): Verdict {
  if (f.unread.has("stored")) return unread(t, "slideshow");
  const s = f.slideshow;
  if (s.playlists === 0) return { off: "ld.off.no_playlist" };
  const base = { source: "slideshow" as const };
  if (s.idle.length > 0) {
    const fix = { href: `${STUDIO}schedule`, right: "screen.content.write", label: t("ld.slideshow.open") }; // prettier-ignore
    return { ...base, tone: "late", title: t("ld.slideshow.idle"), meta: t("ld.slideshow.idle_meta", { zones: joined(t, s.idle) }), fix }; // prettier-ignore
  }
  if (s.playing === 0) return null;
  return { ...base, tone: "ok", title: t("ld.name.slideshow"), meta: counted(t, "ld.slideshow.ok", s.playing, { n: s.playing }) }; // prettier-ignore
}

export function liveData(t: Translate, f: LiveFacts): LiveData {
  const first = discord(t, f);
  const counting = first.some((v) => v !== null && "tone" in v && v.tone === "ok");
  const verdicts: [Source, Verdict][] = [
    ...first.map((v): [Source, Verdict] => ["discord", v]),
    ["graph", graph(t, f, counting)],
    ["agenda", agenda(t, f)],
    ["food", food(t, f)],
    ["tournament", tournament(t, f)],
    ["photos", photos(t, f)],
    ["slideshow", slideshow(t, f)],
  ];
  const rows: LiveRow[] = [];
  const off: string[] = [];
  for (const [source, v] of verdicts) {
    if (v === null) continue;
    if ("off" in v) off.push(t(v.off, { name: t(`ld.name.${source}`) }));
    else rows.push(v);
  }
  return {
    rows: TONES.flatMap((tone) => rows.filter((r) => r.tone === tone)),
    ok: rows.filter((r) => r.tone === "ok"),
    off,
  };
}
