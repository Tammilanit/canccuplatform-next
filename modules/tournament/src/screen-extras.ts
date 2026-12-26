/**
 * What the screens' phases show beyond the run's own fields (#948 fix round; plan-screen-phases.svg
 * and sheet 24): each side's games won, the final's best of and planned start beside a bracket,
 * the round's matches while they are scored, where a bracket match's winner goes on to, the MVP's
 * stat and the champion's podium. Pure, from the loaded session; screen-feed.ts puts them in place.
 */
import type { Loaded } from "./store.js";
import { matchParts } from "./screen-bracket.js";
import type { RunMatch, RunView } from "./types.js";

/** A place as the screens write it: "21st", "12th", "103rd" (the scoring page's `ordinal`). */
export const place = (n: number) => {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${String(n)}${tail}`;
};
const MINUTE = 60_000;

/** A side's games won so far, or null before the match's first game is entered. */
export function scoreOf(m: RunMatch, sideId: string): number | null {
  if (m.games.length === 0) return null;
  return m.games.filter((g) => g.result[0] === sideId).length;
}

/** The bracket's round count: the built format's, else the highest round the run has opened. */
export const roundsOf = (run: RunView) =>
  run.format?.rounds.length ?? Math.max(1, ...run.rounds.map((r) => r.number));

/**
 * The final of a bracket as the plan draws it beside the rounds ("best of 3 · 21:10"): its best of
 * and its planned start, the session's start plus a match's minutes for each round before it and
 * the run's delay. A plan, not a promise: the time moves with the delay the crew sets.
 */
export function finalOf(l: Loaded, run: RunView) {
  return { best_of: l.s.settings.final_best_of, at: roundAt(l, run, roundsOf(run)) };
}

/**
 * A round's planned start: the session's start plus a match's minutes for each round before it
 * and the run's delay (the teams' "First match", a called match's "Starts", #1098).
 */
export function roundAt(l: Pick<Loaded, "s">, run: Pick<RunView, "delay_minutes">, round: number) {
  const before = (round - 1) * l.s.settings.match_minutes + run.delay_minutes;
  return new Date(new Date(l.s.starts_at).getTime() + before * MINUTE).toISOString();
}

/** The highest round the run has a match in: the one being played or scored. */
const currentRound = (run: RunView) => Math.max(1, ...run.matches.map((m) => m.round));

/** A bracket's round is over once no match of it is still waiting or being played. */
export function roundOver(run: RunView): boolean {
  const round = run.matches.filter((m) => m.round === currentRound(run));
  return round.length > 0 && round.every((m) => m.state === "scoring" || m.state === "scored");
}

/** The matches a scoring phase lists: a bracket's current round, else the session's one match. */
export function scoringMatches(run: RunView, bracket: boolean, match: RunMatch | undefined) {
  const list = bracket ? run.matches.filter((m) => m.round === currentRound(run)) : [match];
  return list.flatMap(
    (m) =>
    m === undefined ? [] : [{ label: m.label, ...matchParts(run, m.id), state: m.state, sides: m.sides.map((s) => ({ name: s.name })) }], // prettier-ignore
  );
}

/** Where a bracket match's winner plays next without a known spot: "final", a round, or null. */
export function advancesPlace(run: RunView | null, matchId: unknown): "final" | number | null {
  const m = run?.matches.find((x) => x.id === matchId);
  if (run == null || m === undefined) return null;
  const rounds = roundsOf(run);
  if (m.round >= rounds) return null;
  return m.round + 1 === rounds ? "final" : m.round + 1;
}

/** Where a bracket match's winner plays next: "the final", "round 3", or null after the last. */
export function advancesTo(run: RunView | null, matchId: unknown): string | null {
  const to = advancesPlace(run, matchId);
  return to === null ? null : to === "final" ? "the final" : `round ${String(to)}`;
}

/**
 * The score of a revealed match between two sides ("13 to 9" on the plan, here games won): the
 * winner's and the other's, from the match the reveal is about; null for more than two sides or
 * before a game was entered.
 */
export function revealScore(run: RunView | null, matchId: unknown) {
  // A session's one match goes by `<session id>-m1` in the tournament, not by the run's id.
  const one = run?.matches.length === 1 ? run.matches[0] : undefined;
  const m = run?.matches.find((x) => x.id === matchId) ?? one;
  if (m == null || m.sides.length !== 2 || m.winner === null) return null;
  const other = m.sides.find((x) => x.side_id !== m.winner)?.side_id ?? "";
  const [won, lost] = [scoreOf(m, m.winner), scoreOf(m, other)];
  return won === null || lost === null ? null : { winner: won, other: lost };
}

type Data = Record<string, unknown>;
const list = (v: unknown): Data[] => (Array.isArray(v) ? (v as Data[]) : []);

/**
 * An award's stat from its person's own row in the results, from the score screens' read: its
 * kind and value, which a screen words in its language (#1606); null when the match had no such
 * read. Kills first, as the plan's MVP card shows.
 */
export function awardStatOf(
  results: unknown,
  person: unknown,
): { kind: "kills" | "score"; value: number } | null {
  const id = (person as { user_id?: unknown } | null)?.user_id;
  if (typeof id !== "string") return null;
  for (const r of list(results)) {
    for (const p of list(r.players)) {
      if ((p.person as { user_id?: unknown } | null)?.user_id !== id) continue;
      const stats = (p.game_stats ?? {}) as Data;
      if (typeof stats.kills === "number") return { kind: "kills", value: stats.kills };
      if (typeof stats.score === "number") return { kind: "score", value: stats.score };
    }
  }
  return null;
}

/** An award's stat line in English, "24 kills"; null without a read. */
export function awardStat(results: unknown, person: unknown): string | null {
  const stat = awardStatOf(results, person);
  return stat === null ? null : `${String(stat.value)} ${stat.kind}`;
}

/** The final's places after the champion (2nd to 4th), cheered at the champion's sides. */
export function podiumOf(results: unknown) {
  return list(results)
    .filter((r) => typeof r.rank === "number" && r.rank >= 2 && r.rank <= 4)
    .sort((a, b) => (a.rank as number) - (b.rank as number))
    .map((r) => {
      const name = typeof r.name === "string" ? r.name : "";
      return {
        place: place(r.rank as number),
        // The rank beside its English place: a screen writes the place in its language (#1606).
        rank: r.rank as number,
        name,
        initial: Array.from(name.trim())[0]?.toUpperCase() ?? "?",
      };
    });
}
