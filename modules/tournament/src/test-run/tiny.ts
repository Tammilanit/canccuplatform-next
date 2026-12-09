/**
 * S4 (#1041): a tiny session driven straight to one screen phase, held there 3 minutes, then on to
 * its end. The simulator takes every step, `--crew` aside: the slot is about the screen.
 */
import type { SessionSpec } from "./crew.js";
import type { Outcome, StepCtx } from "./ctx.js";
import type { Scenario } from "./scenarios.js";
import { playedThrough, setUpCup } from "./setup.js";
import { type Step, finalists, holdUntil, make, play, runStep } from "./steps.js";
import { signUp } from "./play.js";
import { mustSession } from "./ctx.js";

export const PHASES = [
  "last_call",
  "lobby",
  "teams",
  "called",
  "live",
  "scoring",
  "reveal",
  "race",
  "finalists",
  "champion",
] as const;
export type Phase = (typeof PHASES)[number];

/** The phases a final needs: S3's rule (no other open final) applies to them too. */
export const FINAL_PHASES: readonly Phase[] = ["race", "finalists", "champion"];

const HOLD = 3;

const sim = (at: number, does: string, act: Step["act"]): Step => ({ at, who: "sim", does, act });

const everyoneIn =
  (spec: SessionSpec, count: number) =>
  async (x: StepCtx): Promise<Outcome> => {
    const s = await mustSession(x, spec.key);
    for (let n = 1; n <= count; n++) await signUp(x, n, s);
    return "done";
  };

export function tinyScenario(phase: Phase): Scenario {
  if (phase === "last_call" || phase === "lobby") {
    // The last call shows from the close's last 5 minutes; the lobby opens 5 before the start.
    const lastCall = phase === "last_call";
    const spec: SessionSpec = {
      key: "tiny",
      label: "Tiny",
      game: "Demo Game",
      mode: "one_match",
      closes: lastCall ? 4 : 1,
      starts: lastCall ? 10 : 6,
    };
    const lock = lastCall ? 10 : 1 + HOLD;
    return {
      setup: [setUpCup, make(spec).act, everyoneIn(spec, 4)],
      steps: [
        sim(lock, "lock", runStep(spec, "lock_and_start").act),
        sim(lock + 1, "play it", play(spec)),
      ],
    };
  }
  if (FINAL_PHASES.includes(phase)) {
    const past: SessionSpec = { key: "past", label: "Warm-up", game: "Demo Game", mode: "one_match", starts: 3, closes: 2 }; // prettier-ignore
    const final: SessionSpec = { key: "final", label: "Final", game: "Demo Racer", mode: "solo_rounds", rounds: 1, is_final: true, starts: 15, closes: 10 }; // prettier-ignore
    const confirm = phase === "race" ? HOLD : 0;
    const lock = confirm + (phase === "finalists" ? HOLD : 1);
    return {
      setup: [setUpCup, playedThrough(past, [1, 2, 3, 4, 5], -10), make(final).act],
      steps: [
        sim(confirm, "confirm the finalists", finalists.act),
        sim(lock, "lock the final", runStep(final, "lock_and_start").act),
        sim(lock, "play the final", play(final)),
      ],
    };
  }
  const spec: SessionSpec = { key: "tiny", label: "Tiny 2v2", game: "Demo Arena", mode: "team_best_of_n", team_size: 2, best_of: 1, closes: 1, starts: 2 }; // prettier-ignore
  const hold = (p: Phase) => (phase === p ? HOLD : 0);
  const teams = 2;
  const called = teams + 1 + hold("teams");
  const lock = called + 1 + hold("called");
  const playFrom = lock + 1 + hold("live");
  return {
    setup: [
      setUpCup,
      make(spec).act,
      everyoneIn(spec, 4),
      (x) => {
        if (phase === "scoring") x.run.memo.hold_scoring = HOLD;
        return Promise.resolve("done");
      },
    ],
    steps: [
      sim(teams, "make the teams", runStep(spec, "make_teams").act),
      sim(called, "announce", runStep(spec, "announce").act),
      sim(lock, "lock", runStep(spec, "lock_and_start").act),
      sim(lock, "hold", holdUntil(playFrom)),
      sim(playFrom, "play it", play(spec)),
    ],
  };
}
