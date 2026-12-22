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

/** The catalogue's cover, with its own width where it has one (card_art's L3 own-size rule). */
function coverOf(g: GameRead): { art_url: string; cover_width?: number } | null {
  const large = g.art?.cover ?? null;
  if (large !== null) return { art_url: large.url, ...(typeof large.width === "number" ? { cover_width: large.width } : {}) }; // prettier-ignore
  return g.cover_url === null ? null : { art_url: g.cover_url };
}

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
    const cover = found === undefined ? null : coverOf(found);
    return cover === null ? holder : { ...holder, game: { ...g, ...cover } };
  };
  const phase = feed.phase === null ? null : { ...feed.phase, session: fill(feed.phase.session) };
  return { ...feed, phase, ...(Array.isArray(feed.sessions) ? { sessions: sessions.map(fill) } : {}) }; // prettier-ignore
}
