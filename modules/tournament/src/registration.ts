/**
 * Sign-up rules (contracts/tournament.md, Sign-up): solo, one row per person and session, the
 * places, "I can't make it", latecomers until Lock; each change puts the run's entrants in step.
 * Every function here runs inside one session's write (store.ts `onSession`), under its lock, so
 * two people taking the last place are taken one after the other.
 */
import { conflict } from "./errors.js";
import type { AppDeps } from "./http.js";
import { lockedNow, syncEntrants } from "./sessions.js";
import type { Loaded, Work } from "./store.js";
import type { Person } from "./types.js";

export interface Member extends Person {
  user_id: string;
}

const counted = (after: Loaded) => ({
  session_revision: after.s.revision,
  registered_count: after.registrations.length,
});

/**
 * "I can't make it" or back after the close: no sign-up event, but the screens' lobby phase
 * counts only those still coming (screen-phase.ts), so they hear of it at once (#1253).
 */
function markComing(w: Work): void {
  w.emit("tournament.session.changed", () => ({
    changed: ["registrations"],
    actor_user_id: w.actor.user_id,
  }));
}

function sendChange(w: Work, type: string, p: Member): void {
  w.send(type, (after) => ({
    session_id: after.s.id,
    user_id: p.user_id,
    person: { user_id: p.user_id, discord_user_id: p.discord_user_id, name: p.name },
    ...counted(after),
    actor_user_id: w.actor.user_id,
  }));
}

export function notLocked(w: Work): void {
  if (lockedNow(w.l.s)) {
    if (w.l.s.status === "cancelled")
      throw conflict("session_cancelled", "The session was cancelled.");
    throw conflict("session_locked", "The session is locked.");
  }
}

export const findRegistration = (w: Work, userId: string) =>
  w.l.registrations.find((r) => r.user_id === userId);

/** Adds a person: themselves while sign-up is open, the crew's latecomer until Lock. */
export async function addPlayer(
  deps: AppDeps,
  w: Work,
  tenant: string,
  p: Member,
  by: "self" | "crew" | "finalist",
  runKey: string,
): Promise<void> {
  notLocked(w);
  const s = w.l.s;
  const held = findRegistration(w, p.user_id);
  if (held !== undefined) {
    // Joining again after "I can't make it" takes the place back.
    if (held.state === "cant_make_it") {
      await w.c.query(
        `UPDATE tournament_registrations SET state = 'registered' WHERE session_id = $1 AND user_id = $2`,
        [s.id, p.user_id],
      );
      markComing(w);
    }
    return;
  }
  if (by === "self") {
    if (s.is_final) throw conflict("final_by_invitation", "The final's players are the finalists.");
    if (s.status !== "registration_open")
      throw conflict(
        "registration_closed",
        s.status === "scheduled" ? "Sign-up has not opened yet." : "Sign-up is closed.",
      );
    if (s.places !== null && w.l.registrations.length >= s.places)
      throw conflict("session_full", "The session is full.");
  }
  await w.c.query(
    `INSERT INTO tournament_registrations (session_id, user_id, discord_user_id, name, state, added_by, registered_at)
     VALUES ($1, $2, $3, $4, 'registered', $5, $6)`,
    [s.id, p.user_id, p.discord_user_id, p.name, by, w.now],
  );
  await w.c.query(`DELETE FROM tournament_interests WHERE session_id = $1 AND user_id = $2`, [
    s.id,
    p.user_id,
  ]);
  await syncEntrants(deps, w, tenant, runKey);
  sendChange(w, "tournament.player.registered", p);
}

/**
 * A person leaves. Their own leave frees the place while sign-up is open; after the close it is
 * "I can't make it" for the crew to decide (U7). The crew's removal frees it until Lock.
 */
export async function removePlayer(
  deps: AppDeps,
  w: Work,
  tenant: string,
  userId: string,
  by: "self" | "crew",
  runKey: string,
): Promise<void> {
  notLocked(w);
  const held = findRegistration(w, userId);
  if (held === undefined) return;
  if (by === "self" && w.l.s.status !== "registration_open") {
    if (held.state === "cant_make_it") return;
    await w.c.query(
      `UPDATE tournament_registrations SET state = 'cant_make_it' WHERE session_id = $1 AND user_id = $2`,
      [w.l.s.id, userId],
    );
    markComing(w);
    return;
  }
  await w.c.query(`DELETE FROM tournament_registrations WHERE session_id = $1 AND user_id = $2`, [
    w.l.s.id,
    userId,
  ]);
  await syncEntrants(deps, w, tenant, runKey);
  sendChange(w, "tournament.player.unregistered", {
    user_id: held.user_id,
    discord_user_id: held.discord_user_id,
    name: held.name,
  });
}
