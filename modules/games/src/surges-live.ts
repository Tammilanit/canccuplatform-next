/**
 * The surges on now, as the screens draw the hot game (contracts/games.md, For the screens; #1265):
 * each with its game, the players of the newest counted minute, the rise's ground and the last 30
 * counted minutes. Counts only, as the surge events; read from the minutes the rule keeps.
 */
import type { SqlClient } from "@lanstage/kit";
import { gameView } from "./model.js";
import type { Game } from "./model.js";
import { entry } from "./store.js";
import { RISE_WINDOW_MS } from "./surge-rule.js";

/** The screens' bars span this much: "players · last 30 min" (frame r6-01). */
export const BARS_WINDOW_MS = 30 * 60_000;

export interface LiveSurge {
  game: Game;
  started_at: string;
  players: number;
  /** The fewest players of the counted minutes in the 10 minutes before the start, the latest such. */
  from: { players: number; at: string } | null;
  minutes: { at: string; players: number }[];
}

interface MinuteRow {
  counted_at: Date;
  counts: Record<string, number>;
}

/** The rise's ground: as the rule rose from it (surge-rule.ts), the minute nearest the start. */
function groundOf(rows: MinuteRow[], gameId: string, startedAt: number): LiveSurge["from"] {
  let low: LiveSurge["from"] = null;
  for (const r of rows) {
    const at = r.counted_at.getTime();
    if (at < startedAt - RISE_WINDOW_MS || at >= startedAt) continue;
    const players = r.counts[gameId] ?? 0;
    if (low === null || players <= low.players) low = { players, at: r.counted_at.toISOString() };
  }
  return low;
}

export async function liveSurges(c: SqlClient): Promise<LiveSurge[]> {
  const { rows: on } = await c.query(
    `SELECT game_id, started_at FROM games_surges WHERE ended_at IS NULL ORDER BY started_at DESC, game_id`, // prettier-ignore
  );
  if (on.length === 0) return [];
  const { rows: newest } = await c.query(`SELECT max(counted_at) AS at FROM games_minutes`);
  const last = (newest[0] as { at: Date | null } | undefined)?.at?.getTime() ?? Date.now();
  const starts = on.map((r) => (r.started_at as Date).getTime());
  const from = Math.min(last - BARS_WINDOW_MS, ...starts.map((s) => s - RISE_WINDOW_MS));
  const { rows } = await c.query(
    `SELECT counted_at, counts FROM games_minutes WHERE counted_at >= $1 ORDER BY counted_at`,
    [new Date(from)],
  );
  const minutes = rows as unknown as MinuteRow[];
  const out: LiveSurge[] = [];
  for (const r of on) {
    const id = r.game_id as string;
    const e = await entry(c, id);
    // An ignored or merged game is in no box (#1262): its surge stays out until it ends.
    if (e === null || e.status !== "active") continue;
    const startedAt = (r.started_at as Date).getTime();
    const recent = minutes.filter((m) => m.counted_at.getTime() > last - BARS_WINDOW_MS);
    out.push({
      game: gameView(e),
      started_at: new Date(startedAt).toISOString(),
      players: minutes.at(-1)?.counts[id] ?? 0,
      from: groundOf(minutes, id, startedAt),
      minutes: recent.map((m) => ({ at: m.counted_at.toISOString(), players: m.counts[id] ?? 0 })),
    });
  }
  return out;
}
