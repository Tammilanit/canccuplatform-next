/**
 * What each step does when it is taken (design section 5), and the knobs after Lock: Cancel,
 * Delay and Restart. Every step is one transaction under the run's row lock (act.ts).
 */
import type { Work } from "./act.js";
import { decided, lock, placements, runDecided } from "./bracket.js";
import { announceTeams, askRoster, moveToLobby, releaseRooms } from "./discord.js";
import { conflict } from "./errors.js";
import { matchOf } from "./runner.js";
import { isBracket } from "./settings.js";
import { checkTake, checkUndo, markStep } from "./steps.js";
import { checkTeamsMade } from "./teams.js";
import { matchView } from "./view.js";

async function setMatch(w: Work, id: string, state: string): Promise<void> {
  await w.c.query(
    `UPDATE matches_matches SET state = $2, scored_at = CASE WHEN $2 = 'scored' THEN $3::timestamptz END WHERE id = $1`,
    [id, state, w.now],
  );
}

const emitMatch = (w: Work, type: string, id: string) => {
  w.send(type, (after) => ({
    run_id: after.run.id,
    revision: after.run.revision,
    match: matchView(after, after.matches.find((m) => m.id === id) ?? (after.matches[0] as never)),
  }));
};

/** Takes one of the run's steps. */
export async function takeRunStep(w: Work, step: string): Promise<void> {
  checkTake(w.r, "", step);
  const r = w.r;
  switch (step) {
    case "move_to_lobby":
      await moveToLobby(w);
      break;
    case "take_roster":
      await askRoster(w, "lobby");
      break;
    case "make_teams":
      checkTeamsMade(r);
      break;
    case "announce":
      await announceTeams(
        w,
        r.teams.map((t) => t.id),
        null,
      );
      break;
    case "lock_and_start": {
      const ids = await lock(w);
      await w.reload();
      await askRoster(w, "lock");
      // Round 1 of a bracket was announced and starts with the run.
      if (isBracket(r.run.settings)) {
        for (const id of ids) {
          await markStep(w.c, r.run.id, id, "announce", w.actor, w.now);
          await markStep(w.c, r.run.id, id, "start", w.actor, w.now);
        }
      }
      w.emit("matches.run.locked");
      w.emit("matches.round.opened", { round_number: 1 });
      for (const id of ids) emitMatch(w, "matches.match.started", id);
      break;
    }
    case "start_scoring": {
      const m = r.matches[0];
      if (m === undefined) throw conflict("run_not_locked", "Lock the run first.");
      await setMatch(w, m.id, "scoring");
      emitMatch(w, "matches.match.scoring_started", m.id);
      break;
    }
    case "score_ready": {
      if (!runDecided(r)) throw conflict("not_decided", "Every match needs its result first.");
      for (const m of r.matches) if (m.state !== "scored") await setMatch(w, m.id, "scored");
      await w.c.query(
        `UPDATE matches_runs SET state = 'done', placements = $2, settled_at = $3 WHERE id = $1`,
        [r.run.id, JSON.stringify(placements(r)), w.now],
      );
      if (!isBracket(r.run.settings) && r.matches[0])
        emitMatch(w, "matches.match.scored", r.matches[0].id);
      await releaseRooms(w, "finished");
      w.emit("matches.run.settled");
      break;
    }
  }
  await markStep(w.c, r.run.id, "", step, w.actor, w.now);
  w.emit("matches.run.step_taken", { step, match_id: null });
}

/** Takes one of a bracket match's steps. */
export async function takeMatchStep(w: Work, matchId: string, step: string): Promise<void> {
  const m = matchOf(w, matchId);
  checkTake(w.r, matchId, step);
  switch (step) {
    case "announce":
      await announceTeams(w, m.sides, m.id);
      break;
    case "start":
      await setMatch(w, m.id, "playing");
      emitMatch(w, "matches.match.started", m.id);
      break;
    case "start_scoring":
      await setMatch(w, m.id, "scoring");
      emitMatch(w, "matches.match.scoring_started", m.id);
      break;
    case "score_ready":
      if (!decided(w.r, m)) throw conflict("not_decided", "The match needs its result first.");
      await setMatch(w, m.id, "scored");
      emitMatch(w, "matches.match.scored", m.id);
      break;
  }
  await markStep(w.c, w.r.run.id, matchId, step, w.actor, w.now);
  w.emit("matches.run.step_taken", { step, match_id: matchId });
}

/** Undo until Lock: the step goes back to pending; a lobby roster it took is dropped. */
export async function undoRunStep(w: Work, step: string): Promise<void> {
  checkUndo(w.r, "", step);
  if (step === "take_roster") {
    await w.c.query(`DELETE FROM matches_rosters WHERE run_id = $1 AND kind = 'lobby'`, [
      w.r.run.id,
    ]);
  }
  await markStep(w.c, w.r.run.id, "", step, null, null);
  w.emit("matches.run.step_undone", { step, match_id: null });
}

const open = (w: Work) => {
  if (w.r.run.state === "cancelled") throw conflict("run_cancelled", "The run was cancelled.");
  if (w.r.run.state === "done") throw conflict("run_settled", "The run's score is ready.");
};

export async function cancel(w: Work, reason: string | null): Promise<void> {
  open(w);
  await w.c.query(
    `UPDATE matches_runs SET state = 'cancelled', cancelled_at = $2, cancel_reason = $3 WHERE id = $1`,
    [w.r.run.id, w.now, reason],
  );
  await releaseRooms(w, "cancelled");
  w.emit("matches.run.cancelled", { reason });
}

/** Delay: the owner moves its times by the minutes (the run keeps no clock of its own). */
export async function delay(w: Work, minutes: number): Promise<void> {
  open(w);
  await w.c.query(`UPDATE matches_runs SET delay_minutes = delay_minutes + $2 WHERE id = $1`, [
    w.r.run.id,
    minutes,
  ]);
  w.emit("matches.run.delayed", { minutes });
}

/** Restart a match after a crash: the teams stay, its games go, it plays again from the start. */
export async function restart(w: Work, matchId: string | null): Promise<string> {
  open(w);
  if (w.r.run.state !== "locked")
    throw conflict("run_not_locked", "Before Lock there is nothing to restart.");
  const playing = w.r.matches.filter((m) => m.state === "playing" || m.state === "scoring");
  const m =
    matchId === null ? (playing.length === 1 ? playing[0] : undefined) : matchOf(w, matchId);
  if (m === undefined) throw conflict("which_match", "Name the match to restart.");
  if (m.state === "scored" || m.state === "waiting")
    throw conflict("match_not_running", "Only a running match restarts.");
  // In solo over several rounds each game is a round already played to its end; the round that
  // crashed has no game yet, so only a bracket or best-of match loses its games.
  if (w.r.run.mode !== "solo_rounds")
    await w.c.query(`DELETE FROM matches_games WHERE match_id = $1`, [m.id]);
  await setMatch(w, m.id, "playing");
  if (isBracket(w.r.run.settings)) {
    for (const s of ["start_scoring", "score_ready"])
      await markStep(w.c, w.r.run.id, m.id, s, null, null);
  } else {
    await markStep(w.c, w.r.run.id, "", "start_scoring", null, null);
  }
  await w.c.query(`UPDATE matches_runs SET restarts = restarts + 1 WHERE id = $1`, [w.r.run.id]);
  emitMatch(w, "matches.match.restarted", m.id);
  return m.id;
}
