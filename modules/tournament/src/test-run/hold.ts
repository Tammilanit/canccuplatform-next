/**
 * A paused run's Test Cup (#1255): the schedule would close its sign-ups and open its lobbies
 * while nobody plays, so the driver moves its sessions that are not under way a week ahead on the
 * first paused tick, and back once it runs again, later by the pause, as the scenario's clock is.
 */
import { delaySession } from "../knobs.js";
import { lockSessionsOf } from "../store.js";
import type { StepCtx } from "./ctx.js";

const HOLD_MINUTES = 7 * 24 * 60;
const TEST_RUN = { user_id: null, name: "Test run" };

/**
 * Holds or puts back the sessions, in the tick's own transaction (so the tick ends after it).
 * Answers whether it moved any. Only the sessions it held go back: one the PO made meanwhile stays.
 */
export async function keepTimes(x: StepCtx): Promise<boolean> {
  const memo = x.run.memo;
  const held = Array.isArray(memo.held) ? (memo.held as string[]) : null;
  if (x.run.state === "paused") {
    if (held !== null) return false;
    // All of the cup's sessions at once, in id order, as the privacy delete locks them: the
    // put-back and the hold each lock their own set, and the second may want an id below one the
    // first holds (#1471).
    await lockSessionsOf(x.c, x.run.tournament_id);
    // An earlier pause no tick saw is put back first, as a running tick would have: the PO's
    // sessions made during it then move by this pause alone (#1416).
    await putBack(x, null);
    const ids = await notUnderWay(x);
    memo.held = ids;
    await move(x, ids, HOLD_MINUTES);
    x.log(`paused: ${String(ids.length)} sessions held a week ahead`);
    return true;
  }
  return putBack(x, held);
}

/** Puts back what the last pause held (`held`), or, with none held, moves those made before it. */
async function putBack(x: StepCtx, held: string[] | null): Promise<boolean> {
  const memo = x.run.memo;
  const resumed = typeof memo.resumed_ms === "number" ? memo.resumed_ms : 0;
  if (held === null && resumed === 0) return false;
  const pause = Math.ceil(resumed / 60_000);
  // No paused tick held them (the pause fell between two ticks, or the module was down): the ones
  // the PO made meanwhile stay where they put them.
  const from = typeof memo.paused_from === "string" ? new Date(memo.paused_from) : null;
  const ids = held ?? (await notUnderWay(x, from));
  delete memo.held;
  delete memo.resumed_ms;
  delete memo.paused_from;
  await move(x, ids, pause - (held === null ? 0 : HOLD_MINUTES));
  x.log(`resumed: ${String(ids.length)} sessions moved ${String(pause)} minutes later`);
  return true;
}

/**
 * The Test Cup's sessions the schedule still acts on, as it picks them (schedule.ts); `before`:
 * only those made before then.
 */
async function notUnderWay(x: StepCtx, before: Date | null = null): Promise<string[]> {
  const r = await x.c.query(
    `SELECT id FROM tournament_sessions WHERE tournament_id = $1
       AND status IN ('scheduled', 'registration_open', 'registration_closed')
       AND (run IS NULL OR run->>'state' = 'setup')
       AND ($2::timestamptz IS NULL OR created_at < $2) ORDER BY starts_at, id`,
    [x.run.tournament_id, before],
  );
  return (r.rows as { id: string }[]).map((s) => s.id);
}

async function move(x: StepCtx, ids: string[], minutes: number): Promise<void> {
  if (minutes === 0) return;
  // All of them in id order before the first move, as the privacy delete locks them
  // (privacy-walkers.ts, lockSessions); the moves go by start (#1453).
  await x.c.query(
    `SELECT id FROM tournament_sessions WHERE id = ANY($1::text[]) ORDER BY id FOR UPDATE`,
    [ids],
  );
  for (const id of ids) {
    const s = await x.c.query(`SELECT status FROM tournament_sessions WHERE id = $1`, [id]);
    const status = (s.rows[0] as { status: string } | undefined)?.status;
    if (status === undefined || status === "finished" || status === "cancelled") continue;
    await delaySession(x.deps, x.c, id, TEST_RUN, minutes, "session");
  }
  x.wrote = true;
}
