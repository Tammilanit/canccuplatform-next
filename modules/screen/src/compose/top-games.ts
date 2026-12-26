/**
 * The `top_games` widget (contracts/screen.md, Widgets; docs/design/widgets.md; #917): the games
 * by player-hours over the event's statistics window, from the bot's module read, at most once a
 * minute per event; a game's move counts since its last place (the bot's `previous_rank`, #1108).
 * Counts only. The same read brings the bot's statistics reset (`since`) and its oldest kept
 * count (`counts_from`), from which the peaks and the graphs count too (`countsFromMs`), so every
 * statistics box starts from the minute the organiser chose and holds no count the bot no longer
 * has.
 */
import { tenantKey } from "@lanstage/kit";
import type { Kv } from "../kv.js";
import { artOf } from "./hot-game.js";
import type { GameRead } from "./hot-game.js";
import { keptChangesAt, keptRead } from "./kept-read.js";
import { placeMove } from "./list-move.js";
import type { BotGameHours, Sources } from "./sources.js";
import { words } from "./words.js";

export const GAME_HOURS_REREAD_MS = 60_000;
/** Places up from which a game is "rising" (widgets.md). */
const RISING = 2;

const gameHoursKey = (): string => tenantKey("screen", "gamehours", "read");
/**
 * The reset outlives the 5 minutes an answer is drawn, or a bot silent for longer would let a
 * trial's counts back on the screens. A day: the screens keep no count longer (stats.ts), so
 * past it nothing heard before the last answer is left to leave out.
 */
const countsStartKey = (): string => tenantKey("screen", "gamehours", "start");
const START_KEEP_MS = 24 * 3600_000;

/**
 * What of the bot's answer says from when the statistics count, and when it was heard
 * (`heard_at`): a bot that keeps no count yet has none from before then.
 */
type CountsStart = Pick<BotGameHours, "since" | "counts_from"> & { heard_at?: number };

/** Whole hours from 10 up, one decimal below, as a row has room for. */
const shown = (hours: number): number =>
  hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10;

/**
 * The view-model: each game's `rank`, `hours`, bar `level` (1–10 against the leader), and since
 * its last place its `move` (`up`, `down`, `flat`; with `moved` places) or its `tag` `new`;
 * `rising` for two places up or more. `others`: the hours never named. Null while nothing was played.
 */
export function topGamesView(answer: BotGameHours): Record<string, unknown> | null {
  const others = shown(answer.others_hours);
  if (answer.games.length === 0 && others === 0) return null;
  const leader = answer.games[0]?.player_hours ?? 0;
  const games = answer.games.map((g, i) => {
    const rank = i + 1;
    const level = leader > 0 ? Math.max(1, Math.round((10 * g.player_hours) / leader)) : 1;
    const row = {
      game_id: g.game_id,
      name: g.name,
      rank,
      hours: shown(g.player_hours),
      level,
      // Hours × players (#987): the most at once beside the hours; absent from an older bot.
      ...(g.peak_players === undefined ? {} : { peak_players: g.peak_players, peak_text: words()("top_games.peak", { n: g.peak_players }) }), // prettier-ignore
    };
    const move = placeMove(rank, g.previous_rank ?? undefined);
    const rising = "moved" in move && move.move === "up" && (move.moved ?? 0) >= RISING;
    return { ...row, ...move, ...(rising ? { tag: "rising" } : {}) };
  });
  return { window_hours: answer.window_hours, games, ...(others > 0 ? { others: { hours: others } } : {}) }; // prettier-ignore
}

/**
 * The leader's catalogue cover (L8 A, #1496), keyed on its `game_id`, which the card's ground
 * shows (stage.ts, Card backgrounds). A leader Discord detected (no `game_id`) or one the
 * catalogue has no cover for keeps none, and the player draws its generated art.
 */
export function withLeaderCover(
  view: Record<string, unknown> | null,
  entries: ReadonlyMap<string, GameRead> | null,
): Record<string, unknown> | null {
  const games = view?.games;
  if (view === null || !Array.isArray(games) || games.length === 0) return view;
  const [leader, ...rest] = games as Record<string, unknown>[];
  const id = leader?.game_id;
  const entry = typeof id === "string" ? entries?.get(id) : undefined;
  if (leader === undefined || entry === undefined) return view;
  const { cover_url, cover_width } = artOf(entry);
  if (typeof cover_url !== "string") return view;
  const width = typeof cover_width === "number" ? { cover_width } : {};
  return { ...view, games: [{ ...leader, cover_url, ...width }, ...rest] };
}

/**
 * The hours played over the event's statistics window (#1496, Q4): every game's player-hours and
 * the others', whole hours. The bot gives no 24-hour total, so Today in numbers says "this event".
 */
export function hoursPlayedOf(
  answer: BotGameHours,
): { hours: number; window_hours: number } | null {
  const total = answer.games.reduce((sum, g) => sum + g.player_hours, answer.others_hours);
  const hours = Math.round(total);
  return hours > 0 ? { hours, window_hours: answer.window_hours } : null;
}

/**
 * The bot's answer at `nowMs`, read in the event's tenant context: again once a minute old, kept
 * for 5 minutes while the bot does not answer. `changesAt`: the next re-read, so a zone that
 * draws the top games is built again then. `fromMs`: from when the statistics count
 * (countsFromMs), from the last answer heard even once it is no longer drawn (#960). `keepMs`:
 * how long the last answer is drawn while the bot does not answer (kept-read.ts, fresh.ts).
 */
export async function readGameHours(
  kv: Kv,
  sources: Sources,
  tenant: string,
  nowMs: number,
  keepMs?: number,
): Promise<{ answer: BotGameHours | null; changesAt: number | null; fromMs: number }> {
  const { answer, fresh, kept, retryAt } = await keptRead<BotGameHours>(
    kv,
    gameHoursKey(),
    // An answer over the default window is no answer (#990): its counts may hold a trial the
    // organiser reset away, so the last good one is kept, and its reset, as while the bot is down.
    async () => {
      const answer = await sources.botGameHours(tenant);
      return answer?.window_defaulted === true ? null : answer;
    },
    (k) => nowMs - k.read_at >= GAME_HOURS_REREAD_MS,
    nowMs,
    keepMs,
  );
  const changesAt = keptChangesAt(kept, answer !== null, nowMs, GAME_HOURS_REREAD_MS, retryAt, keepMs); // prettier-ignore
  if (answer !== null) {
    // An older bot's absent `counts_from` stays absent: null says it keeps no count at all.
    // A kept answer is never a defaulted one, so it says its reset.
    const { since = null, counts_from } = answer;
    const heard_at = kept?.answered_at ?? nowMs;
    const start: CountsStart = counts_from === undefined ? { since } : { since, counts_from, heard_at }; // prettier-ignore
    if (fresh) await kv.set(countsStartKey(), JSON.stringify(start), START_KEEP_MS);
    return { answer, changesAt, fromMs: countsFromMs(start) };
  }
  const raw = await kv.get(countsStartKey());
  return { answer, changesAt, fromMs: countsFromMs(raw === null ? null : (JSON.parse(raw) as CountsStart)) }; // prettier-ignore
}

/**
 * From when the statistics count: the bot's reset, or the oldest count the bot keeps when that is
 * later, so counts the bot no longer holds (the event's deleted by hand) leave the screens too
 * (#918). Every count while the bot does not answer or says neither. While it keeps no count, none
 * from before the answer was heard: what Screen hears after it is the bot's new rows (#1328).
 */
export function countsFromMs(answer: CountsStart | null): number {
  const parsed = (iso: string | null | undefined) => {
    const ms = iso == null ? NaN : Date.parse(iso);
    return Number.isFinite(ms) ? ms : -Infinity;
  };
  if (answer === null) return -Infinity;
  const first =
    answer.counts_from === null ? (answer.heard_at ?? Infinity) : parsed(answer.counts_from);
  return Math.max(parsed(answer.since), first);
}

/** The counts from `fromMs` on (countsFromMs). */
export function countedSince<T extends { at: number }>(
  counts: readonly T[],
  fromMs: number,
): readonly T[] {
  return fromMs === -Infinity ? counts : counts.filter((c) => c.at >= fromMs);
}
