/**
 * The schedule prepares (design section 5; O1, O3): sign-up opens and closes at its times (a
 * reopening's end too), the last call goes out once per opening, and the lobby opens before the
 * start. The game master advances everything else. Each tick takes the event's sessions that are
 * not under way with `FOR UPDATE SKIP LOCKED`, so a second scheduler (a replica, or the next tick
 * while this one waits on matches) passes them by, and a restart picks up what is due.
 */
import { withTenant } from "@lanstage/kit";
import type { AppDeps } from "./http.js";
import { SCHEDULE, onSession, remember } from "./store.js";
import type { Work } from "./store.js";
import { timingOf } from "./timings.js";

const MINUTE = 60_000;

const ms = (d: Date): number => new Date(d).getTime();

/** What is due for one session now, applied in its own write. */
async function due(deps: AppDeps, w: Work, tenant: string): Promise<boolean> {
  const { s, t } = w.l;
  const now = w.now.getTime();
  const closes = ms(s.registration_reopened_until ?? s.registration_closes_at);
  const note = (action: string) =>
    remember(w.c, {
      tournament_id: s.tournament_id,
      session_id: s.id,
      action,
      actor: SCHEDULE,
      at: w.now,
    });
  if (
    s.status === "scheduled" &&
    (s.registration_opens_at === null || ms(s.registration_opens_at) <= now)
  ) {
    await w.c.query(`UPDATE tournament_sessions SET status = 'registration_open' WHERE id = $1`, [
      s.id,
    ]);
    await note("registration.opened");
    w.emit("tournament.registration.opened", () => ({ actor_user_id: null }));
    return true;
  }
  if (s.status === "registration_open" && closes <= now) {
    await w.c.query(
      `UPDATE tournament_sessions SET status = 'registration_closed', registration_reopened_until = NULL WHERE id = $1`,
      [s.id],
    );
    await note("registration.closed");
    w.emit("tournament.registration.closed", () => ({ actor_user_id: null }));
    return true;
  }
  if (
    s.status === "registration_open" &&
    s.last_call_at === null &&
    closes - timingOf(t.settings, "last_call_minutes") * MINUTE <= now
  ) {
    await w.c.query(`UPDATE tournament_sessions SET last_call_at = $2 WHERE id = $1`, [
      s.id,
      w.now,
    ]);
    // "Remind me" (gap 16): who asked and has not joined since.
    const { rows } = await w.c.query(
      `SELECT user_id, discord_user_id, name FROM tournament_interests i WHERE session_id = $1
         AND NOT EXISTS (SELECT 1 FROM tournament_registrations r WHERE r.tenant_id = i.tenant_id AND r.session_id = i.session_id AND r.user_id = i.user_id)
       ORDER BY created_at, user_id`,
      [s.id],
    );
    const people = rows as { user_id: string; discord_user_id: string | null; name: string }[];
    w.emit("tournament.registration.last_call", () => ({
      closes_at: new Date(closes).toISOString(),
      user_ids: people.map((p) => p.user_id),
      people,
    }));
    return true;
  }
  const open = s.status === "registration_open" || s.status === "registration_closed";
  if (
    open &&
    s.lobby_opened_at === null &&
    ms(s.starts_at) - timingOf(t.settings, "lobby_minutes") * MINUTE <= now
  ) {
    await deps.matches.lobby(tenant, s.run_id, `lobby-${s.id}`.slice(0, 64));
    await w.c.query(`UPDATE tournament_sessions SET lobby_opened_at = $2 WHERE id = $1`, [
      s.id,
      w.now,
    ]);
    await note("lobby.opened");
    w.touch();
    return true;
  }
  return false;
}

/** One pass over an event's sessions that the schedule still prepares. */
export async function runSchedule(deps: AppDeps, tenant: string): Promise<void> {
  await withTenant(tenant, async () => {
    // Several steps may be due at once (a scheduler that was down): a pass takes one each.
    for (let pass = 0; pass < 4; pass++) {
      const failures: Error[] = [];
      const changed = await deps.db.tenant(async (c) => {
        const { rows } = await c.query(
          `SELECT id FROM tournament_sessions WHERE status IN ('scheduled', 'registration_open', 'registration_closed')
             AND (run IS NULL OR run->>'state' = 'setup') ORDER BY starts_at FOR UPDATE SKIP LOCKED`,
          [],
        );
        let any = false;
        for (const { id } of rows as { id: string }[]) {
          // A savepoint per session: one failing lobby call must not hold back the others.
          await c.query("SAVEPOINT schedule_session");
          try {
            if ((await onSession(deps, c, id, SCHEDULE, (w) => due(deps, w, tenant))).value)
              any = true;
            await c.query("RELEASE SAVEPOINT schedule_session");
          } catch (err) {
            failures.push(err instanceof Error ? err : new Error(String(err)));
            await c.query("ROLLBACK TO SAVEPOINT schedule_session");
          }
        }
        return any;
      });
      await deps.outbox.flush();
      // Reported after the others were served; the session is retried on the next tick.
      if (failures[0] !== undefined) throw failures[0];
      if (!changed) break;
    }
  });
}
