/**
 * A zone's facts with a chosen set of live pool widgets (#977), shaped as the sources give them,
 * for the pool's compose tests and the player's run over a composed Dashboard.
 */
import type { AgendaItem, ZoneFacts } from "../src/compose/widgets.js";

export const POOL_NOW = new Date("2026-03-14T18:00:00Z");

const item = (id: string, title: string, inMinutes: number, kind = "other"): AgendaItem => ({
  id,
  title,
  kind,
  starts_at: new Date(POOL_NOW.getTime() + inMinutes * 60_000).toISOString(),
  ends_at: new Date(POOL_NOW.getTime() + (inMinutes + 60) * 60_000).toISOString(),
  delay_minutes: 0,
  location: null,
  visibility: "public",
});

const hours = (values: number[]) => values.map((value, i) => ({ time_text: `${i}:00`, value }));

/** The bot's last `n` hours to now (#987): the whole event's and the games' graphs read them. */
export const botHours = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    hour: new Date(POOL_NOW.getTime() - (n - 1 - i) * 3600_000).toISOString(),
    online: 20 + (i % 6),
    in_voice: 4 + (i % 3),
    messages: null,
    player_hours: 3 + (i % 4),
    top_game: GAMES[i % 3] ?? null,
  }));

const GAMES = [
  "Planet Crafter",
  "Counter-Strike 2",
  "Rocket League",
  "Minecraft",
  "Valheim",
  "Factorio",
  "Deep Rock Galactic",
  "Lethal Company",
];

/** "Playing now" with `n` games, its own players each. */
export const playing = (n: number) => ({
  available: true,
  games: GAMES.slice(0, n).map((name, i) => ({
    game_id: `g${String(i)}`,
    name,
    players: 12 - i,
  })),
});

/** The live widget types `liveFacts` can give: the Dashboard's pool. */
export type LiveType =
  | "countdown"
  | "agenda_now"
  | "agenda_timeline"
  | "stats"
  | "activity_graph"
  | "voice_rooms"
  | "now_playing"
  | "top_games";

export const ALL_LIVE: readonly LiveType[] = [
  "countdown",
  "agenda_now",
  "agenda_timeline",
  "stats",
  "activity_graph",
  "voice_rooms",
  "now_playing",
  "top_games",
];

/**
 * Facts in which exactly `live` have something to show. The countdown and Now and next share the
 * agenda's next item, so either brings both; the run of show needs it too.
 */
export function liveFacts(live: readonly LiveType[], games = 6): ZoneFacts {
  const has = (t: LiveType) => live.includes(t);
  const agenda = has("countdown") || has("agenda_now") || has("agenda_timeline");
  const next = [item("a", "Demo Cup", 60, "tournament"), item("b", "Quiz", 150)];
  return {
    now: POOL_NOW,
    timeZone: "UTC",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: agenda ? next : [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    ...(has("agenda_timeline") ? { timeline: next } : {}),
    stats: has("stats") ? { members: 300, online: 120, in_voice: 30 } : null,
    presence: has("activity_graph")
      ? { online: hours([20, 24, 18, 12, 9, 14, 22, 25]), in_voice: hours([4, 6, 5, 3, 2, 4]) }
      : null,
    activity: has("activity_graph") ? { hours: botHours(30), window_hours: 96 } : null,
    voice: has("voice_rooms")
      ? {
          rooms: [
            { name: "Lobby", member_count: 7 },
            { name: "Squad", member_count: 4 },
          ],
        }
      : null,
    playing: has("now_playing") ? playing(games) : null,
    topGames: has("top_games")
      ? {
          window_hours: 24,
          games: GAMES.slice(0, 4).map((name, i) => ({
            game_id: `g${String(i)}`,
            name,
            rank: i + 1,
            hours: 40 - 5 * i,
            level: 10 - 2 * i,
            move: "flat",
          })),
        }
      : null,
  };
}
