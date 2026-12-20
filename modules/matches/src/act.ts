/**
 * One write to one run: the run's row locked, the work, the revision bumped and the events stored
 * in the outbox in the same transaction (E12). HTTP writes and the bot's answers both go through it.
 */
import type { Outbox, SqlClient } from "@lanstage/kit";
import { notFound } from "./errors.js";
import { bumpRevision, loadRun } from "./store.js";
import type { Actor, Run } from "./types.js";
import { runView } from "./view.js";

export interface Work {
  c: SqlClient;
  /** The run as it was when the lock was taken. */
  r: Run;
  actor: Actor;
  now: Date;
  /** A `matches.*` event carrying the run as it is after this write, plus `extra`. */
  emit(type: string, extra?: Record<string, unknown>): void;
  /** An event with its own payload, built from the run after this write. */
  send(type: string, data: (after: Run) => Record<string, unknown>): void;
  /** The write changed the run without an event of its own: the revision still moves. */
  touch(): void;
  /** Reads the run again inside the write (after a change the rest of the work depends on). */
  reload(): Promise<Run>;
}

export interface ActDeps {
  outbox: Outbox;
  now: () => Date;
}

export async function onRun<T>(
  deps: ActDeps,
  c: SqlClient,
  runId: string,
  actor: Actor,
  fn: (w: Work) => Promise<T>,
): Promise<{ value: T; run: Run }> {
  const r = await loadRun(c, runId, true);
  if (r === null) throw notFound("run");
  const queued: ((after: Run) => Promise<unknown>)[] = [];
  const changed = { touched: false };
  const w: Work = {
    c,
    r,
    actor,
    now: deps.now(),
    emit: (type, extra = {}) => {
      queued.push((after) =>
        deps.outbox.add(c, type, { run: runView(after), ...extra }, { version: 1 }),
      );
    },
    send: (type, data) => {
      queued.push((after) => deps.outbox.add(c, type, data(after), { version: 1 }));
    },
    touch: () => {
      changed.touched = true;
    },
    reload: async () => {
      w.r = (await loadRun(c, runId)) as Run;
      return w.r;
    },
  };
  const value = await fn(w);
  if (!changed.touched && queued.length === 0) return { value, run: w.r };
  await bumpRevision(c, runId);
  const after = (await loadRun(c, runId)) as Run;
  for (const add of queued) await add(after);
  return { value, run: after };
}
