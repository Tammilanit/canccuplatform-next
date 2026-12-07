/** A fake matches' games: who won a series, and a run's places from its one match (contracts/matches.md). */
import type { RunMatch, RunView } from "../src/types.js";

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
