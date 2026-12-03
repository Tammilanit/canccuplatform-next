/**
 * Who runs a run, and each bracket match (design section 5): two crew members never press one
 * session's buttons unknowingly. "Run this session" and take-over are one call each.
 */
import type { Work } from "./act.js";
import { conflict, notFound } from "./errors.js";
import type { MatchRow } from "./types.js";

const runnerOf = (user: string | null, name: string | null) =>
  user === null ? null : { user_id: user, name: name ?? "" };

const elsewhere = (name: string | null) =>
  conflict("runner_elsewhere", `Run by ${name ?? "someone else"}: take it over first.`);

export function matchOf(w: Work, matchId: string): MatchRow {
  const m = w.r.matches.find((x) => x.id === matchId);
  if (m === undefined) throw notFound("match");
  return m;
}

/**
 * The caller may press the run's (or the match's) buttons: they run it, or nobody does and they
 * now do. A match with its own runner is theirs; one without follows the run's. The owning
 * module's calls are not a person's presses.
 */
export async function claimRunner(w: Work, matchId?: string): Promise<void> {
  const me = w.actor.user_id;
  if (w.actor.service !== null || me === null) return;
  if (matchId !== undefined) {
    const m = matchOf(w, matchId);
    if (m.runner_user_id !== null) {
      if (m.runner_user_id !== me) throw elsewhere(m.runner_name);
      return;
    }
  }
  const run = w.r.run;
  if (run.runner_user_id === me) return;
  if (run.runner_user_id !== null) throw elsewhere(run.runner_name);
  await setRunner(w, null);
}

/** "Run this session" (or this match); with `takeOver`, also from someone who runs it now. */
export async function runIt(w: Work, matchId: string | null, takeOver: boolean) {
  const me = w.actor.user_id as string;
  const held =
    matchId === null
      ? runnerOf(w.r.run.runner_user_id, w.r.run.runner_name)
      : runnerOf(matchOf(w, matchId).runner_user_id, matchOf(w, matchId).runner_name);
  if (held?.user_id === me) return { runner: held, previous: null };
  if (held !== null && !takeOver) throw elsewhere(held.name);
  await setRunner(w, matchId);
  return { runner: { user_id: me, name: w.actor.name }, previous: held };
}

async function setRunner(w: Work, matchId: string | null): Promise<void> {
  const previous =
    matchId === null
      ? runnerOf(w.r.run.runner_user_id, w.r.run.runner_name)
      : runnerOf(matchOf(w, matchId).runner_user_id, matchOf(w, matchId).runner_name);
  const table = matchId === null ? "matches_runs" : "matches_matches";
  await w.c.query(
    `UPDATE ${table} SET runner_user_id = $2, runner_name = $3, runner_since = $4 WHERE id = $1`,
    [matchId ?? w.r.run.id, w.actor.user_id, w.actor.name, w.now],
  );
  w.emit("matches.run.runner_changed", {
    match_id: matchId,
    runner: { user_id: w.actor.user_id, name: w.actor.name },
    previous,
  });
  await w.reload();
}
