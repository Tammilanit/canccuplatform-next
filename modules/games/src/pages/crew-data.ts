/**
 * What the Games page reads (#1266): the catalogue as the hub reads it, each game's player-time
 * from the bot (the order's own read) and its players this minute from the kept minute counts,
 * and the ignore list with who ignored each game and when.
 */
import { catalogue, oneGame, search } from "../catalogue.js";
import type { AppDeps } from "../http.js";
import { html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { Game } from "../model.js";

export interface Row {
  game: Game;
  /** Player-minutes since the statistics' reset; 0 when the bot's read did not answer. */
  minutes: number;
  /** Players in the last counted minute. */
  now: number;
  featured: boolean;
}

export interface Played {
  /** Main games, in their order. */
  featured: Row[];
  /** Every active game, most player-time first, then in the catalogue's order. */
  ranked: Row[];
  /** False while the bot's player-time does not answer (E2): the list keeps the catalogue's order. */
  playedOk: boolean;
}

/** A minute counted longer ago than this is not "now": the bot or Discord went quiet. */
const NOW_MS = 3 * 60_000;

async function playingNow(deps: AppDeps): Promise<Map<string, number>> {
  const since = new Date(deps.now().getTime() - NOW_MS);
  const { rows } = await deps.db.tenant((c) =>
    c.query(
      `SELECT counts FROM games_minutes WHERE counted_at >= $1 ORDER BY counted_at DESC LIMIT 1`,
      [since],
    ),
  );
  const counts = (rows[0] as { counts: Record<string, number> } | undefined)?.counts ?? {};
  return new Map(Object.entries(counts));
}

export async function played(deps: AppDeps, tenant: string): Promise<Played> {
  const [cat, minutes, now] = await Promise.all([
    catalogue(deps, tenant, false),
    deps.reads.played(tenant),
    playingNow(deps),
  ]);
  const main = new Set(cat.featured);
  const rows = cat.games.map((game) => ({
    game,
    minutes: minutes?.get(game.id) ?? 0,
    now: now.get(game.id) ?? 0,
    featured: main.has(game.id),
  }));
  const byId = new Map(rows.map((r) => [r.game.id, r]));
  return {
    featured: cat.featured.flatMap((id) => byId.get(id) ?? []),
    // A stable sort: equal player-time keeps the catalogue's order.
    ranked: [...rows].sort((a, b) => b.minutes - a.minutes),
    playedOk: minutes !== null,
  };
}

/** Discord's list searched for the Add and Ignore fields; each found game with its row. */
export async function found(
  deps: AppDeps,
  q: string,
  p: Played,
): Promise<{ game: Game; row: Row | undefined }[]> {
  if (q.trim() === "") return [];
  const page = await search(deps, q.trim().slice(0, 60), {
    limit: 8,
    offset: 0,
    includeHidden: false,
  });
  const byId = new Map(p.ranked.map((r) => [r.game.id, r]));
  return page.games.map((game) => ({ game, row: byId.get(game.id) }));
}

export interface IgnoredRow {
  id: string;
  name: string;
  /** The game with its art; null only for an entry gone meanwhile. */
  game: Game | null;
  at: Date | null;
  /** Who ignored it; null once that person was deleted or the event's retention passed. */
  by: string | null;
}

export async function ignored(deps: AppDeps): Promise<IgnoredRow[]> {
  return deps.db.tenant(async (c) => {
    const { rows } = await c.query(
      `SELECT id, coalesce(own_name, name) AS name, ignored_at AS at, ignored_by_name AS by
       FROM games_entries WHERE status = 'hidden'
       ORDER BY ignored_at DESC NULLS LAST, lower(coalesce(own_name, name))`,
      [],
    );
    const out: IgnoredRow[] = [];
    // The ignore list is short (what is not a game here), so one read per row for its art.
    for (const r of rows as unknown as Omit<IgnoredRow, "game">[])
      out.push({ ...r, game: await oneGame(c, r.id) });
    return out;
  });
}

/** "41 h here": whole hours, and under one hour said so. */
export function hoursHere(minutes: number): string {
  if (minutes <= 0) return "";
  return minutes < 60 ? "under 1 h here" : `${Math.round(minutes / 60)} h here`;
}

/** Short, so every row's line stays on one line at 390 px (the plan's rows are even). */
export const NOT_PLAYED = "Not played here yet";

/**
 * Main games' line: "9 playing now · 41 h here"; a phone's row, beside Move up and Move down,
 * drops "playing" (`static/games-crew.css`, `.gms-wide`) to keep it on one line.
 */
export function mainLine(r: Row): Html {
  const now = r.now > 0 ? html`${r.now}<span class="gms-wide"> playing</span> now` : "";
  const hours = hoursHere(r.minutes);
  if (now === "" && hours === "") return html`${NOT_PLAYED}`;
  return html`${now}${now !== "" && hours !== "" ? " · " : ""}${hours}`;
}

/** Most played here's line: "41 h here · 9 now". */
export function playedLine(r: Row): string {
  const parts = [hoursHere(r.minutes), r.now > 0 ? `${r.now} now` : ""].filter(Boolean);
  return parts.length ? parts.join(" · ") : NOT_PLAYED;
}

/** "Fri 18:42" in the event's zone. */
export function whenLabel(at: Date, timeZone: string): string {
  const f = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).formatToParts(at);
  const part = (t: string) => f.find((p) => p.type === t)?.value ?? "";
  return `${part("weekday")} ${part("hour")}:${part("minute")}`;
}
