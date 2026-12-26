/**
 * Where a bracket match sits and where its sides go, in the hall's words (#1090; s1-redesign 08t1:
 * "Upper round 1 · Match 1", "→ upper semi-final", "Team Charlie drops to the lower bracket"). The
 * core names a double elimination's rounds only "Round <n>", mixing both brackets in one round, so
 * each match's bracket is worked out from the run's frozen format: a match fed by entrants or by
 * upper winners is upper, one fed by a loser of the upper or by lower winners is lower, and the
 * one that joins both (and its second final) is the final. Only the format's id tells a double
 * elimination: a single elimination's third-place match is fed by losers too. Pure, from the
 * loaded run.
 */
import type { RunView } from "./types.js";

type Side = "upper" | "lower" | "final" | "single" | "third";
interface Sel {
  from?: unknown;
  round?: unknown;
  group?: unknown;
}
interface Spot {
  round: number;
  group: number;
  side: Side;
  feeds: Sel[];
}

const key = (round: unknown, group: unknown) =>
  `${String(round)}:${String(typeof group === "number" ? group : 0)}`;

/** Every group of the format with its bracket; null when the run has no bracket format. */
function spotsOf(run: RunView): Map<string, Spot> | null {
  const rounds = run.format?.rounds;
  const double = run.format?.id === "double_elimination";
  // A heat's one match is no bracket's: read as one, it would be its "final" (matchParts).
  if (!Array.isArray(rounds) || (!double && run.format?.id !== "single_elimination")) return null;
  const spots = new Map<string, Spot>();
  for (const [i, r] of rounds.entries())
    for (const [group, g] of (r.groups ?? []).entries()) {
      const feeds = Array.isArray(g) ? (g as Sel[]) : [];
      const from = feeds.map((s) => (s.from === "winner" || s.from === "losers" ? spots.get(key(s.round, s.group))?.side : "upper")); // prettier-ignore
      const side: Side = !double
        ? feeds.some((s) => s.from === "losers")
          ? "third"
          : "single"
        : from.includes("final")
          ? "final"
          : feeds.some((s) => s.from === "losers") || from.every((x) => x === "lower")
            ? "lower"
            : from.includes("lower")
              ? "final"
              : "upper";
      spots.set(key(i + 1, group), { round: i + 1, group, side, feeds });
    }
  return spots;
}

/** Where the side that takes `from` of this match goes: the match that selects it. */
const next = (spots: Map<string, Spot>, spot: Spot, from: "winner" | "losers") =>
  [...spots.values()].find((s) => s.feeds.some((f) => f.from === from && key(f.round, f.group) === key(spot.round, spot.group))); // prettier-ignore

/**
 * Where a match stands in its own bracket, by its winner's steps to the bracket's last match, not
 * by its round: with byes a round-1 match can feed the final. No step is the final, one the
 * semi-final (a lower bracket has none: its rounds pair winners with the upper's losers), more
 * round n, its round's place among the bracket's rounds.
 */
function placeOf(spots: Map<string, Spot>, spot: Spot): "final" | "semi-final" | number {
  let steps = 0;
  for (let at = next(spots, spot, "winner"); at?.side === spot.side && steps < spots.size; at = next(spots, at, "winner")) steps += 1; // prettier-ignore
  if (steps === 0) return "final";
  if (steps === 1 && spot.side !== "lower") return "semi-final";
  const rounds = [...new Set([...spots.values()].filter((s) => s.side === spot.side).map((s) => s.round))]; // prettier-ignore
  return rounds.indexOf(spot.round) + 1;
}

/**
 * A spot's parts, which a screen words in its own language (#1606): its bracket and its place in
 * it ("final", "semi-final" or a round number); the third-place match's is its "final", the
 * final's own "final" (the grand final) or "second" (the second final).
 */
type Place = "final" | "semi-final" | "second" | number;
function partsOf(spots: Map<string, Spot>, spot: Spot): { side: Side; place: Place } {
  if (spot.side === "third") return { side: spot.side, place: "final" };
  if (spot.side === "final") return { side: spot.side, place: [...spots.values()].find((s) => s.side === "final") === spot ? "final" : "second" }; // prettier-ignore
  return { side: spot.side, place: placeOf(spots, spot) };
}

/** A round's name for the hall: "Upper semi-final", "Lower round 2", "Third place", "Grand final". */
function roundName({ side, place }: { side: Side; place: Place }): string {
  if (side === "third") return "Third place";
  if (side === "final") return place === "final" ? "Grand final" : "Second final";
  const words = `${side === "single" ? "" : `${side} `}${typeof place === "number" ? `round ${String(place)}` : place}`; // prettier-ignore
  return `${words[0]?.toUpperCase() ?? ""}${words.slice(1)}`;
}

/** The match's spot in the run's format, with every spot; null when the format does not know it. */
function locate(run: RunView | null, matchId: unknown) {
  const m = run?.matches.find((x) => x.id === matchId);
  const spots = run == null ? null : spotsOf(run);
  if (m === undefined || spots === null) return null;
  const group = typeof m.group === "number" ? m.group : (run?.rounds.find((r) => r.number === m.round)?.match_ids.indexOf(m.id) ?? 0); // prettier-ignore
  const spot = spots.get(key(m.round, group));
  return spot === undefined ? null : { spots, spot };
}

/**
 * Whether the match is a semi-final or later in its own bracket (a final, the third place, the
 * grand or second final), so its reveal plays the whole run (decision q3 B); null when the run's
 * format does not know the match.
 */
export function bracketLate(run: RunView | null, matchId: unknown): boolean | null {
  const at = locate(run, matchId);
  if (at === null) return null;
  return at.spot.side === "final" || at.spot.side === "third" || typeof placeOf(at.spots, at.spot) === "string"; // prettier-ignore
}

/** The match's number among its round's matches of its bracket; null when it is the only one. */
function numberOf(spots: Map<string, Spot>, spot: Spot): number | null {
  const mates = [...spots.values()].filter((s) => s.round === spot.round && s.side === spot.side);
  return mates.length > 1 ? mates.indexOf(spot) + 1 : null;
}

/**
 * A match's parts for the screens' match lists (#1606): its bracket, its place in it and its
 * number, beside the run's English `label`, or a heat's `heat`; all null for a match the run's
 * format does not know.
 */
export function matchParts(run: RunView | null, matchId: unknown) {
  // A heat's match, whose label is the format's "Heat": its side alone (#1606).
  if (run?.format?.id === "heat" && run.matches.some((m) => m.id === matchId)) return { round_side: "heat" as const, round_place: null, match_number: null }; // prettier-ignore
  const at = locate(run, matchId);
  if (at === null) return { round_side: null, round_place: null, match_number: null };
  const { side, place } = partsOf(at.spots, at.spot);
  return { round_side: side, round_place: place, match_number: numberOf(at.spots, at.spot) };
}

/**
 * The match's round and number for the hall, where its winner plays next and where its loser
 * drops ("the lower bracket", only out of a double elimination's upper bracket), in English and
 * in parts a screen words in its language (#1606); null for a match the format does not know.
 */
export function bracketSpot(run: RunView | null, matchId: unknown) {
  const at = locate(run, matchId);
  if (at === null) return null;
  const { spots, spot } = at;
  const won = next(spots, spot, "winner");
  const lost = next(spots, spot, "losers");
  // The grand final's winner goes nowhere unless the lower side won it, which the format alone
  // cannot tell: its second final is not named as the winner's next match.
  const onward = won === undefined || spot.side === "final" ? null : partsOf(spots, won);
  const to = onward === null ? null : roundName(onward);
  const own = partsOf(spots, spot);
  const number = numberOf(spots, spot);
  const drops = spot.side === "upper" && lost?.side === "lower";
  return {
    round_name: roundName(own),
    match_name: number === null ? null : `Match ${String(number)}`,
    advances_to: to === null ? null : to === "Grand final" || to === "Final" ? "the final" : to === "Semi-final" ? "the semi-final" : to.toLowerCase(), // prettier-ignore
    drops_to: drops ? "the lower bracket" : null,
    round_side: own.side,
    round_place: own.place,
    match_number: number,
    advances_side: onward?.side ?? null,
    advances_place: onward?.place ?? null,
    drops_to_lower: drops,
  };
}
