/**
 * The hot game (contracts/screen.md, Widgets, `hot_game`; #1265, frames r6-01 and r6-02): the
 * newest surge the games module has on, never two, with its art from the art order, the players
 * and their rise, the bars of the last 30 minutes, the "Follow it" QR to the game's hub page and
 * how long it holds the region (the event's `hot_game_seconds`). Also each Playing now game's large
 * picture from the catalogue. Pure: the reads are games-read.ts's.
 */

import { drainView } from "./arc.js";
import { words } from "./words.js";
import type { Say } from "./words.js";

/** A picture of the art order with its own size (contracts/games.md, Art). */
export interface Picture {
  url: string;
  width: number;
  height: number;
}

/** A game as the games module answers it, the fields Screen reads. */
export interface GameRead {
  id: string;
  name: string;
  status: string;
  cover_url: string | null;
  art?: { icon: Picture | null; cover: Picture | null };
}

/** A surge on now (contracts/games.md, For the screens). */
export interface LiveSurge {
  game: GameRead;
  started_at: string;
  players: number;
  from: { players: number; at: string } | null;
  minutes: { at: string; players: number }[];
}

export interface Bar {
  players: number;
  /** The bar's height out of 10 against the highest; at least 1 for a counted player. */
  level: number;
  /** A bar of the surge: warm (gold) where the others are the theme's. */
  hot: boolean;
}

const MIN = 60_000;
/** "players · last 30 min" (r6-01): ten bars of three minutes each. */
const BARS = 10;
const STEP_MS = 3 * MIN;

/**
 * The bars, ending at the newest counted minute: each its highest count. A bar is the surge's when
 * all its minutes are from the start on; the newest always is, as the game surges now.
 */
export function barsOf(minutes: readonly LiveSurge["minutes"][number][], sinceMs: number): Bar[] {
  const times = minutes.map((m) => Date.parse(m.at)).filter(Number.isFinite);
  if (times.length === 0) return Array.from({ length: BARS }, () => ({ players: 0, level: 0, hot: false })); // prettier-ignore
  const last = Math.max(...times);
  const highs = Array.from({ length: BARS }, () => 0);
  for (const m of minutes) {
    const back = Math.floor((last - Date.parse(m.at)) / STEP_MS);
    const i = BARS - 1 - back;
    if (i >= 0 && i < BARS) highs[i] = Math.max(highs[i] ?? 0, m.players);
  }
  const top = Math.max(1, ...highs);
  return highs.map((players, i) => {
    const first = last - (BARS - 1 - i) * STEP_MS - (STEP_MS - MIN);
    const level = players === 0 ? 0 : Math.max(1, Math.round((players * 10) / top));
    return { players, level, hot: i === BARS - 1 || first >= sinceMs };
  });
}

/** The art order's pictures as the cards draw them, each with its own width (L3). */
export function artOf(g: GameRead): Record<string, unknown> {
  const cover = g.art?.cover ?? null;
  const icon = g.art?.icon ?? null;
  return {
    cover_url: cover?.url ?? g.cover_url,
    ...(cover === null ? {} : { cover_width: cover.width }),
    ...(icon === null ? {} : { icon_url: icon.url, icon_width: icon.width }),
  };
}

export interface HotOptions {
  /** `https://<primary hostname>`, or the request's own origin in IP mode. */
  origin: string;
  /** The event's `hot_game_seconds`, in ms: how long a new surge holds its region. */
  holdMs: number;
  /** A time in the event's zone, "22:31". */
  time: (iso: string) => string | null;
  /** The QR's image of a URL (widgets.ts, qrImage). */
  qr: (url: string) => string;
  /** Screen's clock: the hold's bar drains only while the hold lasts. */
  nowMs: number;
  /** The event's words; absent: English. */
  say?: Say;
}

/** The surge a screen draws: the newest, never two (contracts/screen.md, `hot_game`). */
export const hotOf = (surges: readonly LiveSurge[]): LiveSurge | undefined =>
  [...surges].sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))[0];

/** How many players the surge rose by since its count before the start; 0 without one. */
const riseOf = (s: LiveSurge): number => (s.from === null ? 0 : s.players - s.from.players);

/** The `hot_game` view-model's fields, or null with no surge on. */
export function hotGameFields(
  surges: readonly LiveSurge[],
  o: HotOptions,
): Record<string, unknown> | null {
  const s = hotOf(surges);
  if (s === undefined) return null;
  const since = Date.parse(s.started_at);
  const by = riseOf(s);
  const url = `${o.origin}/games/${encodeURIComponent(s.game.id)}`;
  return {
    game: { id: s.game.id, name: s.game.name, ...artOf(s.game) },
    players: s.players,
    since: s.started_at,
    rise: s.from === null ? null : { from: s.from.players, ...(by > 0 ? { by } : {}), at: s.from.at, at_text: o.time(s.from.at) }, // prettier-ignore
    bars: barsOf(s.minutes, since),
    follow: { url, label: (o.say ?? words())("hot.follow"), image_url: o.qr(url) },
    hold_until: new Date(since + o.holdMs).toISOString(),
    // The hold's bar (r6-01), as the big moments' (arc.ts): full at the start, empty at its end.
    drain: o.nowMs < since + o.holdMs ? drainView({ from: since, until: since + o.holdMs }, "hold") : null, // prettier-ignore
  };
}

/**
 * Playing now with the catalogue (#1265): each game's large picture and its width, where it has
 * one, for the player's choice of art; the hot game marked, with the hero's rise beside its count
 * (r6-01's "9 ▲6"); an ignored or merged game left out (the bot's read already leaves ignored ones
 * out, #1262). Null once nothing is left to draw.
 */
export function playingWithGames(
  view: Record<string, unknown> | null,
  games: ReadonlyMap<string, GameRead>,
  hot: LiveSurge | undefined,
): Record<string, unknown> | null {
  if (view === null || !Array.isArray(view.games)) return view;
  const by = hot === undefined ? 0 : riseOf(hot);
  const mark = { hot: true, ...(by > 0 ? { rise_by: by } : {}) };
  const rows = (view.games as Record<string, unknown>[]).flatMap((row) => {
    const g = typeof row.game_id === "string" ? games.get(row.game_id) : undefined;
    if (g !== undefined && g.status !== "active") return [];
    const { cover_url, cover_width } = g === undefined ? {} : artOf(g);
    const cover = typeof cover_url === "string" ? { cover_url, ...(cover_width === undefined ? {} : { cover_width }) } : {}; // prettier-ignore
    return [
      { ...row, ...cover, ...(hot !== undefined && row.game_id === hot.game.id ? mark : {}) },
    ];
  });
  if (rows.length === 0 && view.others === undefined) return null;
  return { ...view, games: rows };
}

/**
 * The hot game's players by name (`hot_game`, `names`): its Playing now row's, where it has them.
 * None where the zone switched names off, as for Playing now (contracts/screen.md, Names on a
 * screen).
 */
export function namesOf(
  hot: Record<string, unknown>,
  playing: Record<string, unknown> | null | undefined,
): { names?: unknown[] } {
  if (!Array.isArray(playing?.games)) return {};
  const id = (hot.game as { id: string }).id;
  const row = (playing.games as Record<string, unknown>[]).find((g) => g.game_id === id);
  return Array.isArray(row?.names) ? { names: row.names } : {};
}
