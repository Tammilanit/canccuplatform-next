// The test run's driver (#1041) over the module's real routes, matches faked: the set-up, S1's
// opening, the PO's steps under --crew me, failures, and a match played and scored.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { withTenant } from "@lanstage/kit";
import { demoCup, seedDemoCup } from "../src/dev-seed.js";
import { MAX_FAILS } from "../src/test-run/driver.js";
import { stepsOf } from "../src/test-run/scenarios.js";
import { scaled } from "../src/test-run/ctx.js";
import type { TestRun } from "../src/test-run/store.js";
import {
  DATABASE_URL,
  TRUNCATE,
  createSession,
  freshDatabase,
  world,
  type World,
} from "./helpers.js";
import { driverOf, fakeDevSignIn, newRun, readRun, startRun, tickAt } from "./test-run-world.js";

let pool: pg.Pool;
let w: World;

const sessionsOf = async (tournament: string) =>
  (
    await pool.query(
      `SELECT label, mode, status, settings, registered FROM tournament_sessions s
       LEFT JOIN LATERAL (SELECT count(*)::int AS registered FROM tournament_registrations r
         WHERE r.session_id = s.id AND r.state = 'registered') n ON true
       WHERE tournament_id = $1 ORDER BY starts_at`,
      [tournament],
    )
  ).rows as { label: string; mode: string; status: string; settings: Record<string, unknown>; registered: number }[]; // prettier-ignore

describe("the scenarios as data", () => {
  test("each slot's steps are in time order and within the hour", () => {
    for (const scenario of ["S1", "S2", "S3"]) {
      const steps = stepsOf({ scenario, phase: null });
      const times = steps.map((s) => s.at);
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(Math.max(...times)).toBeLessThanOrEqual(60);
    }
    for (const phase of [
      "last_call",
      "lobby",
      "teams",
      "called",
      "live",
      "scoring",
      "reveal",
      "race",
      "finalists",
      "champion",
    ])
      // prettier-ignore
      expect(stepsOf({ scenario: "S4", phase }).length).toBeGreaterThan(2);
  });

  test("fast is the hour in ten minutes", () => {
    expect(scaled({ speed: "fast" }, 60)).toBe(10 * 60_000);
    expect(scaled({ speed: "normal" }, 5)).toBe(5 * 60_000);
  });
});

describe.skipIf(!DATABASE_URL)("the driver", () => {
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

  test("on an event with no default tournament the Test Cup is not made the default", async () => {
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun());
    const run = await tickAt(w, d, 0);
    const rows = (await pool.query<{ name: string; is_default: boolean }>(`SELECT name, is_default FROM tournament_tournaments ORDER BY is_default DESC`)).rows; // prettier-ignore
    expect(rows).toEqual([
      { name: "Tournament", is_default: true },
      { name: `Test Cup ${run.id}`, is_default: false },
    ]);
  });

  test("S1 with the simulated crew: the Test Cup, both sessions, the sign-ups, the bracket", async () => {
    const demo = await createSession(w); // the event's default tournament, made first
    const admin = fakeDevSignIn();
    const d = driverOf(w, admin);
    await startRun(w, newRun());
    let run = await tickAt(w, d, 0);
    expect(run.people.sims).toHaveLength(16);
    expect(run.tournament_id).not.toBe("");
    const cup = (await pool.query<{ settings: Record<string, unknown> }>(`SELECT name, is_default, settings FROM tournament_tournaments WHERE id = $1`, [run.tournament_id])).rows[0]; // prettier-ignore
    expect(cup).toMatchObject({ name: "Test Cup abc123", is_default: false });
    expect(cup?.settings).toMatchObject({ lobby_minutes: 5, last_call_minutes: 5, final_size: 4 });
    await tickAt(w, d, 2);
    await tickAt(w, d, 5);
    for (const m of [6, 8, 10, 12]) run = await tickAt(w, d, m);
    const sessions = await sessionsOf(run.tournament_id);
    expect(sessions.map((s) => [s.label, s.mode])).toEqual([
      ["Warm-up", "one_match"],
      ["2v2", "team_best_of_n"],
    ]);
    // 7 and 13 signed up, the last of each left before the close.
    expect(sessions.map((s) => s.registered)).toEqual([6, 12]);
    expect(sessions[1]?.settings.template).toBe("double_elimination");
    expect(run.log.join("\n")).toContain("done: pick Double elimination");
    // The demo content is untouched.
    const other = (await pool.query<{ tournament_id: string; status: string }>(`SELECT tournament_id, status FROM tournament_sessions WHERE id = $1`, [demo.id])).rows[0]; // prettier-ignore
    expect(other?.tournament_id).not.toBe(run.tournament_id);
    expect(other?.status).toBe("registration_open");
  });

  test("--crew me: a PO step waits for the PO, and next hands it to the simulator", async () => {
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun({ crew: "me", me: "u_p20" }));
    let run = await tickAt(w, d, 0);
    expect(run.people.me?.user_id).toBe("u_p20");
    run = await tickAt(w, d, 3);
    expect(run.step).toBe(1); // waiting at "create the Warm-up"
    expect(await sessionsOf(run.tournament_id)).toEqual([]);
    await pool.query(`UPDATE tournament_test_runs SET next_requested = true`);
    run = await tickAt(w, d, 3);
    expect((await sessionsOf(run.tournament_id)).map((s) => s.label)).toEqual(["Warm-up"]);
    expect(run.next_requested).toBe(false);
    expect(run.step).toBe(2);
  });

  test("a step that keeps failing pauses the run with its error", async () => {
    const admin = fakeDevSignIn();
    admin.mint = () => Promise.reject(new Error("admin_dev_failed: 404 not_found"));
    const d = driverOf(w, admin);
    await startRun(w, newRun());
    let run = await readRun(w);
    for (let i = 0; i < MAX_FAILS; i++) run = await tickAt(w, d, 0);
    expect(run.state).toBe("paused");
    expect(run.error).toContain("admin_dev_failed: 404 not_found");
    expect(run.paused_at).not.toBeNull();
  });

  // The step's query fails in the tick's own transaction: its failure is still counted and saved,
  // or the step would be retried forever and never pause the run (#1337).
  test("a step whose query fails in the tick's transaction still counts the failure", async () => {
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun());
    await pool.query(`REVOKE SELECT ON tournament_tournaments FROM lanstage_tournament_app`);
    try {
      const run = await tickAt(w, d, 0);
      expect(run.step_fails).toBe(1);
      expect(run.error).toContain("permission denied");
    } finally {
      await pool.query(`GRANT SELECT ON tournament_tournaments TO lanstage_tournament_app`);
    }
  });

  // The screen's phase is noted (and a paused run's sessions held) in the tick's transaction before
  // any step: a query failing there is counted and saved too, never the tick thrown every time with
  // nothing on the run (#1416).
  test("a query that fails while the tick notes the screen is recorded on the run", async () => {
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun());
    await pool.query(`REVOKE SELECT ON tournament_sessions FROM lanstage_tournament_app`);
    try {
      const run = await tickAt(w, d, 0);
      expect(run.step_fails).toBe(1);
      expect(run.error).toContain("permission denied");
      expect(run.step).toBe(0);
    } finally {
      await pool.query(`GRANT SELECT ON tournament_sessions TO lanstage_tournament_app`);
    }
  });

  // "5 failures in a row" are 5 failed ticks in a row: a tick that fails nothing ends the row even
  // when no step reaches done, so separate failures with good ticks between never pause the run (#1444).
  test("a good tick between failures ends the row, and the run keeps going", async () => {
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun());
    let run = await tickAt(w, d, 0); // the set-up; nothing else is due before minute 2
    for (let i = 0; i < MAX_FAILS; i++) {
      await pool.query(`REVOKE SELECT ON tournament_sessions FROM lanstage_tournament_app`);
      try {
        run = await tickAt(w, d, 1);
        expect(run.step_fails).toBe(1);
      } finally {
        await pool.query(`GRANT SELECT ON tournament_sessions TO lanstage_tournament_app`);
      }
      run = await tickAt(w, d, 1);
      expect(run.step_fails).toBe(0);
      expect(run.error).toBeNull();
    }
    expect(run.state).toBe("running");
  });

  test("a match: the players' shots go up, the crew starts scoring, settles and scores", () =>
    playS4Lobby({}));

  // S4 signs up only simulated players, and the simulator takes its every step: a PO who stayed
  // out of it gets no match to wait on, and no `next` is needed.
  test("S4 under --crew me with the PO named: the simulator still scores it", () =>
    playS4Lobby({ crew: "me", me: "u_p20" }));

  async function playS4Lobby(o: Partial<TestRun>): Promise<void> {
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun({ scenario: "S4", phase: "lobby", ...o }));
    let run = await tickAt(w, d, 0);
    for (let i = 0; i < 3; i++) run = await tickAt(w, d, 0);
    const s = (await pool.query(`SELECT id, run_id FROM tournament_sessions WHERE tournament_id = $1`, [run.tournament_id])).rows[0] as { id: string; run_id: string }; // prettier-ignore
    expect(run.step).toBe(3); // the set-up is over: made, four signed up
    await w.matches.lock(s.run_id);
    const matchesRun = w.matches.runs.get(s.run_id);
    matchesRun?.steps.push({ step: "lock_and_start", state: "done", taken_by: null, taken_at: null, undoable: false }); // prettier-ignore
    await tickAt(w, d, 4); // lock (already done), then the pass sees the match
    await tickAt(w, d, 5); // the pass sees the match
    await tickAt(w, d, 6); // a shot, then an unreadable one
    const screens = (await pool.query(`SELECT count(*)::int AS n FROM tournament_screens`)).rows[0] as { n: number }; // prettier-ignore
    expect(screens.n).toBe(2);
    await tickAt(w, d, 7); // Start scoring
    expect(w.matches.crewCalls.some((c) => c.path === `${s.run_id}/steps/start_scoring`)).toBe(
      true,
    );
    const m = matchesRun?.matches[0];
    if (m !== undefined) m.state = "scoring";
    run = await tickAt(w, d, 8); // the sheet, Score ready
    const status = (await pool.query(`SELECT status FROM tournament_sessions WHERE id = $1`, [s.id])).rows[0] as { status: string }; // prettier-ignore
    expect(run.error).toBeNull();
    expect(status.status).toBe("finished");
    run = await tickAt(w, d, 9);
    expect(run.state).toBe("done");
    expect(run.next_requested).toBe(false);
  }

  test("the demo cup's reseed and a run beside it leave each other alone", async () => {
    const cup = await demoCup(new URL("../../../events/demo/", import.meta.url).pathname);
    const seed = () =>
      withTenant("demo", () => seedDemoCup(w.deps, "demo", cup, "Europe/Helsinki"));
    await seed();
    const demo = () =>
      pool.query(`SELECT s.id, s.label, s.status, s.starts_at FROM tournament_sessions s
        JOIN tournament_tournaments t ON t.id = s.tournament_id WHERE t.demo_key IS NOT NULL ORDER BY s.id`);
    const before = (await demo()).rows;
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun());
    for (const m of [0, 2, 5, 8, 12]) await tickAt(w, d, m);
    const run = await readRun(w);
    const mine = await sessionsOf(run.tournament_id);
    await seed();
    expect((await demo()).rows).toEqual(before);
    expect(await sessionsOf(run.tournament_id)).toEqual(mine);
    expect(mine).toHaveLength(2);
  });
});
