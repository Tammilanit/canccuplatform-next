/**
 * D28: the AI's MVP and fun stats from the merged read of a match's score screens, each with the
 * stat as its grounds. The crew confirms any of them as an award; nothing here is given by itself.
 */
import type { Merged, MergedPlayer, ReadTeam } from "./scoring-sheet.js";

export interface Suggestion {
  kind: "mvp" | "most_deaths" | "dominating";
  name: string;
  grounds: string;
}

/** The one player with the most of a stat, or null on a tie or without the stat. */
function most(players: MergedPlayer[], stat: string): MergedPlayer | null {
  const withIt = players.filter((p) => typeof p.stats[stat] === "number");
  const top = Math.max(...withIt.map((p) => p.stats[stat] as number));
  const tops = withIt.filter((p) => p.stats[stat] === top);
  return tops.length === 1 && top > 0 ? (tops[0] as MergedPlayer) : null;
}

/**
 * D28: the AI's MVP and fun stats from the merged read, each with the stat as its grounds. The
 * crew confirms any of them as an award; nothing here is given by itself.
 */
export function suggestionsOf(merged: Merged): Suggestion[] {
  const out: Suggestion[] = [];
  const killer = most(merged.players, "kills");
  const scorer = killer === null ? most(merged.players, "score") : null;
  if (killer !== null)
    out.push({
      kind: "mvp",
      name: killer.name,
      grounds: `${String(killer.stats.kills)} kills, the most in the match`,
    });
  else if (scorer !== null)
    out.push({
      kind: "mvp",
      name: scorer.name,
      grounds: `${String(scorer.stats.score)} points, the most in the match`,
    });
  const dier = most(merged.players, "deaths");
  if (dier !== null)
    out.push({
      kind: "most_deaths",
      name: dier.name,
      grounds: `${String(dier.stats.deaths)} deaths`,
    });
  const scored = merged.teams
    .filter((t): t is ReadTeam & { score: number } => typeof t.score === "number")
    .sort((a, b) => b.score - a.score);
  const [first, second] = scored;
  // A clear win: the mockup's 13 to 9 counts, a 13 to 12 does not.
  if (
    first !== undefined &&
    second !== undefined &&
    first.score >= second.score * 1.4 &&
    first.score > second.score
  )
    out.push({
      kind: "dominating",
      name: first.name,
      grounds: `${String(first.score)} to ${String(second.score)}`,
    });
  return out;
}
