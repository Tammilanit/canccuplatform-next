// The test run's S2 and S3 set-ups (#1337) through the driver and the module's real routes, with
// matches faked and playing the crew's buttons: the earlier sessions played through and moved into
// the past, the S2 bracket locked at round 1, and S3's tie-break and finalists.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { scenarioOf } from "../src/test-run/scenarios.js";
import type { TestRun } from "../src/test-run/store.js";
import { DATABASE_URL, T0, TRUNCATE, freshDatabase, world, type World } from "./helpers.js";
import { driverOf, fakeDevSignIn, newRun, startRun, tickAt } from "./test-run-world.js";

let pool: pg.Pool;
let w: World;

const sessionsOf = async (tournament: string) =>
  (
    await pool.query<{ label: string; status: string; ends_at: Date; run_id: string }>(
      `SELECT label, status, ends_at, run_id FROM tournament_sessions
       WHERE tournament_id = $1 ORDER BY starts_at`,
      [tournament],
    )
  ).rows;

/** Ticks at +minutes until the run is past its set-up (or stops), at most `max` times. */
async function setUp(o: Partial<TestRun>, max = 40): Promise<TestRun> {
  const d = driverOf(w, fakeDevSignIn());
  await startRun(w, newRun(o));
  const steps = scenarioOf({ scenario: o.scenario ?? "S1", phase: null }).setup.length;
  let run = await tickAt(w, d, 0);
  for (let i = 0; i < max && run.step < steps && run.error === null; i++)
    run = await tickAt(w, d, 0);
  return run;
}

describe.skipIf(!DATABASE_URL)("the S2 and S3 set-ups", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    w.matches.playsSteps = true;
  });

  test("S2: the Warm-up played and moved into the past, the bracket locked at round 1", async () => {
    const run = await setUp({ scenario: "S2" });
    expect(run.error).toBeNull();
    expect(run.step).toBe(3);
    const [warmup, bracket] = await sessionsOf(run.tournament_id);
    expect(warmup).toMatchObject({ label: "Warm-up", status: "finished" });
    expect(warmup?.ends_at).toEqual(new Date(T0.getTime() - 30 * 60_000));
    expect(bracket?.label).toBe("2v2");
    const matches = w.matches.runs.get(bracket?.run_id ?? "");
    expect(matches?.teams).toHaveLength(8);
    expect(matches?.matches.map((m) => [m.round, m.state])).toEqual([
      [1, "playing"],
      [1, "playing"],
      [1, "playing"],
      [1, "playing"],
    ]);
  });

  test("S3: two sessions played, a tie across the cut, the tie-break and the finalists", async () => {
    let run = await setUp({ scenario: "S3" });
    expect(run.error).toBeNull();
    expect(run.step).toBe(4);
    const sessions = await sessionsOf(run.tournament_id);
    expect(sessions.map((s) => [s.label, s.status, s.ends_at.getTime() - T0.getTime()])).toEqual([
      ["Warm-up", "finished", -90 * 60_000],
      ["Practice round", "finished", -30 * 60_000],
      ["Final", "registration_open", 60 * 60_000],
    ]);
    // Without --me the PO's place is the last simulated player's (p16).
    const points = (
      await pool.query<{ user_id: string; points: number }>(
        `SELECT user_id, sum(points)::int AS points FROM tournament_points
         GROUP BY user_id ORDER BY points DESC, user_id`,
      )
    ).rows;
    expect(points.map((p) => p.points)).toEqual([4, 4, 3, 2, 2, 2, 1]);
    expect(points.slice(0, 2).map((p) => p.user_id)).toEqual(["u_p1", "u_p16"]);
    const tied = points.filter((p) => p.points === 2).map((p) => p.user_id);

    const d = driverOf(w, fakeDevSignIn());
    run = await tickAt(w, d, 10);
    const cup = await pool.query<{ tie_break: string[] }>(
      `SELECT tie_break FROM tournament_tournaments WHERE id = $1`,
      [run.tournament_id],
    );
    const order = cup.rows[0]?.tie_break ?? [];
    expect([...order].sort()).toEqual(tied);
    run = await tickAt(w, d, 12);
    expect(run.error).toBeNull();
    expect(run.log.some((l) => l.endsWith("done: confirm the finalists"))).toBe(true);
    const finalists = await pool.query<{ user_id: string }>(
      `SELECT user_id FROM tournament_finalists WHERE tournament_id = $1`,
      [run.tournament_id],
    );
    // The top three, and the first of the tie-break across the cut.
    expect(finalists.rows.map((f) => f.user_id).sort()).toEqual(
      ["u_p1", "u_p16", "u_p2", order[0] ?? ""].sort(),
    );
  });
});
