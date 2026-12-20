/**
 * The test run's row (#1041, contracts/tournament.md, Dev only: the test run). The command writes
 * it; the driver (driver.ts) takes it on each tick. Every write is one transaction of the caller.
 */
import type { SqlClient } from "@lanstage/kit";
import { Refused } from "../test-cleanup/run.js";

export type RunState = "running" | "paused" | "done" | "cleaning" | "cleaned";
export type Scenario = "S1" | "S2" | "S3" | "S4";

/** A session minted by admin's dev sign-in (contracts/admin.md, Dev only). */
export interface Minted {
  user_id: string;
  name: string;
  session: string;
}

export interface RunPeople {
  sims: Minted[];
  /** The Test crew's session: the simulator's crew steps, and `next`. */
  crew: string;
  /** The PO's own account (`--me`), signed in for the set-up's sign-ups only. */
  me: Minted | null;
}

/** What the simulator did, so a restart never does it twice. Keys are the scenario's own. */
export type Memo = Record<string, unknown>;

export interface TestRun {
  id: string;
  tournament_id: string;
  scenario: Scenario;
  phase: string | null;
  crew: "me" | "sim";
  me: string | null;
  speed: "normal" | "fast";
  state: RunState;
  /** The scenario's +0: moved on by a resume, by the time the run was paused. */
  t0: Date;
  paused_at: Date | null;
  step: number;
  step_fails: number;
  next_requested: boolean;
  error: string | null;
  seen: string[];
  people: RunPeople;
  memo: Memo;
  log: string[];
}

const COLUMNS = `id, tournament_id, scenario, phase, crew, me, speed, state, t0, paused_at, step,
  step_fails, next_requested, error, seen, people, memo, log`;

const KEPT_LINES = 50;

export async function insertRun(c: SqlClient, run: TestRun, now: Date): Promise<void> {
  const active = await activeRun(c);
  if (active !== null) throw busy(active);
  try {
    await c.query(`SAVEPOINT lanstage_test_run`);
    await c.query(
      `INSERT INTO tournament_test_runs (${COLUMNS}, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
      [
        run.id,
        run.tournament_id,
        run.scenario,
        run.phase,
        run.crew,
        run.me,
        run.speed,
        run.state,
        run.t0,
        run.paused_at,
        run.step,
        run.step_fails,
        run.next_requested,
        run.error,
        run.seen,
        JSON.stringify(run.people),
        JSON.stringify(run.memo),
        JSON.stringify(run.log),
        now,
      ],
    );
    await c.query(`RELEASE SAVEPOINT lanstage_test_run`);
  } catch (err) {
    // Two starts at once: the partial unique index lets one win.
    if ((err as { code?: string }).code !== "23505") throw err;
    await c.query(`ROLLBACK TO SAVEPOINT lanstage_test_run`);
    const other = await activeRun(c);
    throw other === null ? new Refused("another run is starting") : busy(other);
  }
}

const busy = (r: TestRun) =>
  new Refused(`run ${r.id} (Test Cup ${r.tournament_id}) is ${r.state}: cleanup first`);

/** The run that is not cleaned up, if any. */
export async function activeRun(c: SqlClient): Promise<TestRun | null> {
  const r = await c.query(`SELECT ${COLUMNS} FROM tournament_test_runs WHERE state <> 'cleaned'`);
  return (r.rows[0] as TestRun | undefined) ?? null;
}

export async function runById(c: SqlClient, id: string): Promise<TestRun | null> {
  const r = await c.query(`SELECT ${COLUMNS} FROM tournament_test_runs WHERE id = $1`, [id]);
  return (r.rows[0] as TestRun | undefined) ?? null;
}

/**
 * The run for this tick, running or paused (a paused one's sessions are held, hold.ts), unless
 * another driver holds it (a replica, the last tick).
 */
export async function lockDrivenRun(c: SqlClient): Promise<TestRun | null> {
  const r = await c.query(
    `SELECT ${COLUMNS} FROM tournament_test_runs WHERE state IN ('running', 'paused')
     FOR UPDATE SKIP LOCKED`,
  );
  return (r.rows[0] as TestRun | undefined) ?? null;
}

/** The active run, waiting for a driver's tick to end: a command never acts mid-step. */
export async function lockActiveRun(c: SqlClient): Promise<TestRun | null> {
  const r = await c.query(
    `SELECT ${COLUMNS} FROM tournament_test_runs WHERE state <> 'cleaned' FOR UPDATE`,
  );
  return (r.rows[0] as TestRun | undefined) ?? null;
}

type Patch = Partial<Omit<TestRun, "id" | "log">>;

export async function saveRun(c: SqlClient, id: string, patch: Patch): Promise<void> {
  const keys = Object.keys(patch) as (keyof Patch)[];
  if (keys.length === 0) return;
  const json = new Set(["people", "memo"]);
  await c.query(
    `UPDATE tournament_test_runs SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")}
     WHERE id = $1`,
    [id, ...keys.map((k) => (json.has(k) ? JSON.stringify(patch[k]) : patch[k]))],
  );
}

export async function logLine(c: SqlClient, id: string, line: string, now: Date): Promise<void> {
  await c.query(
    `UPDATE tournament_test_runs
     SET log = (SELECT COALESCE(jsonb_agg(x ORDER BY n), '[]') FROM (
       SELECT x, n FROM jsonb_array_elements(log || jsonb_build_array($2::text))
         WITH ORDINALITY AS e(x, n)
       ORDER BY n DESC LIMIT ${KEPT_LINES}) kept)
     WHERE id = $1`,
    [id, `${now.toISOString().slice(11, 19)} ${line}`],
  );
}

export async function pauseRun(c: SqlClient, now: Date): Promise<TestRun> {
  const run = await mustActive(c);
  if (run.state === "running") {
    await saveRun(c, run.id, { state: "paused", paused_at: now });
    return { ...run, state: "paused", paused_at: now };
  }
  return run;
}

/**
 * Back to running; the scenario's clock skips the paused time, so no step comes due at once. The
 * driver moves the Test Cup's sessions by it too (`resumed_ms`, hold.ts): this command has no
 * outbox for their events.
 */
export async function resumeRun(c: SqlClient, now: Date): Promise<TestRun> {
  const run = await mustActive(c);
  if (run.state !== "paused") return run;
  const paused = now.getTime() - (run.paused_at ?? now).getTime();
  const t0 = new Date(run.t0.getTime() + paused);
  const before = typeof run.memo.resumed_ms === "number" ? run.memo.resumed_ms : 0;
  // When the pause began, for a pause no tick held: sessions made since are the PO's (hold.ts).
  const from = run.memo.paused_from ?? (run.paused_at ?? now).toISOString();
  const memo = { ...run.memo, resumed_ms: before + paused, paused_from: from };
  await saveRun(c, run.id, { state: "running", paused_at: null, t0, step_fails: 0, error: null, memo }); // prettier-ignore
  return { ...run, state: "running", paused_at: null, t0, memo };
}

async function mustActive(c: SqlClient): Promise<TestRun> {
  const run = await lockActiveRun(c);
  if (run === null) throw new Refused("no test run: start one first");
  return run;
}
