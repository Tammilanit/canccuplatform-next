/**
 * The milestone card's read (contracts/screen.md, Milestones; #919, #1497): the counts each kind
 * of milestone the event left on reads, the marks they reach kept and the card at `nowMs`.
 */
import type { Db } from "../db.js";
import type { Kv } from "../kv.js";
import { milestoneView, recordMilestones } from "./milestones.js";
import type { MilestoneCounts, MilestoneKind } from "./milestones.js";
import { readCounts, statsView } from "./stats.js";
import { countsFromMs } from "./top-games.js";
import type { BotGameHours } from "./sources.js";

const HOUR_MS = 3600_000;

/**
 * What "since the doors" counts (#1242): every count from the bot's statistics reset on, whatever
 * its window, for the `hours` milestone, its full screen's line and tiles and its box. `played`:
 * the bot's `total_hours` (#960). The top game's hours only while the window reaches back to the
 * doors, so its sum is theirs; else its name alone, as the bot keeps no game's hours since them.
 */
export function sinceTheDoors(answer: BotGameHours | null, nowMs: number) {
  const game = answer?.games[0];
  // Screen's clock is at or past the read's, so this window starts no earlier than the bot's.
  const whole = answer != null && nowMs - answer.window_hours * HOUR_MS <= countsFromMs(answer);
  return {
    since: answer?.since ?? null,
    played: answer?.total_hours ?? null,
    top_game: game === undefined ? null : { name: game.name, hours: whole ? Math.round(game.player_hours) : null }, // prettier-ignore
  };
}

/** The game Playing now lists first, with the most players, by its name; null for none. */
function topGameOf(
  playing: Record<string, unknown> | null | undefined,
): { name: string; players: number } | null {
  // prettier-ignore
  const games = Array.isArray(playing?.games) ? (playing.games as Record<string, unknown>[]) : [];
  const top = games[0];
  return typeof top?.name === "string" && typeof top.players === "number"
    ? { name: top.name, players: top.players }
    : null;
}

export interface MilestoneInput {
  db: Db;
  kv: Kv;
  timeZone: string;
  nowMs: number;
  /** False for a preview, which keeps no mark (#960). */
  writes: boolean;
  holdMs: number;
  /** The bot's top games read, for the hours and the doors. */
  hours: BotGameHours | null;
  /** Whether the bot's presence counts are late (#1493): then no count reaches a mark. */
  late: boolean;
  /** Playing now's view, the catalogue's games only (hot-game.ts, playingWithGames). */
  playing: Record<string, unknown> | null | undefined;
  kinds: ReadonlySet<MilestoneKind>;
}

/** The card's view at `nowMs` (null: none) and when it ends. */
export async function readMilestone(
  i: MilestoneInput,
): Promise<{ view: Record<string, unknown> | null; changesAt: number | null }> {
  // From the reset on, not the window's sum: a window shorter than the event would miss marks.
  const { played, ...doors } = sinceTheDoors(i.hours, i.nowMs);
  // The live `online` and `in_voice`, as the Right now box draws them; none once the bot's counts
  // are late (#1493): a mark is reached by a count that is news.
  const counted = i.late ? [] : await readCounts(i.kv, i.nowMs);
  const live = statsView(counted, null, i.timeZone, i.nowMs);
  const count = (v: unknown) => (typeof v === "number" ? v : null);
  const on = <T>(kind: MilestoneKind, v: T): T | null => (i.kinds.has(kind) ? v : null);
  const counts: MilestoneCounts = {
    online: on("online", count(live?.online)),
    hours: on("hours", played),
    in_voice: on("in_voice", count(live?.in_voice)),
    game: on("game", i.late ? null : topGameOf(i.playing)),
  };
  const reached = await i.db.tenant((c) => recordMilestones(c, counts, i.nowMs, i.writes, i.holdMs)); // prettier-ignore
  // A kind switched off while its card holds leaves the screens at once.
  const card = milestoneView(
    reached.filter((r) => i.kinds.has(r.kind)),
    i.nowMs,
    i.holdMs,
  );
  // The doors and the top game, for the full screen's line and facts (#1184, r5-03).
  return {
    view: card.view === null ? null : { ...card.view, ...doors },
    changesAt: card.changesAt,
  };
}
