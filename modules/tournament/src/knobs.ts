/**
 * The session knobs that move or end it (design section 5): delay (E2) and cancel (E9), from the
 * crew's API and from the run's own Delay and Cancel on the crew page (derive.ts).
 */
import { KitError } from "@lanstage/kit";
import type { SqlClient } from "@lanstage/kit";
import { conflict } from "./errors.js";
import type { AppDeps } from "./http.js";
import { keepRun } from "./sessions.js";
import { lockSessionsOf, onSession, remember } from "./store.js";
import type { Loaded, Work } from "./store.js";
import type { Actor, RunView } from "./types.js";

const TIMES = [
  "starts_at",
  "registration_opens_at",
  "registration_closes_at",
  "registration_reopened_until",
  "ends_at",
] as const;

/** Moves every time of the session by `minutes`, as a change its consumers see. */
export async function shiftTimes(w: Work, minutes: number): Promise<void> {
  const s = w.l.s;
  const moved = TIMES.filter((k) => s[k] !== null);
  await w.c.query(
    `UPDATE tournament_sessions SET ${TIMES.map((k) => `${k} = ${k} + make_interval(mins => $2)`).join(", ")} WHERE id = $1`,
    [s.id, minutes],
  );
  await remember(w.c, {
    tournament_id: s.tournament_id,
    session_id: s.id,
    action: "session.delayed",
    actor: w.actor,
    at: w.now,
    data: { minutes },
  });
  w.emit("tournament.session.changed", () => ({
    changed: [...moved].sort(),
    actor_user_id: w.actor.user_id,
  }));
}

/** Moves the session's times, or also the tournament's later sessions that have not started. */
export async function delaySession(
  deps: AppDeps,
  c: SqlClient,
  id: string,
  actor: Actor,
  minutes: number,
  scope: "session" | "following",
): Promise<Loaded> {
  if (scope === "following") {
    // The following sessions come by start, not by id: all of them before any (lockSessionsOf).
    const { rows } = await c.query(`SELECT tournament_id FROM tournament_sessions WHERE id = $1`, [
      id,
    ]);
    const s = rows[0] as { tournament_id: string } | undefined;
    if (s !== undefined) await lockSessionsOf(c, s.tournament_id);
  }
  const done = await onSession(deps, c, id, actor, async (w) => {
    if (w.l.s.status === "finished" || w.l.s.status === "cancelled")
      throw conflict("session_started", "The session is over.");
    await shiftTimes(w, minutes);
    return w.l.s;
  });
  if (scope === "following") {
    const s = done.value;
    const { rows } = await c.query(
      `SELECT id FROM tournament_sessions WHERE tournament_id = $1 AND id <> $2 AND starts_at > $3
         AND status NOT IN ('running', 'finished', 'cancelled') ORDER BY starts_at, id`,
      [s.tournament_id, s.id, s.starts_at],
    );
    for (const { id: next } of rows as { id: string }[])
      await onSession(deps, c, next, actor, (w) => shiftTimes(w, minutes));
  }
  return done.after;
}

/** The reason a removed session's run is cancelled with, which its players are shown. */
export const SESSION_REMOVED = "The session was removed.";

/**
 * Cancelling a run that matches already cancelled is done, not an error: the answer is then the
 * run as matches holds it, or null when it cannot be read.
 */
export async function cancelRun(
  deps: AppDeps,
  tenant: string,
  run: string,
  reason: string | null,
  key: string,
): Promise<RunView | null> {
  try {
    return await deps.matches.cancel(tenant, run, reason, key);
  } catch (e) {
    if (!(e instanceof KitError) || e.code !== "run_cancelled") throw e;
    return deps.matches.run(tenant, run).catch(() => null);
  }
}

/**
 * Cancels the session (E9: no points; its players are told with the reason) and its run, unless
 * the run is what was cancelled (the run's own Cancel, `fromRun`).
 */
export async function cancelSession(
  deps: AppDeps,
  w: Work,
  tenant: string,
  reason: string | null,
  runKey: string,
  fromRun = false,
): Promise<void> {
  const s = w.l.s;
  if (s.status === "cancelled") return;
  if (s.status === "finished") throw conflict("session_started", "The session is over.");
  if (!fromRun && s.run?.state !== "cancelled" && s.run?.state !== "done") {
    // The run's own cancel event reaches an ended session too late to be kept (derive.ts, ENDED):
    // the run is kept from the answer, or the session would hold a locked run for good.
    const ended = await cancelRun(deps, tenant, s.run_id, reason, runKey);
    if (ended !== null) await keepRun(w.c, s.id, ended);
  }
  await w.c.query(
    `UPDATE tournament_sessions SET status = 'cancelled', cancel_reason = $2, lobby_roster = NULL, not_in_voice = '[]' WHERE id = $1`,
    [s.id, reason],
  );
  await remember(w.c, {
    tournament_id: s.tournament_id,
    session_id: s.id,
    action: "session.cancelled",
    reason,
    actor: w.actor,
    at: w.now,
  });
  // A removed player's made-up id (privacy.ts) is nobody's: it never leaves the module.
  const named = (after: Loaded) =>
    after.registrations.filter((r) => !r.user_id.startsWith("removed_"));
  w.emit("tournament.session.cancelled", (after) => ({
    user_ids: named(after).map((r) => r.user_id),
    people: named(after).map((r) => ({
      user_id: r.user_id,
      discord_user_id: r.discord_user_id,
      name: r.name,
    })),
    actor_user_id: w.actor.user_id,
  }));
}
