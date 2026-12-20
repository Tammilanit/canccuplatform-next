/**
 * The game master's timeline as data (design section 5): the run's steps, and each bracket
 * match's own. The schedule prepares, the game master advances; a step a mode does not need is
 * `not_needed`, so every mode shows the same timeline.
 */
import type { SqlClient } from "@lanstage/kit";
import { conflict } from "./errors.js";
import { isBracket, isSolo } from "./settings.js";
import type { Actor, Run, Settings, StepRow } from "./types.js";

export const RUN_STEPS = [
  "move_to_lobby",
  "take_roster",
  "make_teams",
  "announce",
  "lock_and_start",
  "start_scoring",
  "score_ready",
] as const;
export type RunStep = (typeof RUN_STEPS)[number];

/** A bracket match's own steps, from "Announce" to "Score ready" (design section 6). */
export const MATCH_STEPS = ["announce", "start", "start_scoring", "score_ready"] as const;
export type MatchStep = (typeof MATCH_STEPS)[number];

/** Steps that may be pressed again before Lock: a second move, a fresh roster. */
const REPEATABLE = new Set<string>(["move_to_lobby", "take_roster"]);

/** Which run steps a run's settings do not need. */
export function notNeeded(s: Settings): Set<RunStep> {
  const out = new Set<RunStep>();
  if (isSolo(s)) out.add("make_teams");
  // Solo play has no teams to announce before Lock: the lobby is everyone's room, and a solo
  // bracket's pairings are drawn at Lock and announced match by match.
  if (isSolo(s)) out.add("announce");
  // A bracket scores match by match, on each match's own steps.
  if (isBracket(s)) out.add("start_scoring");
  return out;
}

export async function insertRunSteps(c: SqlClient, runId: string, s: Settings): Promise<void> {
  const skip = notNeeded(s);
  for (const [i, step] of RUN_STEPS.entries()) {
    await c.query(
      `INSERT INTO matches_steps (run_id, scope, step, position, state) VALUES ($1, '', $2, $3, $4)`,
      [runId, step, i, skip.has(step) ? "not_needed" : "pending"],
    );
  }
}

export async function insertMatchSteps(
  c: SqlClient,
  runId: string,
  matchId: string,
): Promise<void> {
  for (const [i, step] of MATCH_STEPS.entries()) {
    await c.query(
      `INSERT INTO matches_steps (run_id, scope, step, position, state) VALUES ($1, $2, $3, $4, 'pending')`,
      [runId, matchId, step, i],
    );
  }
}

/** After a change of settings before Lock: steps newly not needed, or needed again. */
export async function resetRunSteps(c: SqlClient, runId: string, s: Settings): Promise<void> {
  const skip = notNeeded(s);
  for (const step of RUN_STEPS) {
    await c.query(
      `UPDATE matches_steps SET state = $3, taken_by_user_id = NULL, taken_by_name = NULL, taken_at = NULL
       WHERE run_id = $1 AND scope = '' AND step = $2 AND (state = 'not_needed') <> $4`,
      [runId, step, skip.has(step) ? "not_needed" : "pending", skip.has(step)],
    );
  }
}

const label = (step: string) => step.replaceAll("_", " ");

export function stepOf(r: Run, scope: string, step: string): StepRow {
  const row = r.steps.find((s) => s.scope === scope && s.step === step);
  if (row === undefined) throw conflict("unknown_step", `There is no step ${label(step)} here.`);
  return row;
}

const settled = (s: StepRow) => s.state === "done" || s.state === "not_needed";

/**
 * Checks that `step` may be taken now: the run is still open, the step is not taken (unless it
 * may be pressed again before Lock), and the steps it needs are done or not needed.
 */
export function checkTake(r: Run, scope: string, step: string): StepRow {
  if (r.run.state === "cancelled") throw conflict("run_cancelled", "The run was cancelled.");
  if (r.run.state === "done") throw conflict("run_settled", "The run's score is ready.");
  const row = stepOf(r, scope, step);
  if (row.state === "not_needed") {
    throw conflict("step_not_needed", `${label(step)} is not needed in this run.`);
  }
  const before = r.steps.filter((s) => s.scope === scope && s.position < row.position);
  if (scope === "") {
    const locked = r.run.state !== "setup";
    if (REPEATABLE.has(step)) {
      if (locked) throw conflict("run_locked", "The run is locked: that step is over.");
      return row;
    }
    if (row.state === "done") throw conflict("step_done", `${label(step)} was already taken.`);
    // Moving people and taking the roster are optional: the game master may skip them.
    const needed = before.filter((s) => !REPEATABLE.has(s.step));
    const open = needed.find((s) => !settled(s));
    if (open) throw conflict("step_out_of_order", `First: ${label(open.step)}.`);
    return row;
  }
  if (row.state === "done") throw conflict("step_done", `${label(step)} was already taken.`);
  const open = before.find((s) => !settled(s));
  if (open) throw conflict("step_out_of_order", `First: ${label(open.step)}.`);
  return row;
}

/** Undo until Lock: only the run's latest step, and never Lock itself (design section 5). */
export function checkUndo(r: Run, scope: string, step: string): StepRow {
  if (scope !== "" || r.run.state !== "setup") {
    throw conflict("run_locked", "After Lock only Cancel, Delay or Restart.");
  }
  const row = stepOf(r, scope, step);
  if (row.state !== "done") throw conflict("step_not_done", `${label(step)} was not taken.`);
  const later = r.steps.find(
    (s) => s.scope === "" && s.position > row.position && s.state === "done",
  );
  if (later) throw conflict("step_out_of_order", `First undo: ${label(later.step)}.`);
  return row;
}

export async function markStep(
  c: SqlClient,
  runId: string,
  scope: string,
  step: string,
  actor: Actor | null,
  now: Date | null,
): Promise<void> {
  await c.query(
    `UPDATE matches_steps SET state = $4, taken_by_user_id = $5, taken_by_name = $6, taken_at = $7
     WHERE run_id = $1 AND scope = $2 AND step = $3`,
    [
      runId,
      scope,
      step,
      now === null ? "pending" : "done",
      actor?.user_id ?? null,
      actor === null ? null : actor.name,
      now,
    ],
  );
}
