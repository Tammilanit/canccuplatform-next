// Single and double elimination as data. The bracket is laid out on a power of two with
// phantom entrants for the byes; a match against a phantom is no match, its real side goes
// on. Each real match then plays in the earliest round its teams are known, so a round holds
// winners' and losers' bracket matches side by side and a bye costs no round of waiting.
import type { Format, Round, Selection, Series } from "../types.js";

type Src = { seed: number } | { win: number } | { lose: number } | null;

interface Match {
  a: Src;
  b: Src;
  round: number;
  group: number;
}

class Bracket {
  readonly matches: Match[] = [];

  roundOf(src: Src): number {
    if (src === null || "seed" in src) return 0;
    const m = this.matches["win" in src ? src.win : src.lose];
    return m?.round ?? 0;
  }

  /** A match between two sides, or the real side alone when the other is a phantom. */
  play(a: Src, b: Src): { winner: Src; loser: Src; match: number | null } {
    if (a === null) return { winner: b, loser: null, match: null };
    if (b === null) return { winner: a, loser: null, match: null };
    const round = 1 + Math.max(this.roundOf(a), this.roundOf(b));
    const match = this.matches.length;
    this.matches.push({ a, b, round, group: -1 });
    return { winner: { win: match }, loser: { lose: match }, match };
  }

  /** Numbers each round's matches in the order they were made: group 0 is the first. */
  number(): void {
    const next = new Map<number, number>();
    for (const m of this.matches) {
      m.group = next.get(m.round) ?? 0;
      next.set(m.round, m.group + 1);
    }
  }

  sel(src: Src): Selection {
    if (src === null) throw new Error("A phantom never reaches a match");
    if ("seed" in src) return { from: "entrants", seed: src.seed };
    const m = this.matches["win" in src ? src.win : src.lose] as Match;
    return { from: "win" in src ? "winner" : "losers", round: m.round, group: m.group };
  }

  teams(match: number): Selection {
    const m = this.matches[match] as Match;
    return { from: "teams", round: m.round, group: m.group };
  }

  rounds(series: (last: boolean) => Series | undefined, name: (round: number) => string): Round[] {
    const count = Math.max(0, ...this.matches.map((m) => m.round));
    return Array.from({ length: count }, (_, i) => {
      const groups = this.matches
        .filter((m) => m.round === i + 1)
        .map((m) => [this.sel(m.a), this.sel(m.b)]);
      const s = series(i + 1 === count);
      return {
        name: name(i + 1),
        arrange: "keep",
        advance: 1,
        groups,
        ...(s ? { series: s } : {}),
      };
    });
  }
}

/** Standard seeding: 1 meets the last seed, and seeds 1 and 2 can only meet in the final. */
function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

/** The winners' bracket: its champion side and each level's losers (null for phantoms). */
function winners(bracket: Bracket, entrants: number) {
  let size = 1;
  while (size < entrants) size *= 2;
  let slots: Src[] = seedOrder(size).map((seed) => (seed <= entrants ? { seed } : null));
  const losers: Src[][] = [];
  const levels: (number | null)[][] = [];
  while (slots.length > 1) {
    const next: Src[] = [];
    const lost: Src[] = [];
    const played: (number | null)[] = [];
    for (let i = 0; i < slots.length; i += 2) {
      const r = bracket.play(slots[i] ?? null, slots[i + 1] ?? null);
      next.push(r.winner);
      lost.push(r.loser);
      played.push(r.match);
    }
    slots = next;
    losers.push(lost);
    levels.push(played);
  }
  return { champion: slots[0] ?? null, losers, levels };
}

export interface BracketOptions {
  series: Series | undefined;
  final: Series | undefined;
}

export function singleElimination(
  entrants: number,
  opts: BracketOptions & { third_place: boolean },
): Format {
  const bracket = new Bracket();
  const wb = winners(bracket, entrants);
  const final = wb.levels.at(-1)?.[0] ?? null;
  const semis = (wb.levels.at(-2) ?? []).filter((m): m is number => m !== null);
  // A third-place match needs two real semi-finals, so at least 4 entrants. It is played in a
  // round of its own just before the final, so it keeps the per-match best of and the final
  // stays the last round.
  const third =
    opts.third_place && semis.length === 2 && final !== null
      ? bracket.play({ lose: semis[0] as number }, { lose: semis[1] as number }).match
      : null;
  if (third !== null) (bracket.matches[final as number] as Match).round += 1;
  bracket.number();
  const thirdRound = third === null ? null : (bracket.matches[third] as Match).round;
  const rounds = bracket.rounds(
    (last) => (last ? opts.final : opts.series),
    (r) =>
      r === Math.max(...bracket.matches.map((m) => m.round))
        ? "Final"
        : r === thirdRound
          ? "Third place"
          : `Round ${r}`,
  );
  const bands: Selection[][] = final === null ? [] : [[bracket.teams(final)]];
  if (third !== null) {
    const m = bracket.matches[third] as Match;
    bands.push([{ from: "winner", round: m.round, group: m.group }], [bracket.teams(third)]);
  } else if (semis.length) {
    bands.push(semis.map((s) => bracket.teams(s)));
  }
  return {
    id: "single_elimination",
    name: "Single elimination",
    entrants,
    teams_per_match: { min: 2, max: 2 },
    rounds,
    bands,
  };
}

export function doubleElimination(
  entrants: number,
  opts: BracketOptions & { reset: boolean },
): Format {
  const bracket = new Bracket();
  const wb = winners(bracket, entrants);
  const pairUp = (list: Src[]): Src[] => {
    const out: Src[] = [];
    for (let i = 0; i < list.length; i += 2) {
      out.push(
        i + 1 < list.length
          ? bracket.play(list[i] ?? null, list[i + 1] ?? null).winner
          : (list[i] ?? null),
      );
    }
    return out;
  };
  const lb: { final: number | null } = { final: null };
  let alive: Src[] = [];
  wb.losers.forEach((incoming, level) => {
    if (level === 0) {
      alive = pairUp(incoming);
      return;
    }
    // Every other level drops its losers in reverse, so a team rarely meets the one it just
    // lost to in the winners' bracket.
    const drop = level % 2 === 1 ? [...incoming].reverse() : incoming;
    alive = alive.map((s, i) => {
      const r = bracket.play(s, drop[i] ?? null);
      if (r.match !== null) lb.final = r.match;
      return r.winner;
    });
    if (level < wb.losers.length - 1) alive = pairUp(alive);
  });
  const grand = bracket.play(wb.champion, alive[0] ?? null).match as number;
  bracket.number();
  const g = bracket.matches[grand] as Match;
  const rounds = bracket.rounds(
    (last) => (last ? opts.final : opts.series),
    (r) => (r === g.round ? "Grand final" : `Round ${r}`),
  );
  if (opts.reset) {
    const from = { round: g.round, group: g.group };
    rounds.push({
      name: "Second final",
      arrange: "keep",
      advance: 1,
      reset: true,
      // The winners' bracket side first, as in the grand final.
      groups: [
        [
          { from: "losers", ...from },
          { from: "winner", ...from },
        ],
      ],
      ...(opts.final ? { series: opts.final } : {}),
    });
  }
  const bands: Selection[][] = [[bracket.teams(grand)]];
  if (lb.final !== null) bands.push([bracket.teams(lb.final)]);
  return {
    id: "double_elimination",
    name: "Double elimination",
    entrants,
    teams_per_match: { min: 2, max: 2 },
    rounds,
    bands,
  };
}
