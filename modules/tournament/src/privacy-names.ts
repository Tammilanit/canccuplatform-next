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

/** What each of the person's in-game names becomes, by match id and the name (lower case). */
export type RemovedNames = Map<string, Map<string, string>>;

/** What `name`, one of the person's, becomes in `match`. */
export const removedAs = (removed: RemovedNames, match: string, name: string): string =>
  removed.get(match)?.get(lower(name)) ?? REMOVED;

const keyName = (k: unknown) => (typeof k === "string" && k.startsWith("s:") ? [k.slice(2)] : []);
const keysOf = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : []).flatMap((x) => keyName(isMap(x) ? x.key : x)); // prettier-ignore

/**
 * Every name a sheet holds a row by: its decided rows, awards and taps, and what it published (a
 * row may live on only there, after its screen was deleted).
 */
function sheetNames(decisions: unknown, published: unknown): string[] {
  const d = isMap(decisions) ? decisions : {};
  const p = isMap(published) ? published : {};
  const shown = (Array.isArray(p.rows) ? (p.rows as unknown[]) : []).flatMap((x) =>
    isMap(x) && typeof x.screen_name === "string" ? [x.screen_name] : [],
  );
  return [
    ...(isMap(d.rows) ? Object.keys(d.rows).flatMap(keyName) : []),
    ...keysOf(d.awards),
    ...keysOf(d.placed),
    ...keysOf(p.rows),
    ...keysOf(p.order),
    ...keysOf(p.awards),
    ...shown,
  ];
}

/**
 * A sheet's rows are a map keyed by the read's names (`s:<name>`): each of the person's names in a
 * match takes the next free "Removed player <n>", or its row would merge with another removed
 * one's (another person's, or their own under another name) and lose its decision. Read before
 * `forgetReads` renames the reads.
 */
export async function removedNamesOf(c: SqlClient, names: GameNames): Promise<RemovedNames> {
  if (names.all.size === 0) return new Map();
  const used = new Map<string, Set<string>>();
  const theirs = new Map<string, Set<string>>();
  const add = (into: Map<string, Set<string>>, match: string, name: string) =>
    into.set(match, (into.get(match) ?? new Set<string>()).add(lower(name)));
  const { rows: reads } = await c.query(
    `SELECT match_id, session_id, read FROM tournament_screens
     WHERE read IS NOT NULL AND jsonb_typeof(read->'players') = 'array'`,
    [],
  );
  for (const r of reads as { match_id: string; session_id: string; read: ScreenRead }[]) {
    const mine = names.of(r.match_id, r.session_id);
    for (const p of r.read.players)
      add(mine.has(lower(p.name)) ? theirs : used, r.match_id, p.name);
  }
  const keys = [...names.all].map((n) => `s:${n}`);
  const { rows: sheets } = await c.query(
    `SELECT match_id, session_id, decisions, published FROM tournament_sheets
     WHERE match_id = ANY($1::text[]) OR decisions->'rows' ?| $2::text[]
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(published->'rows') = 'array' THEN published->'rows' ELSE '[]'::jsonb END) x WHERE x->>'key' = ANY($2::text[]))`,
    [[...theirs.keys()], keys],
  );
  for (const r of sheets as {
    match_id: string;
    session_id: string;
    decisions: unknown;
    published: unknown;
  }[]) {
    // prettier-ignore
    const mine = names.of(r.match_id, r.session_id);
    for (const n of sheetNames(r.decisions, r.published))
      add(mine.has(lower(n)) ? theirs : used, r.match_id, n);
  }
  const free = (taken: Set<string>) => {
    let n = 1;
    while (taken.has(lower(n === 1 ? REMOVED : `${REMOVED} ${n}`))) n += 1;
    const name = n === 1 ? REMOVED : `${REMOVED} ${n}`;
    taken.add(lower(name));
    return name;
  };
  return new Map(
    [...theirs].map(([match, own]) => {
      const taken = used.get(match) ?? new Set<string>();
      return [match, new Map([...own].sort().map((n) => [n, free(taken)]))];
    }),
  );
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
      mine.has(lower(p.name)) ? { ...p, name: removedAs(removed, r.match_id, p.name) } : p,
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
export const unnameKey = (
  k: string,
  names: Set<string>,
  as: (name: string) => string = () => REMOVED,
): string => (k.startsWith("s:") && names.has(k.slice(2)) ? `s:${lower(as(k.slice(2)))}` : k);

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
