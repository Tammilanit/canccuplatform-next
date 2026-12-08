/**
 * The bot's hours as Screen keeps them (contracts/bot.md, For the screens; #987): the last week by
 * the hour, for the activity graphs beyond Screen's own 24 hours of counts. Counts only. An hour
 * that is not well formed is left out, never the answer: the top games beside it stay good.
 */

export interface BotHour {
  /** The hour's start, an instant on UTC's hour. */
  hour: string;
  /** Its highest counts and its chat; null where the bot did not count them. */
  online: number | null;
  in_voice: number | null;
  messages: number | null;
  player_hours: number;
  /** Its most played game, as the top games name it; null while none is named. */
  top_game: string | null;
}

const count = (v: unknown): boolean => typeof v === "number" && Number.isFinite(v) && v >= 0;

export const hoursOf = count;

function wellFormed(entry: unknown): entry is BotHour {
  if (typeof entry !== "object" || entry === null) return false;
  const h = entry as Record<string, unknown>;
  const counted = (v: unknown) => v === null || count(v);
  return (
    typeof h.hour === "string" &&
    Number.isFinite(Date.parse(h.hour)) &&
    counted(h.online) &&
    counted(h.in_voice) &&
    counted(h.messages) &&
    count(h.player_hours) &&
    (h.top_game === null || typeof h.top_game === "string")
  );
}

/** The well-formed hours of the bot's answer; none when it sent no list. */
export const botHoursOf = (raw: unknown): BotHour[] =>
  Array.isArray(raw) ? raw.filter(wellFormed) : [];

/** A top game of the bot's answer, as `top_games` draws it: a bar of NaN is never drawn. */
export function gameHours(entry: unknown): boolean {
  const { game_id, name, player_hours, previous_rank, peak_players } = (entry ?? {}) as Record<string, unknown>; // prettier-ignore
  const rank = previous_rank === null || (typeof previous_rank === "number" && previous_rank >= 1);
  const peak = peak_players === undefined || count(peak_players);
  return (game_id === null || typeof game_id === "string") && typeof name === "string" && count(player_hours) && rank && peak; // prettier-ignore
}
