/**
 * The scoring modes' places as the scoring page previews them (design section 7): tapped places,
 * a series' map wins, and solo rounds summed or averaged with shared places. Matches decides the
 * run's own placements at Score ready (contracts/matches.md, Brackets and results); these follow
 * the same rules so the preview shows what Score ready will give.
 */
import type { SheetKind, SheetSide } from "./scoring-sheet.js";

/** Each side's games won: a game's first side won it. */
export function seriesWins(sides: SheetSide[], games: string[][]): Record<string, number> {
  const wins: Record<string, number> = {};
  for (const s of sides) wins[s.side_id] = games.filter((g) => g[0] === s.side_id).length;
  return wins;
}

/**
 * Solo rounds: each player's places summed (a missed round counts as its last place + 1) or
 * averaged over the rounds played; ties share the place, and the next place is skipped (1, 1, 3).
 * A player of no round has no place: "took part".
 */
export function roundPlaces(
  sides: SheetSide[],
  games: string[][],
  scoring: "sum" | "average",
): Record<string, number> {
  if (games.length === 0) return {};
  const scores = sides.flatMap((s) => {
    const places = games.map((g) => (g.includes(s.side_id) ? g.indexOf(s.side_id) + 1 : null));
    const played = places.filter((p): p is number => p !== null);
    if (played.length === 0) return [];
    const score =
      scoring === "average"
        ? played.reduce((a, p) => a + p, 0) / played.length
        : places.reduce<number>((a, p, i) => a + (p ?? (games[i]?.length ?? 0) + 1), 0);
    return [{ side: s.side_id, score }];
  });
  const out: Record<string, number> = {};
  for (const s of scores) out[s.side] = scores.filter((x) => x.score < s.score).length + 1;
  return out;
}

/** The place a side or walk-in row gets from the sheet as it stands; null is "took part". */
export function placeIn(
  kind: SheetKind,
  key: string,
  o: {
    order: string[];
    wins: Record<string, number>;
    places: Record<string, number>;
  },
): number | null {
  if (kind === "placements") {
    const i = o.order.indexOf(key);
    return i < 0 ? null : i + 1;
  }
  if (kind === "rounds") return o.places[key] ?? null;
  const mine = o.wins[key];
  if (mine === undefined) return null;
  const most = Math.max(...Object.values(o.wins));
  // Nobody has won a game yet: no place, nothing pre-picked (E13).
  if (most === 0) return null;
  return mine === most && Object.values(o.wins).filter((x) => x === most).length === 1 ? 1 : 2;
}
