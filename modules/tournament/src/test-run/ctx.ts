/**
 * What a scenario's step sees (#1041): the run (its memo is the step's memory across ticks and
 * restarts), the clock of the scenario, the people as actors, and the Test Cup's sessions as the
 * tournament holds them, with their runs as matches answers them now (the owner's read).
 */
import type { SqlClient } from "@lanstage/kit";
import type { Db } from "../db.js";
import type { AppDeps } from "../http.js";
import type { MatchesClient } from "../matches-client.js";
import type { RunSettings, RunView } from "../types.js";
import { type Actor, type Stage, actorFor } from "./actor.js";
import type { AdminDev } from "./people.js";
import type { TestRun } from "./store.js";

export type Outcome = "done" | "wait";

export interface Look {
  id: string;
  label: string;
  status: string;
  mode: string;
  is_final: boolean;
  settings: RunSettings;
  run_id: string;
  starts_at: Date;
  registration_closes_at: Date;
}

export interface StepCtx {
  tenant: string;
  run: TestRun;
  now: Date;
  /** The tick's transaction, which holds the run's row. */
  c: SqlClient;
  db: Db;
  deps: AppDeps;
  matches: Pick<MatchesClient, "run" | "asCrew" | "lobby">;
  admin: AdminDev;
  stage: Stage;
  log(line: string): void;
  /** The set-up's earlier sessions: played with no waits between the steps. */
  hurry?: boolean;
  /**
   * Set by a write in the tick's own transaction (`c`): the tick ends after the step, since a
   * route called before it commits would wait for that write's locks (the outbox's tenant row)
   * while the tick waits for the route.
   */
  wrote?: boolean;
}

/** `fast` is the playbook's hour in ten minutes (Q3). */
export const FAST = 6;

/** Minutes of the playbook as this run's milliseconds. */
export const scaled = (run: Pick<TestRun, "speed">, minutes: number): number =>
  (minutes * 60_000) / (run.speed === "fast" ? FAST : 1);

/** The scenario's +minutes as a time. */
export const atMinute = (x: Pick<StepCtx, "run">, minutes: number): Date =>
  new Date(x.run.t0.getTime() + scaled(x.run, minutes));

/**
 * A time still ahead is at least this far from now: a step that makes a session late (a set-up
 * running past +0, or `fast`) signs its players up and closes it itself, before the schedule does.
 */
const AHEAD_MS = 60_000;

/**
 * A session time at +minutes: whole minutes, since the schedule acts on the minute, and for a time
 * still ahead never closer than `AHEAD_MS`.
 */
export function sessionTime(x: Pick<StepCtx, "run" | "now">, minutes: number): Date {
  const t = atMinute(x, minutes).getTime();
  const whole = Math.ceil(t / 60_000) * 60_000;
  const soonest = Math.ceil((x.now.getTime() + AHEAD_MS) / 60_000) * 60_000;
  return new Date(minutes > 0 ? Math.max(whole, soonest) : whole);
}

export const crewOf = (x: StepCtx): Actor => actorFor(x.stage, x.run.people.crew);

/** The n-th simulated player (1-based). */
export function simOf(x: StepCtx, n: number): Actor {
  const sim = x.run.people.sims[n - 1];
  if (sim === undefined) throw new Error(`no simulated player ${String(n)}`);
  return actorFor(x.stage, sim.session);
}

export const memoOf = <T>(x: StepCtx, key: string, empty: T): T => {
  const v = x.run.memo[key] as T | undefined;
  if (v === undefined) x.run.memo[key] = empty;
  return (x.run.memo[key] as T | undefined) ?? empty;
};

/** The Test Cup's sessions. */
export async function looks(x: StepCtx): Promise<Look[]> {
  const r = await x.c.query(
    `SELECT id, label, status, mode, is_final, settings, run_id, starts_at, registration_closes_at
     FROM tournament_sessions WHERE tournament_id = $1 ORDER BY starts_at, created_at`,
    [x.run.tournament_id],
  );
  return r.rows as unknown as Look[];
}

/**
 * The scenario's session by its key: the one it made, or the one the PO made by hand with the
 * same label (any case), or the only one of the mode.
 */
export async function sessionOf(
  x: StepCtx,
  key: string,
  label: string,
  mode: string,
): Promise<Look | null> {
  const ids = memoOf<Record<string, string>>(x, "sessions", {});
  const all = await looks(x);
  const known = all.find((s) => s.id === ids[key]);
  if (known !== undefined) return known;
  const taken = new Set(Object.values(ids));
  const free = all.filter((s) => !taken.has(s.id));
  const found =
    free.find((s) => s.label.toLowerCase() === label.toLowerCase()) ??
    (free.filter((s) => s.mode === mode).length === 1 ? free.find((s) => s.mode === mode) : undefined); // prettier-ignore
  if (found !== undefined) ids[key] = found.id;
  return found ?? null;
}

export async function mustSession(x: StepCtx, key: string): Promise<Look> {
  const id = memoOf<Record<string, string>>(x, "sessions", {})[key];
  const s = (await looks(x)).find((l) => l.id === id);
  if (s === undefined) throw new Error(`the scenario's ${key} session is not there`);
  return s;
}

/** The session's run as matches holds it now. */
export const runOf = (x: StepCtx, s: Look): Promise<RunView> => x.matches.run(x.tenant, s.run_id);
