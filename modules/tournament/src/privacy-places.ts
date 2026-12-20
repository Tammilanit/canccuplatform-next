/**
 * Every place the tournament holds a person (#1378, contracts/README.md, Privacy): each table and
 * column, and each JSON path inside a column, that can hold their user id, Discord id, display name
 * or in-game name, with how the delete (privacy.ts) scrubs it and where the export
 * (privacy-export.ts) shows it. The delete walks this list in order; it lists no place of its own.
 * test/privacy-places.test.ts fails on a text or JSON column that is neither here nor said to hold
 * nobody, and the privacy sweep (test/privacy-sweep.test.ts) on a place the seed fills that is not
 * here, so a new column gets a decision.
 */

/** What of a person a place holds. */
export type Holds = "user_id" | "discord_user_id" | "name" | "game_name";

/**
 * What a value at a JSON path is: a sheet row's key (`p:<user id>`, `s:<in-game name>`), an
 * in-game name, one as a lower-case key (a sheet's links), a name as the person signed up, an object naming a person by `user_id` (`**`:
 * anywhere in the value), a user id, or an entry whose `user_id` is one.
 */
export type JsonAs =
  "key" | "game_name" | "name_key" | "name" | "person" | "user_id" | "has_user_id";

/**
 * A path in a JSON value: fields by name, `[]` each element of an array, `{}` each key of a map,
 * `*` each value of a map; `**` the whole value, at any depth; empty, the value itself.
 */
export interface JsonPath {
  path: string;
  as: JsonAs;
}

/** The code that scrubs places too entangled for one statement (privacy.ts runs each once). */
export type Walker = "presence" | "sessions" | "reads" | "sheets" | "versions" | "answers";

export type Scrub =
  /** The row goes; `who` is the column with the person's user id (after `prefix`). */
  | { kind: "delete"; who: string; prefix?: string }
  /** The column becomes NULL, "Removed player" (`removed`), where `who` is theirs (and `when`). */
  | { kind: "set"; who: string; to: "null" | "removed"; when?: string }
  /** A JSON array (the column's, or its field `path`) loses the person's elements. */
  | { kind: "drop"; path: JsonPath }
  /** A walker rewrites the column; `paths` are where in it the person is. */
  | { kind: "walk"; walker: Walker; paths: JsonPath[] };

export interface Place {
  table: string;
  column: string;
  holds: Holds[];
  scrub: Scrub;
  /** The export's section that shows it, or `crew_actions:<action>`; null with `why`. */
  export: string | null;
  why?: string;
}

const key = (path: string): JsonPath => ({ path, as: "key" });
const PERSON: JsonPath = { path: "**", as: "person" };
const byUser = { kind: "set", who: "user_id" } as const;
const nul = { ...byUser, to: "null" } as const;
const removed = { ...byUser, to: "removed" } as const;
const ID: Holds[] = ["user_id"];
const PEOPLE: Holds[] = ["user_id", "discord_user_id", "name"];
const crew = (who: string, action: string, to: "null" | "removed" = "null") =>
  ({ scrub: { kind: "set", who, to }, export: `crew_actions:${action}` }) as const;
const sessions = (paths: JsonPath[] = []) => ({ kind: "walk", walker: "sessions", paths }) as const;

/** In the order the delete scrubs them: a walker or a statement runs at its first place. */
export const PLACES: Place[] = [
  // Presence first: the lobby roster names people as they signed up, found by the sign-up.
  { table: "tournament_sessions", column: "lobby_roster", holds: ["name"], scrub: { kind: "walk", walker: "presence", paths: [{ path: "present[]", as: "name" }, { path: "missing[]", as: "name" }] }, export: "presence" }, // prettier-ignore
  { table: "tournament_sessions", column: "not_in_voice", holds: PEOPLE, scrub: { kind: "drop", path: { path: "", as: "has_user_id" } }, export: "presence" }, // prettier-ignore
  // A sign-up to a session not yet locked goes (and the run's entrant); a locked one keeps its
  // place as the person's placeholder. The run and the results are scrubbed after the sync.
  { table: "tournament_registrations", column: "user_id", holds: ID, scrub: sessions(), export: "registrations" }, // prettier-ignore
  { table: "tournament_registrations", column: "discord_user_id", holds: ["discord_user_id"], scrub: sessions(), export: "registrations" }, // prettier-ignore
  { table: "tournament_registrations", column: "name", holds: ["name"], scrub: sessions(), export: "registrations" }, // prettier-ignore
  // A run's entrants are the sign-ups; matches' own export holds the run.
  { table: "tournament_sessions", column: "run", holds: PEOPLE, scrub: sessions([PERSON]), export: "registrations" }, // prettier-ignore
  // Copies of the result the points hold: the session's, the match's, the reveal, each version.
  { table: "tournament_sessions", column: "results", holds: PEOPLE, scrub: sessions([PERSON]), export: "results" }, // prettier-ignore
  { table: "tournament_sessions", column: "reveal", holds: PEOPLE, scrub: sessions([PERSON]), export: "results" }, // prettier-ignore
  { table: "tournament_matches", column: "results", holds: PEOPLE, scrub: sessions([PERSON]), export: "results" }, // prettier-ignore
  // A solo player's side is named after them; a team keeps its name.
  { table: "tournament_points", column: "user_id", holds: ID, scrub: nul, export: "results" },
  { table: "tournament_points", column: "discord_user_id", holds: ["discord_user_id"], scrub: nul, export: "results" }, // prettier-ignore
  {
    table: "tournament_points",
    column: "name",
    holds: ["name"],
    scrub: removed,
    export: "results",
  },
  { table: "tournament_points", column: "side_name", holds: ["name"], scrub: { ...removed, when: "team_id IS NULL" }, export: "results" }, // prettier-ignore
  { table: "tournament_finalists", column: "user_id", holds: ID, scrub: nul, export: "finalists" },
  { table: "tournament_finalists", column: "discord_user_id", holds: ["discord_user_id"], scrub: nul, export: "finalists" }, // prettier-ignore
  { table: "tournament_finalists", column: "name", holds: ["name"], scrub: removed, export: "finalists" }, // prettier-ignore
  { table: "tournament_finalists", column: "confirmed_by_user_id", holds: ID, ...crew("confirmed_by_user_id", "finalists.confirmed") }, // prettier-ignore
  // The history names the crew who acted and the ids a tie-break or finalists change recorded.
  { table: "tournament_history", column: "actor_user_id", holds: ID, scrub: { kind: "set", who: "actor_user_id", to: "null" }, export: "history" }, // prettier-ignore
  { table: "tournament_history", column: "actor_name", holds: ["name"], scrub: { kind: "set", who: "actor_user_id", to: "removed" }, export: "history" }, // prettier-ignore
  { table: "tournament_history", column: "data", holds: ID, scrub: { kind: "drop", path: { path: "user_ids", as: "user_id" } }, export: "history" }, // prettier-ignore
  // A tie-break's order is recorded in the history too.
  { table: "tournament_tournaments", column: "tie_break", holds: ID, scrub: { kind: "drop", path: { path: "", as: "user_id" } }, export: "history" }, // prettier-ignore
  { table: "tournament_join_requests", column: "decided_by_user_id", holds: ID, ...crew("decided_by_user_id", "join_request.decided") }, // prettier-ignore
  { table: "tournament_photos", column: "uploaded_by_user_id", holds: ID, ...crew("uploaded_by_user_id", "photo.uploaded") }, // prettier-ignore
  // Scoring (#128): a score screen's read names its players in-game; the sheets key their rows
  // by a walk-in's id or a read's name, and name the people the rows are.
  { table: "tournament_screens", column: "read", holds: ["game_name"], scrub: { kind: "walk", walker: "reads", paths: [{ path: "players[].name", as: "game_name" }] }, export: "game_names" }, // prettier-ignore
  {
    table: "tournament_sheets",
    column: "decisions",
    holds: ["user_id", "discord_user_id", "name", "game_name"],
    scrub: { kind: "walk", walker: "sheets", paths: [key("rows{}"), key("awards[].key"), key("placed[]"), { path: "links{}", as: "name_key" }, { path: "links*", as: "user_id" }, PERSON] }, // prettier-ignore
    export: "results",
  },
  {
    table: "tournament_sheets",
    column: "published",
    holds: ["user_id", "discord_user_id", "name", "game_name"],
    scrub: { kind: "walk", walker: "sheets", paths: [key("rows[].key"), { path: "rows[].screen_name", as: "game_name" }, key("order[]"), key("awards[].key"), PERSON] }, // prettier-ignore
    export: "results",
  },
  { table: "tournament_sheets", column: "updated_by_user_id", holds: ID, ...crew("updated_by_user_id", "sheet.updated") }, // prettier-ignore
  { table: "tournament_result_versions", column: "results", holds: PEOPLE, scrub: { kind: "walk", walker: "versions", paths: [PERSON] }, export: "results" }, // prettier-ignore
  { table: "tournament_result_versions", column: "actor_user_id", holds: ID, ...crew("actor_user_id", "result.version") }, // prettier-ignore
  { table: "tournament_result_versions", column: "actor_name", holds: ["name"], ...crew("actor_user_id", "result.version", "removed") }, // prettier-ignore
  { table: "tournament_screens", column: "uploaded_by_user_id", holds: ID, scrub: { kind: "set", who: "uploaded_by_user_id", to: "null" }, export: "score_screens" }, // prettier-ignore
  { table: "tournament_screens", column: "uploaded_by_name", holds: ["name"], scrub: { kind: "set", who: "uploaded_by_user_id", to: "removed" }, export: "score_screens" }, // prettier-ignore
  { table: "tournament_reader", column: "set_by_user_id", holds: ID, ...crew("set_by_user_id", "reader_key.set") }, // prettier-ignore
  { table: "tournament_reader", column: "set_by_name", holds: ["name"], ...crew("set_by_user_id", "reader_key.set") }, // prettier-ignore
  // The in-game names go, after the reads and sheets above were renamed by them.
  { table: "tournament_game_names", column: "user_id", holds: ID, scrub: { kind: "delete", who: "user_id" }, export: "game_names" }, // prettier-ignore
  { table: "tournament_game_names", column: "name", holds: ["game_name"], scrub: { kind: "delete", who: "user_id" }, export: "game_names" }, // prettier-ignore
  // The name as the code keys it (lower case, migration 012).
  { table: "tournament_game_names", column: "name_key", holds: ["game_name"], scrub: { kind: "delete", who: "user_id" }, export: "game_names" }, // prettier-ignore
  // Footage (#951) stays for the event's video (D22), without who sent it or who is in it.
  { table: "tournament_footage", column: "user_id", holds: ID, scrub: nul, export: "footage" },
  { table: "tournament_footage", column: "discord_user_id", holds: ["discord_user_id"], scrub: nul, export: "footage" }, // prettier-ignore
  { table: "tournament_footage", column: "name", holds: ["name"], scrub: removed, export: "footage" }, // prettier-ignore
  { table: "tournament_footage", column: "tagged", holds: PEOPLE, scrub: { kind: "drop", path: { path: "", as: "has_user_id" } }, export: "footage" }, // prettier-ignore
  { table: "tournament_footage", column: "decided_by_user_id", holds: ID, ...crew("decided_by_user_id", "footage.decided") }, // prettier-ignore
  // A write's answer is kept 24 hours for its retry (idempotency.ts): the person's own go, and
  // the answers others were given lose them.
  { table: "tournament_idempotency", column: "caller", holds: ID, scrub: { kind: "delete", who: "caller", prefix: "user:" }, export: null, why: "a write's key, kept 24 hours so a retry gets the same answer: the person's own requests" }, // prettier-ignore
  { table: "tournament_idempotency", column: "body", holds: ["user_id", "discord_user_id", "name", "game_name"], scrub: { kind: "walk", walker: "answers", paths: [PERSON, { path: "**", as: "key" }, { path: "**", as: "game_name" }] }, export: null, why: "that stored answer, which the person was already given" }, // prettier-ignore
  { table: "tournament_interests", column: "user_id", holds: ID, scrub: { kind: "delete", who: "user_id" }, export: "interests" }, // prettier-ignore
  { table: "tournament_interests", column: "discord_user_id", holds: ["discord_user_id"], scrub: { kind: "delete", who: "user_id" }, export: "interests" }, // prettier-ignore
  { table: "tournament_interests", column: "name", holds: ["name"], scrub: { kind: "delete", who: "user_id" }, export: "interests" }, // prettier-ignore
  { table: "tournament_join_requests", column: "user_id", holds: ID, scrub: { kind: "delete", who: "user_id" }, export: "join_requests" }, // prettier-ignore
  { table: "tournament_join_requests", column: "discord_user_id", holds: ["discord_user_id"], scrub: { kind: "delete", who: "user_id" }, export: "join_requests" }, // prettier-ignore
  { table: "tournament_join_requests", column: "name", holds: ["name"], scrub: { kind: "delete", who: "user_id" }, export: "join_requests" }, // prettier-ignore
];

/** The JSON paths a place names (none for a plain column). */
export const jsonPaths = (p: Place): JsonPath[] =>
  p.scrub.kind === "walk" ? p.scrub.paths : p.scrub.kind === "drop" ? [p.scrub.path] : [];

/** The places a walker rewrites. */
export const placesOf = (walker: Walker): Place[] =>
  PLACES.filter((p) => p.scrub.kind === "walk" && p.scrub.walker === walker);
