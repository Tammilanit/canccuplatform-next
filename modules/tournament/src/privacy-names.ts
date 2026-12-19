/**
 * The in-game names the privacy delete (privacy.ts) takes out (contracts/README.md, Privacy): every
 * name that stands for the person, the ones they had before the game's current one included, in
 * the score screens' reads, the sheets' rows keyed by a name (`s:<name>`) and saved answers.
 */
import type { SqlClient } from "@lanstage/kit";
import { gameKeyOf } from "./scoring.js";
import type { ScreenRead } from "./scoring-sheet.js";
import type { SessionRow } from "./types.js";

export const REMOVED = "Removed player";
export const lower = (s: string) => s.trim().toLowerCase();
const isMap = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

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

/** The name the person's in-game names become, by match id (`removedNamesOf`). */
export type RemovedNames = Map<string, string>;

/**
 * A sheet's rows are a map keyed by the read's names (`s:<name>`): a second removed person in a
 * match takes the next free "Removed player <n>", or their row would merge with the first one's
 * and lose its decision. Read before `forgetReads` renames the reads.
 */
export async function removedNamesOf(c: SqlClient, names: GameNames): Promise<RemovedNames> {
  if (names.all.size === 0) return new Map();
  const used = new Map<string, Set<string>>();
  const touched = new Set<string>();
  const use = (match: string, name: string) =>
    used.set(match, (used.get(match) ?? new Set<string>()).add(lower(name)));
  const { rows: reads } = await c.query(
    `SELECT match_id, session_id, read FROM tournament_screens
     WHERE read IS NOT NULL AND jsonb_typeof(read->'players') = 'array'`,
    [],
  );
  for (const r of reads as { match_id: string; session_id: string; read: ScreenRead }[]) {
    const mine = names.of(r.match_id, r.session_id);
    for (const p of r.read.players)
      if (mine.has(lower(p.name))) touched.add(r.match_id);
      else use(r.match_id, p.name);
  }
  const { rows: sheets } = await c.query(
    `SELECT match_id, session_id, decisions->'rows' AS rows FROM tournament_sheets
     WHERE match_id = ANY($1::text[]) OR decisions->'rows' ?| $2::text[]`,
    [[...touched], [...names.all].map((n) => `s:${n}`)],
  );
  for (const r of sheets as { match_id: string; session_id: string; rows: unknown }[]) {
    const mine = names.of(r.match_id, r.session_id);
    touched.add(r.match_id);
    for (const k of isMap(r.rows) ? Object.keys(r.rows) : [])
      if (k.startsWith("s:") && !mine.has(k.slice(2))) use(r.match_id, k.slice(2));
  }
  const free = (taken = new Set<string>()) => {
    let n = 1;
    while (taken.has(lower(n === 1 ? REMOVED : `${REMOVED} ${n}`))) n += 1;
    return n === 1 ? REMOVED : `${REMOVED} ${n}`;
  };
  return new Map([...touched].map((m) => [m, free(used.get(m))]));
}

/** A score screen's read names its players in-game; the row's place and stats stay. */
export async function forgetReads(
  c: SqlClient,
  names: GameNames,
  removed: RemovedNames,
): Promise<void> {
  if (names.all.size === 0) return;
  const { rows } = await c.query(
    `SELECT id, match_id, session_id, read FROM tournament_screens
     WHERE read IS NOT NULL AND jsonb_typeof(read->'players') = 'array'`,
    [],
  );
  for (const r of rows as {
    id: string;
    match_id: string;
    session_id: string;
    read: ScreenRead;
  }[]) {
    const mine = names.of(r.match_id, r.session_id);
    if (!r.read.players.some((p) => mine.has(lower(p.name)))) continue;
    const players = r.read.players.map((p) =>
      mine.has(lower(p.name)) ? { ...p, name: removed.get(r.match_id) ?? REMOVED } : p,
    );
    await c.query(`UPDATE tournament_screens SET read = $2 WHERE id = $1`, [
      r.id,
      JSON.stringify({ ...r.read, players }),
    ]);
  }
}

/**
 * A sheet row for a screenshot name nobody was linked to is keyed by that name. The read now shows
 * the removed one, so its row's key and name become the removed one's too, and a decision on it
 * still meets its row.
 */
export const unnameKey = (k: string, names: Set<string>, as = REMOVED): string =>
  k.startsWith("s:") && names.has(k.slice(2)) ? `s:${lower(as)}` : k;

/**
 * The person's in-game names as an answer ties them to their id: their sheet row's screen name and
 * the names a link points at them. An answer is one match's, so one game's, where a name stands for
 * one person (contracts/tournament.md, In-game names). Read before `scrub` clears the row.
 */
export function gameNamesIn(value: unknown, user: string, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const x of value) gameNamesIn(x, user, found);
  if (!isMap(value)) return found;
  const person = value.person;
  if (isMap(person) && person.user_id === user && typeof value.screen_name === "string")
    found.add(lower(value.screen_name));
  if (isMap(value.links))
    for (const [name, to] of Object.entries(value.links)) if (to === user) found.add(lower(name));
  for (const v of Object.values(value)) gameNamesIn(v, user, found);
  return found;
}

/**
 * The scrubbed answer with the person's id, keys (`p:<user id>`, `s:<their name>`), links and
 * in-game names taken out. Found by id or by the names that stand for them in the answer's match,
 * never by a display name: names are not unique, and a namesake or a team called the same keeps
 * theirs (#1013).
 */
export function unname(value: unknown, user: string, names: Set<string>): unknown {
  const unid = (s: string) => (s === user ? REMOVED : unnameKey(s.replaceAll(user, "removed"), names)); // prettier-ignore
  if (typeof value === "string") return unid(value);
  if (Array.isArray(value)) return value.map((x) => unname(x, user, names));
  if (!isMap(value)) return value;
  const out: Record<string, unknown> = Object.fromEntries(
    Object.entries(value).map(([k, v]) => [unid(k), unname(v, user, names)]),
  );
  if (isMap(value.links))
    out.links = Object.fromEntries(Object.entries(value.links).filter(([, to]) => to !== user));
  if (typeof value.screen_name === "string" && names.has(lower(value.screen_name)))
    out.screen_name = REMOVED;
  // A read's player row ({ name, place, stats }) and the AI's suggestion for a player name them
  // in-game; a team's suggestion (`dominating`) names the team.
  const player = "stats" in value || ("grounds" in value && value.kind !== "dominating");
  if (player && typeof value.name === "string" && names.has(lower(value.name))) out.name = REMOVED;
  return out;
}
