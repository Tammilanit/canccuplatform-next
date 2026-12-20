/**
 * The in-game names the privacy delete (privacy.ts) takes out (contracts/README.md, Privacy): every
 * name that stands for the person, the ones they had before the game's current one included, in
 * the score screens' reads, the sheets' rows keyed by a name (`s:<name>`) and saved answers.
 */
import type { SqlClient } from "@lanstage/kit";
import { gameKeyOf } from "./scoring.js";
import type { SessionRow } from "./types.js";

export const REMOVED = "Removed player";
export const lower = (s: string) => s.trim().toLowerCase();

/** The person's names (lower case) a match's data may show, by its match and session id. */
export interface GameNames {
  of(match: string, session: string): Set<string>;
  /** Every name of theirs in any game. */
  all: Set<string>;
}

/**
 * `tournament_game_names` keeps one name per person and game, the last linked. A sheet's link ties
 * an earlier one to them: in its own match for sure, and in the rest of its game too unless the
 * game now gives that name to someone else. Read before the delete drops the links and names.
 */
export async function gameNamesOf(c: SqlClient, user: string): Promise<GameNames> {
  const { rows: sessions } = await c.query(
    `SELECT id, game_id, game_name FROM tournament_sessions`,
    [],
  );
  const gameOf = new Map(
    (sessions as ({ id: string } & Pick<SessionRow, "game_id" | "game_name">)[]).map((s) => [
      s.id,
      gameKeyOf(s),
    ]),
  );
  const byMatch = new Map<string, Set<string>>();
  const byGame = new Map<string, Set<string>>();
  const add = (m: Map<string, Set<string>>, k: string, name: string) =>
    m.set(k, (m.get(k) ?? new Set<string>()).add(lower(name)));
  const { rows: sheets } = await c.query(
    `SELECT match_id, session_id, decisions->'links' AS links FROM tournament_sheets
     WHERE jsonb_typeof(decisions->'links') = 'object'`,
    [],
  );
  for (const r of sheets as { match_id: string; session_id: string; links: object }[])
    for (const [name, to] of Object.entries(r.links))
      if (to === user) {
        add(byMatch, r.match_id, name);
        add(byGame, gameOf.get(r.session_id) ?? "", name);
      }
  const { rows: held } = await c.query(
    `SELECT user_id, game_key, name_key FROM tournament_game_names WHERE user_id = $1 OR game_key = ANY($2::text[])`,
    [user, [...byGame.keys()]],
  );
  // Matched by the key the code wrote (migration 012), never by SQL's lower().
  const names = held as { user_id: string; game_key: string; name_key: string }[];
  for (const r of names) if (r.user_id === user) add(byGame, r.game_key, r.name_key);
  for (const r of names) if (r.user_id !== user) byGame.get(r.game_key)?.delete(lower(r.name_key));
  return {
    of: (match, session) =>
      new Set([...(byGame.get(gameOf.get(session) ?? "") ?? []), ...(byMatch.get(match) ?? [])]),
    all: new Set([...byGame.values(), ...byMatch.values()].flatMap((s) => [...s])),
  };
}

/**
 * The person's placeholders: their own id (`removed_<n>`: a locked sign-up's user id, a walk-in's
 * sheet key `p:removed_<n>`) and what each in-game name of theirs becomes ("Removed player <n>").
 * The numbers are the event's next ones (migration 013), one per name and one at least, so no two
 * removed people, and no two names of one person, ever share a placeholder or merge a sheet's rows
 * (a map by key), and a name becomes the same in every read, sheet and kept answer.
 */
export interface Removed {
  id: string;
  /** What a name of theirs (any case) becomes. */
  nameOf(name: string): string;
}

export async function placeholdersOf(c: SqlClient, names: GameNames): Promise<Removed> {
  const own = [...names.all].sort();
  const count = Math.max(1, own.length);
  const { rows } = await c.query(
    `INSERT INTO tournament_removed (last) VALUES ($1)
     ON CONFLICT (tenant_id) DO UPDATE SET last = tournament_removed.last + EXCLUDED.last RETURNING last`,
    [count],
  );
  const first = (rows[0] as { last: number }).last - count + 1;
  const as = new Map(own.map((n, i) => [n, `${REMOVED} ${first + i}`]));
  return { id: `removed_${first}`, nameOf: (name) => as.get(lower(name)) ?? REMOVED };
}
