/**
 * The test run's driver (#1041, Q1): a dev-only interval in the module's own process. Each tick
 * takes the run's row (`FOR UPDATE SKIP LOCKED`: one driver at a time, a command waits
 * for the tick), notes the screen's phase, and runs the scenario's steps that are due, in order,
 * until one waits. What it did is saved with the row in the same transaction, step by step. A
 * paused run's tick only holds its sessions (hold.ts).
 */
import type { FastifyInstance } from "fastify";
import { withTenant } from "@lanstage/kit";
import type { AppDeps } from "../http.js";
import { screenFeed } from "../screen-feed.js";
import { stageOf } from "./actor.js";
import { type StepCtx, atMinute } from "./ctx.js";
import type { AdminDev } from "./people.js";
import { keepTimes } from "./hold.js";
import { stepsOf } from "./scenarios.js";
import type { Step } from "./steps.js";
import { type TestRun, lockDrivenRun, logLine, saveRun } from "./store.js";

/**
 * This many failed ticks in a row pause the run, with the last error in `status`. A tick fails when
 * a step or the tick's own work before the steps throws; a running tick that fails nothing ends the
 * row, whether or not a step reached done (#1444).
 */
export const MAX_FAILS = 5;

export interface DriverDeps {
  deps: AppDeps;
  admin: AdminDev;
  app: Pick<FastifyInstance, "inject">;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function tickTestRun(d: DriverDeps, tenant: string): Promise<void> {
  const ctx = await d.deps.tenants.byId(tenant);
  if (ctx === null) return;
  await withTenant(tenant, () =>
    d.deps.db.tenant(async (c) => {
      const run = await lockDrivenRun(c);
      if (run === null) return;
      const lines: string[] = [];
      const x: StepCtx = {
        tenant,
        run,
        now: d.deps.now(),
        c,
        db: d.deps.db,
        deps: d.deps,
        matches: d.deps.matches,
        admin: d.admin,
        stage: stageOf(ctx, d.app, d.deps.matches),
        log: (line) => lines.push(line),
      };
      // Holding or putting back the sessions is the tick's work: it wrote in the transaction. Under a
      // savepoint, as a step: a query failing there would abort the tick, and nothing would be saved.
      // The rollback undoes the moves but not what the run's memo says of them: that goes back too,
      // or the next tick skips the hold or loses the put-back (#1416).
      const memo = structuredClone(run.memo);
      const seen = run.seen;
      let fails = false;
      await x.c.query(`SAVEPOINT tick`);
      try {
        if (!(await keepTimes(x)) && run.state === "running") {
          await noteScreen(x);
          await x.c.query(`RELEASE SAVEPOINT tick`);
          fails = await runDue(x);
        } else await x.c.query(`RELEASE SAVEPOINT tick`);
      } catch (err) {
        await x.c.query(`ROLLBACK TO SAVEPOINT tick`);
        run.memo = memo;
        run.seen = seen;
        failed(x, "holding the sessions or reading the screen", err);
        fails = true;
      }
      // A paused run keeps its error for `status`; only a running tick ends the row.
      if (!fails && run.state === "running") {
        run.step_fails = 0;
        run.error = null;
      }
      await saveRun(c, run.id, {
        tournament_id: run.tournament_id,
        state: run.state,
        paused_at: run.paused_at,
        step: run.step,
        step_fails: run.step_fails,
        next_requested: run.next_requested,
        error: run.error,
        seen: run.seen,
        people: run.people,
        memo: run.memo,
      });
      for (const line of lines) await logLine(c, run.id, line, x.now);
    }),
  );
}

/**
 * The phase the hall screens show now, as Screen reads it, added to what the run has seen when it
 * is the Test Cup's: the demo cup's phases on the same screens prove nothing about the run.
 */
async function noteScreen(x: StepCtx): Promise<void> {
  const feed = await screenFeed(x.c, x.now);
  const kind = (feed.phase as { kind?: string } | null)?.kind;
  if (kind === undefined || x.run.seen.includes(kind)) return;
  const session = (feed.phase as { session?: { id?: string } } | null)?.session?.id ?? "";
  const r = await x.c.query(`SELECT 1 FROM tournament_sessions WHERE id = $1 AND tournament_id = $2`, [session, x.run.tournament_id]); // prettier-ignore
  if (r.rows.length > 0) {
    x.run.seen = [...x.run.seen, kind];
    x.log(`screen: ${kind}`);
  }
}

/** A failure kept on the run; one that repeats pauses it, with its error in `status`. */
function failed(x: StepCtx, does: string, err: unknown): void {
  const run = x.run;
  run.step_fails += 1;
  run.error = `${does}: ${message(err)}`;
  x.log(`failed (${String(run.step_fails)}): ${run.error}`);
  if (run.step_fails >= MAX_FAILS && run.state !== "paused") {
    run.state = "paused";
    run.paused_at = x.now;
    x.log("paused after repeated failures: see the error, then resume");
  }
}

/** Runs the due steps; true when one failed, so the tick is not a good one. */
export async function runDue(x: StepCtx, steps: Step[] = stepsOf(x.run)): Promise<boolean> {
  const run: TestRun = x.run;
  while (run.step < steps.length) {
    const step = steps[run.step];
    if (step === undefined || x.now < atMinute(x, step.at)) return false;
    let outcome: "done" | "wait";
    // A step that fails in the tick's transaction would abort it, and its failure would never be
    // saved: the step would be retried forever and never pause the run. Only its own writes go.
    await x.c.query(`SAVEPOINT step`);
    try {
      outcome =
        step.who === "po" && run.crew === "me" && step.done !== undefined
          ? (await step.done(x))
            ? "done"
            : run.next_requested
              ? await step.act(x)
              : "wait"
          : await step.act(x);
    } catch (err) {
      await x.c.query(`ROLLBACK TO SAVEPOINT step`);
      failed(x, step.does, err);
      return true;
    }
    await x.c.query(`RELEASE SAVEPOINT step`);
    if (outcome === "wait") return false;
    x.log(`done: ${step.does}`);
    run.step += 1;
    run.step_fails = 0;
    run.error = null;
    run.next_requested = false;
    if (x.wrote === true) return false;
  }
  if (run.state === "running") {
    run.state = "done";
    x.log("the scenario is over: cleanup when you are done looking");
  }
  return false;
}
