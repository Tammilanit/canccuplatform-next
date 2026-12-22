/**
 * The game a session's add or change sends. It is resolved before the write's transaction, so
 * its art is read before it too (#1145); a change re-resolves it over the locked row when another
 * save moved the game since.
 */
import { invalid } from "./errors.js";
import { resolveGame } from "./games.js";
import type { GameIn, GameOut } from "./games.js";
import type { AppDeps } from "./http.js";
import type { SessionRow } from "./types.js";
import { nullableStr, str } from "./validate.js";
import type { Body } from "./validate.js";

export function gameOf(b: Body): GameIn {
  const g = b.game;
  if (typeof g !== "object" || g === null || Array.isArray(g))
    throw invalid("game", "must be {id, name}");
  const game = g as Body;
  const id = nullableStr(game, "id", 100) ?? null;
  return {
    id,
    // A catalogue game's name is the catalogue's.
    name: id !== null && game.name === undefined ? "" : (str(game, "name", { max: 100 }) as string),
    art_url: null,
    art_link: nullableStr(game, "art", 500) ?? null,
  };
}

/** The game a change sends, resolved before the write from the session as it then stood. */
export interface SentGame {
  game: GameOut;
  tenant: string;
  /** The session's game the change was resolved over. */
  over: GameOut;
}

const gameIn = (s: SessionRow): GameOut => ({
  id: s.game_id,
  name: s.game_name,
  art_url: s.game_art_url,
});

/** The game a change of `s` sends, resolved before the write; null when it sends no game. */
export async function changedGame(
  deps: AppDeps,
  tenant: string,
  b: Body,
  s: SessionRow,
): Promise<SentGame | null> {
  if (b.game === undefined) return null;
  const over = gameIn(s);
  return { game: await resolveGame(deps, tenant, gameOf(b), over), tenant, over };
}

/**
 * The game the change writes over the locked row `s`. When another save changed the game or its
 * art after the change read it, the game is resolved again over `s`: resolved over the old row,
 * the change would put back a copy that save deleted, and delete its new one. A link resolved
 * only now was not read before the write, so it stays a link until the next save copies it.
 */
export async function gameAtWrite(
  deps: AppDeps,
  sent: SentGame | null,
  b: Body,
  s: SessionRow,
): Promise<GameOut> {
  const now = gameIn(s);
  if (sent === null) return now;
  const { over } = sent;
  if (over.id === now.id && over.name === now.name && over.art_url === now.art_url)
    return sent.game;
  return resolveGame(deps, sent.tenant, gameOf(b), now);
}
