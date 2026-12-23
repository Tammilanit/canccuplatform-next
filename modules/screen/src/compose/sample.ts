/**
 * "Preview with sample data" (#1498, O3; contracts/screen.md, Zones and assignments, Preview):
 * the bot's boxes as a busy evening would fill them, for Studio's zone preview before the bot
 * runs. Each is made by the box's own view function from made-up counts, so a sample is always
 * in the shape the player draws; the box carries `sample: true` and the player marks it "Sample".
 * Only a preview that asks for it sets `ZoneFacts.sample`: a screen's state never does.
 */
import type { BotHour } from "./bot-hours.js";
import { playingView, voiceView } from "./bot-live.js";
import { graphFields } from "./features.js";
import type { MessagesCount } from "./messages.js";
import type { Props } from "./layouts.js";
import { presenceFacts, statsView } from "./stats.js";
import type { PresenceCount } from "./stats.js";
import { topGamesView } from "./top-games.js";
import type { ZoneFacts } from "./facts.js";

const HOUR_MS = 3_600_000;
const COUNT_EVERY_MS = 10 * 60_000;
const GAMES = ["Demo Quest", "Demo Racer", "Demo Arena", "Demo Kart", "Demo Chess"];

/** The evening's curve: quiet in the small hours, busiest now. */
const online = (hoursAgo: number): number => Math.round(60 + 170 * Math.exp(-hoursAgo / 6));

function counts(nowMs: number): PresenceCount[] {
  return Array.from({ length: (24 * HOUR_MS) / COUNT_EVERY_MS }, (_, i) => {
    const at = nowMs - i * COUNT_EVERY_MS;
    const n = online((i * COUNT_EVERY_MS) / HOUR_MS);
    return { at, interval_seconds: 600, members: 400, online: n, in_voice: Math.round(n / 4) };
  });
}

/** Each hour's chat, `at` its start, as the bot counts it. */
function chat(nowMs: number): MessagesCount[] {
  const last = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
  return Array.from({ length: 24 }, (_, i) => ({
    at: last - i * HOUR_MS,
    messages: online(i) * 2,
  }));
}

function botHours(nowMs: number): BotHour[] {
  const last = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
  return Array.from({ length: 24 }, (_, i) => {
    const n = online(23 - i);
    const hour = new Date(last - (23 - i) * HOUR_MS).toISOString();
    return { hour, online: n, in_voice: Math.round(n / 4), messages: n * 2, player_hours: Math.round(n / 3), top_game: GAMES[0] ?? null }; // prettier-ignore
  });
}

type Sample = (facts: ZoneFacts, props: Props, unitsWide: number) => Record<string, unknown> | null; // prettier-ignore

const SAMPLES: Readonly<Record<string, Sample>> = {
  stats: (f) => statsView(counts(f.now.getTime()), 164, f.timeZone, f.now.getTime()),
  now_playing: (f) =>
    playingView(
      GAMES.map((name, i) => ({ game_id: `sample_${String(i)}`, name, player_count: 14 - 3 * i })),
      [],
      f.now.getTime(),
    ),
  voice_rooms: () =>
    voiceView(
      ["Lobby", "Match 3 · Team A", "Match 3 · Team B", "Lobby 2"].map((name, i) => ({ channel_id: `sample_${String(i)}`, name, member_count: [14, 5, 5, 4][i] ?? 1 })), // prettier-ignore
    ),
  top_games: () =>
    topGamesView({
      window_hours: 24,
      games: GAMES.map((name, i) => ({ game_id: `sample_${String(i)}`, name, player_hours: 412 - 80 * i, previous_rank: i + 1 })), // prettier-ignore
      others_hours: 202,
    }),
  activity_graph: (f, props, unitsWide) => {
    const nowMs = f.now.getTime();
    const presence = presenceFacts(counts(nowMs), f.timeZone, nowMs, chat(nowMs));
    // A sample has its hours: it never says "Collecting…", as a preview's own graph would.
    const sample = { ...f, collecting: false, presence, activity: { hours: botHours(nowMs), window_hours: 24 } }; // prettier-ignore
    return graphFields(props, sample, unitsWide);
  },
};

/** The boxes a sample preview fills: the bot's, empty before it runs. */
export const SAMPLE_TYPES: ReadonlySet<string> = new Set(Object.keys(SAMPLES));

/** `type`'s sample fields with `sample: true`, or null for a box that has no sample. */
export function sampleFields(
  type: string,
  props: Props,
  facts: ZoneFacts,
  unitsWide: number,
): Record<string, unknown> | null {
  const found = SAMPLES[type]?.(facts, props, unitsWide) ?? null;
  return found === null ? null : { ...found, sample: true };
}
