/**
 * The `top_games` widget (contracts/screen.md, Widgets; docs/design/widgets.md; #917): the games
 * by player-hours over the event's statistics window, from the bot's module read, at most once a
 * minute per event, so a game's move against an hour ago holds at least 60 s. Counts only. The
 * same read brings the bot's statistics reset (`since`), from which the peaks and the graphs count
 * too (`countedSince`), so every statistics box starts from the minute the organiser chose.
 */
import { tenantKey } from "@canccu/kit";
import type { Kv } from "../kv.js";
import { keptChangesAt, keptRead } from "./bot-live.js";
import type { BotGameHours, Sources } from "./sources.js";

export const GAME_HOURS_REREAD_MS = 60_000;
/** Places up in an hour from which a game is "rising" (widgets.md). */
const RISING = 2;

const gameHoursKey = (): string => tenantKey("screen", "gamehours", "read");

/** Whole hours from 10 up, one decimal below, as a row has room for. */
const shown = (hours: number): number =>
  hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10;

/**
 * The view-model: each game's `rank`, `hours`, bar `level` (1–10 against the leader), and against
 * an hour ago its `move` (`up`, `down`, `flat`; with `moved` places) or its `tag` `new`; `rising`
 * for two places up or more. `others`: the hours never named. Null while nothing was played.
 */
export function topGamesView(answer: BotGameHours): Record<string, unknown> | null {
  const others = shown(answer.others_hours);
  if (answer.games.length === 0 && others === 0) return null;
  const leader = answer.games[0]?.player_hours ?? 0;
  const games = answer.games.map((g, i) => {
    const rank = i + 1;
    const level = leader > 0 ? Math.max(1, Math.round((10 * g.player_hours) / leader)) : 1;
    const row = { game_id: g.game_id, name: g.name, rank, hours: shown(g.player_hours), level };
    if (g.previous_rank === null) return { ...row, tag: "new" };
    const moved = g.previous_rank - rank;
    if (moved === 0) return { ...row, move: "flat" };
    const move = moved > 0 ? { move: "up", moved } : { move: "down", moved: -moved };
    return { ...row, ...move, ...(moved >= RISING ? { tag: "rising" } : {}) };
  });
  return { window_hours: answer.window_hours, games, ...(others > 0 ? { others: { hours: others } } : {}) }; // prettier-ignore
}

/**
 * The bot's answer at `nowMs`, read in the event's tenant context: again once a minute old, kept
 * for 5 minutes while the bot does not answer. `changesAt`: the next re-read, so a zone that
 * draws the top games is built again then.
 */
export async function readGameHours(
  kv: Kv,
  sources: Sources,
  tenant: string,
  nowMs: number,
): Promise<{ answer: BotGameHours | null; changesAt: number | null }> {
  const { answer, kept } = await keptRead<BotGameHours>(
    kv,
    gameHoursKey(),
    () => sources.botGameHours(tenant),
    (k) => nowMs - k.read_at >= GAME_HOURS_REREAD_MS,
    nowMs,
  );
  return {
    answer,
    changesAt: keptChangesAt(kept, answer !== null, nowMs, GAME_HOURS_REREAD_MS),
  };
}

/** The counts from the bot's statistics reset on (all of them while there is none). */
export function countedSince<T extends { at: number }>(
  counts: readonly T[],
  since: string | null | undefined,
): readonly T[] {
  const from = since == null ? NaN : Date.parse(since);
  return Number.isFinite(from) ? counts.filter((c) => c.at >= from) : counts;
}
