/**
 * The crew's run buttons as matches plays them (`FakeMatches.playsSteps`): the team maker's Build,
 * Make teams, Announce, Lock and start (a bracket's round 1 of pairs) and Start scoring. Only the
 * test run's driver tests switch it on: they press the buttons the crew page would.
 */
import type { RunMatch, RunView } from "../src/types.js";
import type { FakeMatches } from "./fake-matches.js";

function taken(run: RunView, step: string): void {
  const s = run.steps.find((x) => x.step === step);
  if (s !== undefined) s.state = "done";
  run.revision += 1;
}

/** Answers whether the call was such a button, after playing it. */
export async function playStep(
  f: FakeMatches,
  run: RunView,
  m: RunMatch | undefined,
  tail: string,
): Promise<boolean> {
  if (m === undefined && tail === "teams/build") {
    f.makeTeams(run.id, Number(run.settings.team_size ?? 2));
    return true;
  }
  const step = /^steps\/([a-z_]+)$/.exec(tail)?.[1];
  if (step !== "start_scoring" && m !== undefined) return false;
  if (step === "start_scoring") {
    for (const x of m === undefined ? run.matches : [m]) if (x.state === "playing") x.state = "scoring"; // prettier-ignore
    run.revision += 1;
    return true;
  }
  if (step === "lock_and_start") {
    taken(run, step);
    const template = String(run.settings.template ?? "");
    await f.lock(run.id, template.endsWith("_elimination"));
    return true;
  }
  if (step === "make_teams" || step === "announce") {
    taken(run, step);
    await f.emit(run.id, "matches.run.step_taken", { step, match_id: null });
    return true;
  }
  return false;
}
