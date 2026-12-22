/**
 * A catalogue game's cover on the tournament's screens (#1495, E9): the tournament sends `art_url`
 * only for a game the catalogue lacks (contracts/tournament.md, Game), so Screen takes a catalogue
 * game's large picture from the games module's entries, as it does for Playing now (games-read.ts,
 * kept in Valkey), into the phase's session and the countdowns' sessions. Without the games
 * module, or for a game it does not know, the read stays as sent and the player draws its own art.
 */
import type { Kv } from "../kv.js";
import { readGames } from "./games-read.js";
import type { GamesSource } from "./games-read.js";
import type { GameRead } from "./hot-game.js";
import type { TourneyFeed } from "./tourney.js";

type Data = Record<string, unknown>;

const gameOf = (holder: unknown): Data | null => {
  const g = (holder as Data | null | undefined)?.game;
  return typeof g === "object" && g !== null ? (g as Data) : null;
};

/** A game the catalogue names that came with no art of the tournament's. */
const wants = (g: Data | null): g is Data & { id: string } =>
  g !== null && typeof g.id === "string" && (g.art_url ?? null) === null;

const coverOf = (g: GameRead): string | null => g.art?.cover?.url ?? g.cover_url;

export async function withCatalogueArt(
  feed: TourneyFeed,
  kv: Kv,
  sources: GamesSource,
  tenant: string,
  nowMs: number,
): Promise<TourneyFeed> {
  const sessions = Array.isArray(feed.sessions) ? feed.sessions : [];
  const holders = [feed.phase?.session, ...sessions];
  if (sources.gamesEntries === undefined || !holders.some((h) => wants(gameOf(h)))) return feed;
  const { entries } = await readGames(kv, sources, tenant, nowMs, { entries: true, surges: false });
  if (entries === null) return feed;
  const fill = (holder: Data): Data => {
    const g = gameOf(holder);
    const found = wants(g) ? entries.get(g.id) : undefined;
    const url = found === undefined ? null : coverOf(found);
    return url === null ? holder : { ...holder, game: { ...g, art_url: url } };
  };
  const phase = feed.phase === null ? null : { ...feed.phase, session: fill(feed.phase.session) };
  return { ...feed, phase, ...(Array.isArray(feed.sessions) ? { sessions: sessions.map(fill) } : {}) }; // prettier-ignore
}
