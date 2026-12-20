// A session that ended stays as its end left it (#1377, #1389): every matches.* event derive.ts
// handles, delivered after a cancel (the run's or the crew's) or after Score ready, changes
// nothing and emits nothing. Each row first acts on a live session, so a row whose payload does
// nothing cannot pass for the guard.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { HANDLED_TYPES } from "../src/derive.js";
import type { RunMatch, RunView } from "../src/types.js";
import {
  DATABASE_URL,
  TRUNCATE,
  createSession,
  freshDatabase,
  signUp,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

type Data = Record<string, unknown>;

interface Row {
  type: string;
  bracket?: boolean;
  locked?: boolean;
  /** The event's data; it may move the run on first, as the run would. */
  data?: (run: RunView) => Data;
}

const person = (run: RunView, i: number) => run.entrants[i];

const ROWS: Row[] = [
  {
    type: "matches.run.rooms_requested",
    data: () => ({ rooms: [{ room_key: "lobby", name: "Lobby", team_id: null }] }),
  },
  { type: "matches.run.step_taken", data: () => ({ step: "announce", match_id: null }) },
  { type: "matches.run.locked" },
  { type: "matches.round.opened", bracket: true, locked: true, data: () => ({ round_number: 1 }) },
  { type: "matches.match.started" },
  { type: "matches.match.scoring_started" },
  {
    type: "matches.match.scored",
    bracket: true,
    locked: true,
    data: (run) => {
      const m = run.matches[0] as RunMatch;
      m.state = "scored";
      m.winner = m.sides[0]?.side_id ?? null;
      return { match: structuredClone(m) };
    },
  },
  {
    type: "matches.run.settled",
    locked: true,
    data: (run) => {
      run.placements = run.entrants.map((e, i) => ({
        place: i + 1,
        side_id: e.id,
        team_id: null,
        entrant_ids: [e.id],
        people: [{ user_id: e.user_id, discord_user_id: e.discord_user_id, name: e.name }],
      }));
      run.state = "done";
      return {};
    },
  },
  {
    type: "matches.run.cancelled",
    data: (run) => {
      run.state = "cancelled";
      return { reason: "Again." };
    },
  },
  { type: "matches.run.delayed", data: () => ({ minutes: 10 }) },
  {
    type: "matches.run.messages_requested",
    data: (run) => ({
      request_id: "rq_late",
      match_id: null,
      messages: [
        { person: person(run, 0), team: null, to: { room_key: "lobby", channel_id: null } },
      ],
    }),
  },
  {
    type: "matches.run.roster_captured",
    data: (run) => ({
      roster: {
        id: "ro_late",
        kind: "lock",
        source: "bot",
        captured_at: w.now.toISOString(),
        rows: [{ entrant_id: person(run, 1)?.id, person: person(run, 1), status: "missing" }],
      },
    }),
  },
];

/** A type derive.ts has no handler for: a run it carries is still news (the default case). */
const UNLISTED: Row = { type: "matches.run.teams_changed" };

const runOf = (id: string) => w.matches.runs.get(id) as RunView;

/** The session's row and matches, and how many rows each of the module's tables holds. */
async function snapshot(id: string) {
  const s = (await pool.query(`SELECT * FROM tournament_sessions WHERE id = $1`, [id]))
    .rows[0] as Data;
  const matches = (
    await pool.query<Data>(`SELECT * FROM tournament_matches WHERE session_id = $1 ORDER BY id`, [
      id,
    ])
  ).rows;
  const tables = (
    await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = current_schema() AND table_name LIKE 'tournament\\_%' AND table_name <> 'tournament_seen'
       ORDER BY table_name`,
    )
  ).rows.map((r) => r.table_name);
  const counts: Record<string, number> = {};
  for (const t of tables) {
    const { rows } = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`);
    counts[t] = rows[0]?.n ?? 0;
  }
  return { s, matches, counts };
}

async function setUp(row: Row, players: string[], label: string) {
  const s = await createSession(w, row.bracket ? { template: "single_elimination", label } : { label }); // prettier-ignore
  await signUp(w, s.id, ...players);
  if (row.locked) await w.matches.lock(s.run_id, row.bracket);
  return s;
}

/** How a session ends; each is a terminal status the guard in derive.ts holds. */
const ENDS = {
  "cancelled by its run": async (row: Row, runId: string) => {
    const run = runOf(runId);
    run.state = "cancelled";
    run.revision += 1;
    await w.matches.emit(runId, "matches.run.cancelled", { reason: "Power cut." });
  },
  // The crew's cancel cancels the run too; the row's `matches.run.cancelled` is then that run's
  // own late event.
  "cancelled by the crew": async (_row: Row, _runId: string, session: string) => {
    const r = await w.call("mika", "POST", `/api/tournament/sessions/${session}/cancel`, {
      reason: "Power cut.",
    });
    expect(r.statusCode).toBe(200);
  },
  finished: async (row: Row, runId: string) => {
    if (!row.locked) await w.matches.lock(runId, row.bracket);
    await w.matches.settle(runId);
  },
} as const;
type End = keyof typeof ENDS;

/** The row's event as the run sends it: its run one revision on, so a kept run would change. */
async function deliver(runId: string, row: Row) {
  const run = runOf(runId);
  const data = row.data?.(run) ?? {};
  run.revision += 1;
  await w.matches.emit(runId, row.type, data);
}

describe.skipIf(!DATABASE_URL)("an event after the cancel", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
  });

  test("the table lists every event type derive.ts handles", () => {
    expect([...ROWS.map((r) => r.type)].sort()).toEqual([...HANDLED_TYPES].sort());
    expect(HANDLED_TYPES).not.toContain(UNLISTED.type);
  });

  const CASES = Object.keys(ENDS).flatMap((end) =>
    [...ROWS, UNLISTED].map((r) => [r.type, end as End, r] as const),
  );

  test.each(CASES)("%s after the session %s changes nothing and emits nothing", async (_type, end, row) => {
    const live = await setUp(row, ["p1", "p2", "p3", "p4"], "Live");
    const gone = await setUp(row, ["p5", "p6", "p7", "p8"], "Gone");
    await ENDS[end](row, gone.run_id, gone.id);

    const liveBefore = await snapshot(live.id);
    const sent = w.events().length;
    await deliver(live.run_id, row);
    const acted = w.events().length > sent || JSON.stringify(await snapshot(live.id)) !== JSON.stringify(liveBefore); // prettier-ignore
    expect(acted, "the row's event acts on a live session").toBe(true);

    const before = await snapshot(gone.id);
    expect(before.s.status).toBe(end === "finished" ? "finished" : "cancelled");
    const emitted = w.events().length;
    await deliver(gone.run_id, row);
    expect(
      w
        .events()
        .slice(emitted)
        .map((e) => e.type),
    ).toEqual([]);
    expect(await snapshot(gone.id)).toEqual(before);
  }); // prettier-ignore

  // The run's late cancel no longer keeps its run, so the crew's cancel keeps it: otherwise the
  // session would keep a locked run for good.
  test.each([false, true])(
    "the crew's cancel keeps the ended run (run cancelled first: %s)",
    async (runFirst) => {
      const s = await createSession(w);
      await signUp(w, s.id, "p1", "p2");
      await w.matches.lock(s.run_id);
      const run = runOf(s.run_id);
      if (runFirst) {
        run.state = "cancelled";
        run.revision += 1;
      }
      const r = await w.call("mika", "POST", `/api/tournament/sessions/${s.id}/cancel`, {});
      expect(r.statusCode).toBe(200);
      const kept = await pool.query(
        `SELECT run, run_revision FROM tournament_sessions WHERE id = $1`,
        [s.id],
      );
      expect(kept.rows[0]).toMatchObject({
        run: { state: "cancelled", revision: run.revision },
        run_revision: run.revision,
      });
    },
  );
});
