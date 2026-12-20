/** A fake matches' games: who won a series, and a run's places from its one match (contracts/matches.md). */
import { TourneyError, build_format, record_result } from "@lanstage/tourney-core";
import type { Template } from "@lanstage/tourney-core";
import type { CrewAnswer } from "../src/matches-client.js";
import type { RunMatch, RunView } from "../src/types.js";

/** The core's template for the run's settings, as matches' `templateFor` picks it. */
function templateOf(s: Record<string, unknown>, sides: number): Template {
  const best = { best_of: Number(s.best_of ?? 1), final_best_of: Number(s.final_best_of ?? 1) };
  if (s.template === "single_elimination")
    return { kind: "single_elimination", ...best, third_place: s.third_place === true };
  if (s.template === "double_elimination")
    return { kind: "double_elimination", ...best, reset: s.reset_final === true };
  if (s.template === null && sides === 2)
    return { kind: "single_elimination", best_of: best.best_of, final_best_of: best.best_of };
  return { kind: "heat", best_of: best.best_of };
}

/**
 * A game checked as matches checks it (#1083): the core's `record_result` on the run's format,
 * so what Score ready sends meets matches' real rule. The fake's matches are all of round 1, so
 * a 2-side run's one match is the bracket's final. Null when it is taken, else matches' 400.
 */
export function refusedGame(
  run: RunView,
  m: RunMatch,
  sides: number,
  result: unknown,
): CrewAnswer | null {
  if (run.mode === "solo_rounds") return null;
  try {
    const format = build_format(templateOf(run.settings, sides), sides);
    const teams = m.sides.map((s) => s.side_id);
    record_result(format, { round: m.round, group: 0, teams, result: null }, result as string[]);
    return null;
  } catch (err) {
    if (!(err instanceof TourneyError)) throw err;
    const error = { code: "invalid_request", message: `result: ${err.message}` };
    return { status: 400, body: { error } };
  }
}

/** A two-sided match is decided by the most wins of its best of. */
export function decideMatch(run: RunView, m: RunMatch): void {
  if (m.sides.length !== 2) return;
  const best = Number(run.settings.best_of ?? 1);
  for (const s of m.sides) {
    const wins = m.games.filter((g) => g.result[0] === s.side_id).length;
    if (wins > best / 2) m.winner = s.side_id;
  }
}

/** The run's places from its one match's games: a series' winner, a heat's order, rounds summed. */
export function placesFromGames(run: RunView, all: { side_id: string }[]): (number | null)[] {
  const m = run.matches[0];
  const sides = all.map((s) => s.side_id);
  if (m === undefined || m.games.length === 0) return sides.map(() => null);
  if (run.mode === "solo_rounds") {
    const score = (s: string) =>
      m.games.reduce(
        (a, g) => a + (g.result.includes(s) ? g.result.indexOf(s) + 1 : g.result.length + 1),
        0,
      );
    const scores = sides.map(score);
    return scores.map((x) => scores.filter((y) => y < x).length + 1);
  }
  if (m.sides.length === 2) return sides.map((s) => (s === m.winner ? 1 : 2));
  const order = m.games[0]?.result ?? [];
  return sides.map((s) => (order.includes(s) ? order.indexOf(s) + 1 : null));
}
