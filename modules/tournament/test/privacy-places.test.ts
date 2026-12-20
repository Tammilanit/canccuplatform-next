// The privacy registry against the schema (#1378): every text and JSON column of the module's
// tables (read from information_schema, never a hand list) is either a place the delete scrubs
// (src/privacy-places.ts) or listed here as holding nobody, with why. A column added later fails
// this test until it is one or the other, so the delete never misses one more place again.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DATABASE_URL, freshDatabase } from "./helpers.js";
import { PLACES, jsonPaths } from "../src/privacy-places.js";

/** Columns that hold no person, by table, and why. `tenant_id` (the event) is in every table. */
const HOLDS_NOBODY: Record<string, [string[], string]> = {
  tournament_dev_readings: [["reading", "session_id", "sha256"], "dev only: the dev reader's readings of the test run's drawn screenshots, simulated players"], // prettier-ignore
  tournament_file_drops: [["file", "kind"], "a file to drop after a commit"],
  tournament_finalists: [["tournament_id"], "the tournament"],
  tournament_footage: [
    ["codec", "copy", "file", "id", "kind", "link", "original_file", "reason", "session_id", "source", "source_ref", "state", "type"], // prettier-ignore
    "the item, its files, its link and the bot's message id; who sent it and is in it are places",
  ],
  tournament_footage_settings: [["hosts"], "the allowed link hosts"],
  tournament_game_names: [["game_key"], "the game"],
  tournament_history: [["action", "reason", "session_id", "tournament_id"], "what was done and the crew's reason; who did it and the ids it names are places"], // prettier-ignore
  tournament_idempotency: [["key"], "the write's key, made by the caller's page"],
  tournament_interests: [["session_id"], "the session"],
  tournament_join_requests: [["id", "session_id", "state"], "the request itself"],
  tournament_matches: [["id", "label", "session_id"], "the match"],
  tournament_migrations: [["name"], "a migration's file name"],
  tournament_outbox: [["event"], "an event not yet sent: the delete sends the outbox before it answers, and a sent event leaves the table; what other modules got is theirs to forget"], // prettier-ignore
  tournament_photos: [["file", "id", "slot", "tournament_id", "type"], "a champions photo, the crew's own (D9)"], // prettier-ignore
  tournament_points: [["awards", "game_stats", "session_id", "sources", "team_id"], "the result row's own data: it stays with the result, its person is the row's user_id"], // prettier-ignore
  tournament_reader: [["last4", "provider", "sealed"], "the reader's provider key"],
  tournament_reads: [["id", "outcome", "reason", "screen_id"], "the reader's log: a read's outcome, never its names"], // prettier-ignore
  tournament_registrations: [["added_by", "session_id", "state"], "how the sign-up came (self, crew or finalist) and its state"], // prettier-ignore
  tournament_result_versions: [["reason", "session_id"], "the crew's reason for a correction"],
  tournament_screens: [["content_type", "file", "id", "match_id", "screenshot_id", "session_id", "source", "state"], "the score screen's file and its state"], // prettier-ignore
  tournament_seen: [["event_id"], "an event already handled"],
  tournament_sessions: [
    ["cancel_reason", "game_art_file", "game_art_source", "game_art_url", "game_id", "game_name", "how_to_join", "id", "instructions_url", "label", "lobby_id", "mode", "place", "rooms", "run_id", "settings", "show_preset", "status", "tournament_id"], // prettier-ignore
    "the session's set-up, its game and its voice rooms",
  ],
  tournament_sheets: [["match_id", "session_id"], "the sheet's match"],
  tournament_test_cleanups: [["scope", "tournament_id"], "dev only: the ids a test cup's cleanup takes out"], // prettier-ignore
  tournament_test_runs: [
    ["crew", "error", "id", "log", "me", "memo", "people", "phase", "scenario", "seen", "speed", "state", "tournament_id"], // prettier-ignore
    "dev only (#1041): the simulated players, and the PO's own account (`me`, `people.me`) while the test run plays it; the run's cleanup clears both",
  ],
  tournament_tournaments: [["demo_key", "id", "name", "settings"], "the tournament's set-up"],
};

describe.skipIf(!DATABASE_URL)("the privacy registry", () => {
  let pool: pg.Pool;
  let columns: string[] = [];

  beforeAll(async () => {
    pool = await freshDatabase();
    const { rows } = await pool.query<{ place: string }>(
      `SELECT table_name || '.' || column_name AS place FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name LIKE 'tournament\\_%'
         AND column_name <> 'tenant_id' AND data_type IN ('text', 'character varying', 'jsonb', 'json', 'ARRAY')
       ORDER BY 1`,
    );
    columns = rows.map((r) => r.place);
  });
  afterAll(async () => {
    await pool.end();
  });

  const registered = () => new Set(PLACES.map((p) => `${p.table}.${p.column}`));
  const nobody = () =>
    new Set(Object.entries(HOLDS_NOBODY).flatMap(([t, [cs]]) => cs.map((c) => `${t}.${c}`)));

  test("every text and JSON column of the module's tables is a place the delete scrubs, or holds nobody", () => {
    expect(columns.length).toBeGreaterThan(50);
    const unknown = columns.filter((c) => !registered().has(c) && !nobody().has(c));
    expect(unknown, "add each to src/privacy-places.ts, or to HOLDS_NOBODY with why").toEqual([]);
  });

  test("every place and every column said to hold nobody is in the schema, and never both", () => {
    expect([...registered()].filter((p) => !columns.includes(p))).toEqual([]);
    expect([...nobody()].filter((p) => !columns.includes(p))).toEqual([]);
    expect([...registered()].filter((p) => nobody().has(p))).toEqual([]);
  });

  test("each place names what of the person it holds, how it is scrubbed and where the export shows it", () => {
    for (const p of PLACES) {
      const at = `${p.table}.${p.column}`;
      expect(p.holds.length, at).toBeGreaterThan(0);
      expect(p.export !== null || (p.why ?? "") !== "", at).toBe(true);
      for (const j of jsonPaths(p)) expect(j.path, at).toMatch(/^([a-z_]+|\[\]|\{\}|\*)(\.?([a-z_]+|\[\]|\{\}|\*))*$|^\*\*$|^$/); // prettier-ignore
    }
    expect(registered().size).toBe(PLACES.length);
  });
});
