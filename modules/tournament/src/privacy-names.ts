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
 * game now gives that name to someone else. A sheet also matches a screenshot name to the person
 * by their display name (scoring-sheet.ts, `whoIs`), stored nowhere: in each session they signed
 * up to, their sign-up name is theirs unless another sign-up there has it too, or a link or the
 * game gives it to someone else. Read before the delete drops the links, names and sign-ups.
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
  const bySession = new Map<string, Set<string>>();
  // Names a link or the game gives to someone else.
  const linkedElse = new Map<string, Set<string>>();
  const heldElse = new Map<string, Set<string>>();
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
      } else add(linkedElse, r.match_id, name);
  const { rows: signed } = await c.query(
    `SELECT session_id, user_id, name FROM tournament_registrations
     WHERE session_id IN (SELECT session_id FROM tournament_registrations WHERE user_id = $1)`,
    [user],
  );
  const regs = signed as { session_id: string; user_id: string; name: string }[];
  for (const r of regs)
    if (
      r.user_id === user &&
      !regs.some(
        (o) =>
          o.session_id === r.session_id && o.user_id !== user && lower(o.name) === lower(r.name),
      )
    )
      add(bySession, r.session_id, r.name);
  const games = [...byGame.keys(), ...[...bySession.keys()].map((s) => gameOf.get(s) ?? "")];
  const { rows: held } = await c.query(
    `SELECT user_id, game_key, name_key FROM tournament_game_names WHERE user_id = $1 OR game_key = ANY($2::text[])`,
    [user, games],
  );
  // Matched by the key the code wrote (migration 012), never by SQL's lower(), and exactly: a
  // legacy key with capitals (012 kept the name as it stood) is no reader's, so it gives the name
  // to nobody.
  const names = held as { user_id: string; game_key: string; name_key: string }[];
  for (const r of names) if (r.user_id === user) add(byGame, r.game_key, r.name_key);
  for (const r of names)
    if (r.user_id !== user) {
      byGame.get(r.game_key)?.delete(r.name_key);
      heldElse.set(r.game_key, (heldElse.get(r.game_key) ?? new Set<string>()).add(r.name_key));
    }
  const shown = (match: string, session: string, game: string) =>
    [...(bySession.get(session) ?? [])].filter(
      (n) => !linkedElse.get(match)?.has(n) && !heldElse.get(game)?.has(n),
    );
  return {
    of: (match, session) => {
      const game = gameOf.get(session) ?? "";
      return new Set([
        ...(byGame.get(game) ?? []),
        ...(byMatch.get(match) ?? []),
        ...shown(match, session, game),
      ]);
    },
    all: new Set(
      [...byGame.values(), ...byMatch.values(), ...bySession.values()].flatMap((s) => [...s]),
    ),
  };
}

/**
 * The person's placeholders: their own id (`removed_<n>`: a locked sign-up's user id, a walk-in's
 * sheet key `p:removed_<n>`) and what each in-game name of theirs becomes ("Removed player <n>").
 * The numbers are the event's next ones (migration 013), one per name and one at least, so no two
 * removed people, and no two names of one person, ever share a placeholder or merge a sheet's rows
 * (a map by key), and a name becomes the same in every read, sheet and kept answer. `answered`
 * are the names only a kept answer may still tie to them (the answers walker's).
 */
export interface Removed {
  id: string;
  /** What a name of theirs (any case) becomes. */
  nameOf(name: string): string;
}

export async function placeholdersOf(
  c: SqlClient,
  names: GameNames,
  answered: ReadonlySet<string> = new Set(),
): Promise<Removed> {
  const own = [...new Set([...names.all, ...answered])].sort();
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
