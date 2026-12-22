/**
 * The in-game names the privacy delete (privacy.ts) takes out (contracts/README.md, Privacy): every
 * name that stands for the person, the ones they had before the game's current one included, in
 * the score screens' reads, the sheets' rows keyed by a name (`s:<name>`) and saved answers.
 */
import type { SqlClient } from "@lanstage/kit";
import type { AppDeps } from "./http.js";
import { gameKeyOf } from "./scoring.js";
import { displayNameOwner, matchPeople } from "./scoring-sheet.js";
import type { Person, RunView, SessionRow } from "./types.js";
import { runMatches } from "./views.js";

export const REMOVED = "Removed player";
export const lower = (s: string) => s.trim().toLowerCase();

/** The person's names (lower case) a match's data may show, by its match and session id. */
export interface GameNames {
  of(match: string, session: string): Set<string>;
  /** Every name of theirs in any game. */
  all: Set<string>;
}

type SessionNames = Pick<SessionRow, "id" | "game_id" | "game_name" | "settings"> & {
  run: RunView | null;
};

/**
 * `tournament_game_names` keeps one name per person and game, the last linked. A sheet's link ties
 * an earlier one to them: in its own match for sure, and in the rest of its game too unless the
 * game now gives that name to someone else. A sheet also matches a screenshot name to the person
 * by their display name, stored nowhere: in each match, by the sheet's own rule
 * (scoring-sheet.ts, `displayNameOwner`), it is theirs when no one else of the match's people has
 * it, unless a link or the game gives it to someone else (#1444). The match's people are its
 * entrants in the newer of the run `fresh` and the stored one, and the walk-ins its published
 * sheet scored; a walk-in the sheet only saw in matches' live roster is unknown here, so the name
 * goes in that match all the same. Read before the delete drops the links, names and sign-ups and
 * rewrites the runs.
 */
export async function gameNamesOf(
  c: SqlClient,
  user: string,
  fresh: ReadonlyMap<string, RunView> = new Map(),
): Promise<GameNames> {
  const { rows } = await c.query(
    `SELECT id, game_id, game_name, settings, run FROM tournament_sessions`,
    [],
  );
  const sessions = rows as SessionNames[];
  const gameOf = new Map(sessions.map((s) => [s.id, gameKeyOf(s)]));
  const byMatch = new Map<string, Set<string>>();
  const byGame = new Map<string, Set<string>>();
  const shownIn = new Map<string, Set<string>>();
  const sessionOf = new Map<string, string>();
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
  const { rows: published } = await c.query(
    `SELECT match_id, published->'rows' AS rows FROM tournament_sheets
     WHERE jsonb_typeof(published->'rows') = 'array'`,
    [],
  );
  const walkIns = new Map(
    (published as { match_id: string; rows: { key: string; person: Person | null }[] }[]).map(
      (r) => [
        r.match_id,
        r.rows.flatMap((x) => (x.key.startsWith("p:") && x.person !== null ? [x.person] : [])),
      ],
    ),
  );
  for (const s of sessions) {
    // Read before the transaction, the fresh run may be older than one a run event stored while
    // the delete waited for its lock: the newer revision counts, as in derive.ts and sessions.ts.
    const f = fresh.get(s.id);
    const run = f !== undefined && (s.run === null || f.revision >= s.run.revision) ? f : s.run;
    if (run === null) continue;
    for (const [match, m] of runMatches(s, run)) {
      const people = matchPeople(m.sides, run.entrants, walkIns.get(match) ?? []);
      for (const p of people)
        if (p.user_id === user && displayNameOwner(p.name, people) === user) {
          add(shownIn, match, p.name);
          sessionOf.set(match, s.id);
        }
    }
  }
  const games = [...byGame.keys(), ...[...sessionOf.values()].map((s) => gameOf.get(s) ?? "")];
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
  const shown = (match: string, game: string) =>
    [...(shownIn.get(match) ?? [])].filter(
      (n) => !linkedElse.get(match)?.has(n) && !heldElse.get(game)?.has(n),
    );
  return {
    of: (match, session) => {
      const game = gameOf.get(session) ?? "";
      return new Set([
        ...(byGame.get(game) ?? []),
        ...(byMatch.get(match) ?? []),
        ...shown(match, game),
      ]);
    },
    all: new Set(
      [...byGame.values(), ...byMatch.values(), ...shownIn.values()].flatMap((s) => [...s]),
    ),
  };
}

/**
 * The runs of the sessions whose reads or sheets the delete walks, as matches has them now: the
 * sheet ties a display name by the live run (scoring.ts, `freshRun`), and the stored one may not
 * have a match's sides yet (#1471). Read before the delete's transaction, so a slow link holds no
 * lock; a run matches does not answer for is left out, and the stored one counts.
 */
export async function freshRuns(deps: AppDeps, tenant: string): Promise<Map<string, RunView>> {
  const sessions = await deps.db.tenant(async (c) => {
    const { rows } = await c.query(
      `SELECT s.id, s.run_id FROM tournament_sessions s WHERE s.run IS NOT NULL
         AND (EXISTS (SELECT 1 FROM tournament_screens r WHERE r.session_id = s.id AND r.read IS NOT NULL)
           OR EXISTS (SELECT 1 FROM tournament_sheets h WHERE h.session_id = s.id))`,
      [],
    );
    return rows as { id: string; run_id: string }[];
  });
  const runs = await Promise.all(
    sessions.map((s) => deps.matches.run(tenant, s.run_id).catch(() => null)),
  );
  return new Map(
    sessions.flatMap((s, i) => {
      const run = runs[i];
      return run === null || run === undefined ? [] : [[s.id, run] as const];
    }),
  );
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
