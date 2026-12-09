/**
 * The playbook's slots as data (#1041; the PO's "Tournament test playbook" §H1, PO OK 2026-12-09):
 * each step's minute from +0 at normal speed, who acts and what. A changed time is one number
 * here. The set-up steps (at 0, before the slot) run before `start` prints the links.
 */
import type { SessionSpec } from "./crew.js";
import { makeSession } from "./crew.js";
import { type Phase, tinyScenario } from "./tiny.js";
import { lockedBracket, playedThrough, setUpCup } from "./setup.js";
import {
  type Step,
  change,
  finalists,
  holdUntil,
  late,
  make,
  mine,
  play,
  runStep,
  signUps,
  tieBreak,
} from "./steps.js";

const WARMUP: SessionSpec = {
  key: "warmup",
  label: "Warm-up",
  game: "Demo Game",
  mode: "one_match",
  starts: 25,
  closes: 20,
};
const TWO_V_TWO: SessionSpec = {
  key: "2v2",
  label: "2v2",
  game: "Demo Arena",
  mode: "team_best_of_n",
  team_size: 2,
  best_of: 1,
  final_best_of: 1,
  match_minutes: 5,
  starts: 45,
  closes: 38,
};
const FINAL: SessionSpec = {
  key: "final",
  label: "Final",
  game: "Demo Racer",
  mode: "solo_rounds",
  rounds: 3,
  is_final: true,
  starts: 30,
  closes: 25,
};

export interface Scenario {
  /** Before the slot: done before `start` prints. */
  setup: Step["act"][];
  steps: Step[];
}

const SETUP: Step["act"] = setUpCup;

/** S1: set-up, sign-up, the pre-game screens, voice and the first matches. */
const S1: Scenario = {
  setup: [SETUP],
  steps: [
    { at: 2, who: "po", does: "create the Warm-up (starts +25, closes +20)", ...make(WARMUP) },
    { at: 5, who: "po", does: "create the 2v2 (starts +45, closes +38)", ...make(TWO_V_TWO) },
    {
      at: 5,
      who: "sim",
      does: "sign-ups: 7 to the Warm-up, 13 to the 2v2",
      act: signUps([{ spec: WARMUP, count: 7 }, { spec: TWO_V_TWO, count: 13 }], 5, 12), // prettier-ignore
    },
    {
      at: 12,
      who: "po",
      does: "pick Double elimination on the 2v2's edit page",
      ...change(TWO_V_TWO, { template: "double_elimination" }),
    },
    { at: 21, who: "sim", does: "a latecomer asks to join the Warm-up", act: late(WARMUP, 8) },
    { at: 22, who: "po", does: "take the Warm-up's roster", ...runStep(WARMUP, "take_roster") },
    { at: 25, who: "po", does: "lock the Warm-up", ...runStep(WARMUP, "lock_and_start") },
    { at: 26, who: "sim", does: "the Warm-up's shots", act: play(WARMUP, true) },
    { at: 28, who: "po", does: "score the Warm-up: Score ready", ...mine(WARMUP) },
    { at: 28, who: "sim", does: "the Warm-up is scored", act: play(WARMUP) },
    { at: 39, who: "sim", does: "a latecomer asks to join the 2v2", act: late(TWO_V_TWO, 14) },
    { at: 40, who: "po", does: "the 2v2's team maker: Make teams", ...runStep(TWO_V_TWO, "make_teams") }, // prettier-ignore
    { at: 43, who: "po", does: "announce the 2v2", ...runStep(TWO_V_TWO, "announce") },
    { at: 45, who: "po", does: "lock the 2v2 (round 1 drawn)", ...runStep(TWO_V_TWO, "lock_and_start") }, // prettier-ignore
    { at: 46, who: "sim", does: "round 1 of the 2v2 (yours is yours)", act: play(TWO_V_TWO, true) },
    { at: 55, who: "sim", does: "the lead pauses: findings round", act: holdUntil(55) },
  ],
};

const EVERYONE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;

/** S2: the bracket through to the end, and scoring by hand. */
const S2: Scenario = {
  setup: [
    SETUP,
    playedThrough(WARMUP, [...EVERYONE, "me"], -30),
    lockedBracket({ ...TWO_V_TWO, template: "double_elimination", starts: 2, closes: 1 }, [
      ...EVERYONE,
      "me",
    ]),
  ],
  steps: [
    { at: 2, who: "sim", does: "round 1: every match but yours", act: play(TWO_V_TWO, true) },
    {
      at: 8,
      who: "po",
      does: "your round-1 match: Start scoring, Score ready",
      ...mine(TWO_V_TWO),
    },
    { at: 10, who: "sim", does: "a watched pause: Score ready held 5 minutes", act: holdUntil(15) },
    { at: 15, who: "sim", does: "the later rounds (your matches are yours)", act: play(TWO_V_TWO) },
    { at: 45, who: "po", does: "the run's Score ready", ...runStep(TWO_V_TWO, "score_ready") },
    { at: 55, who: "sim", does: "findings round", act: holdUntil(55) },
  ],
};

/**
 * S3: the race, the finalists, the final and the champion. The earlier sessions leave the PO in
 * the top 4 and a tie on points across the cut (4th and 5th): 4, 4, 3, 2, 2, 2, 1.
 */
const S3: Scenario = {
  setup: [
    SETUP,
    playedThrough(WARMUP, ["me", 1, 2, 3, 4, 5], -90, ["me", 2]),
    playedThrough(
      { ...WARMUP, key: "practice", label: "Practice round" },
      [1, 6, "me", 2, 3, 4],
      -30,
      [1, 6],
    ),
    async (x) => {
      await makeSession(x, FINAL);
      return "done";
    },
  ],
  steps: [
    { at: 10, who: "po", does: "set the tie-break", ...tieBreak },
    { at: 12, who: "po", does: "confirm the finalists", ...finalists },
    { at: 30, who: "po", does: "lock the final", ...runStep(FINAL, "lock_and_start") },
    { at: 30, who: "sim", does: "the final's rounds: the finalists' shots", act: play(FINAL, true) }, // prettier-ignore
    { at: 42, who: "po", does: "score the final: Score ready", ...mine(FINAL) },
    { at: 42, who: "sim", does: "the final is scored", act: play(FINAL) },
    { at: 52, who: "sim", does: "findings round", act: holdUntil(52) },
  ],
};

export { FINAL, WARMUP, TWO_V_TWO };

/** The run's scenario; S4's by its phase. */
export function scenarioOf(run: { scenario: string; phase: string | null }): Scenario {
  if (run.scenario === "S1") return S1;
  if (run.scenario === "S2") return S2;
  if (run.scenario === "S3") return S3;
  return tinyScenario((run.phase ?? "last_call") as Phase);
}

/** The scenario as one list: the set-up first, at +0. */
export const stepsOf = (run: { scenario: string; phase: string | null }): Step[] => {
  const sc = scenarioOf(run);
  return [
    ...sc.setup.map((act) => ({ at: 0, who: "sim" as const, does: "set-up", act })),
    ...sc.steps,
  ];
};
