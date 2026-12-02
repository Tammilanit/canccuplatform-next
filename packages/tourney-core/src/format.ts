import { TourneyError } from "./error.js";
import type { Format, Round, Selection } from "./types.js";

/** What check_format knows of a round before it is played: its group sizes. */
interface Shape {
  info: Round;
  sizes: number[];
}

const bad = (message: string): never => {
  throw new TourneyError("bad_format", message);
};
const isCount = (n: unknown, min: number): boolean =>
  typeof n === "number" && Number.isInteger(n) && n >= min;

/** How many teams a selection yields, from the shapes of the rounds before `round`. */
function count(sel: Selection, round: number, format: Format, shapes: Shape[], where: string) {
  if (sel.from === "entrants") {
    if (sel.seed === undefined) return format.entrants;
    if (!isCount(sel.seed, 1) || sel.seed > format.entrants) bad(`${where}: no seed ${sel.seed}`);
    return 1;
  }
  const source = shapes[sel.round - 1];
  if (!isCount(sel.round, 1) || sel.round >= round || !source) {
    return bad(`${where}: round ${sel.round} is not played before it`);
  }
  if (sel.group !== undefined && (!isCount(sel.group, 0) || sel.group >= source.sizes.length)) {
    bad(`${where}: round ${sel.round} has no group ${sel.group}`);
  }
  const sizes = sel.group === undefined ? source.sizes : [source.sizes[sel.group] ?? 0];
  const { advance, series } = source.info;
  const sum = (per: (size: number) => number) => sizes.reduce((a, s) => a + per(s), 0);
  switch (sel.from) {
    case "winner":
      return sizes.length;
    case "losers":
      return sum((s) => s - (series ? 1 : advance));
    case "places": {
      const first = sel.first ?? 1;
      const last = sel.last ?? advance;
      if (series) bad(`${where}: a series records no places; select its winner`);
      if (!isCount(first, 1) || !isCount(last, first) || last > advance) {
        bad(`${where}: round ${sel.round} records places 1..${advance}`);
      }
      return sizes.length * (last - first + 1);
    }
    default:
      return bad(`${where}: ${sel.from} is for bands only`);
  }
}

/**
 * Validates a format: selections point back to earlier rounds, groups fit `teams_per_match`,
 * a series sits only on rounds whose groups are fixed in advance and can always end with a
 * winner, and the counts add up. Throws TourneyError `bad_format`.
 */
export function check_format(format: Format): void {
  const { min, max } = format.teams_per_match;
  if (!isCount(format.entrants, 2)) bad("A format needs at least 2 entrants");
  if (!isCount(min, 2) || !isCount(max, min)) bad("teams_per_match needs 2 <= min <= max");
  if (format.rounds.length === 0) bad("A format needs a round");
  const shapes: Shape[] = [];
  format.rounds.forEach((info, i) => {
    const round = i + 1;
    const where = `Round ${round} (${info.name})`;
    let sizes: number[];
    if (info.groups) {
      if (info.pool) bad(`${where}: give pool or groups, not both`);
      if (info.arrange !== "keep") bad(`${where}: explicit groups keep their order`);
      sizes = info.groups.map((g, k) =>
        g.reduce((a, sel) => a + count(sel, round, format, shapes, `${where}, group ${k}`), 0),
      );
    } else {
      const size = info.size ?? 0;
      const total = (info.pool ?? []).reduce(
        (a, sel) => a + count(sel, round, format, shapes, where),
        0,
      );
      if (!isCount(size, 2) || total === 0 || total % size !== 0) {
        bad(`${where}: ${total} teams do not split into groups of ${size}`);
      }
      sizes = Array.from({ length: total / size }, () => size);
      if (info.arrange === "shuffle_no_repeat" && sizes.length < 2) {
        bad(`${where}: shuffle_no_repeat needs two groups or more`);
      }
      if (info.series && sizes.length > 1) bad(`${where}: a series needs groups fixed in advance`);
    }
    if (sizes.length === 0) bad(`${where}: no groups`);
    for (const s of sizes) {
      if (s < min || s > max) bad(`${where}: a group of ${s} is outside ${min}..${max}`);
    }
    if (!isCount(info.advance, 1) || info.advance > Math.min(...sizes)) {
      bad(`${where}: cannot record ${info.advance} placement(s)`);
    }
    if (info.series) {
      const { first_to, max_games } = info.series;
      if (!isCount(first_to, 1)) bad(`${where}: first_to must be 1 or more`);
      // Pigeonhole: with this many games some team has first_to wins, so a series always ends.
      const needed = (first_to - 1) * Math.max(...sizes) + 1;
      if (max_games !== undefined && (!isCount(max_games, 1) || max_games < needed)) {
        bad(`${where}: ${max_games} games may end without a winner; ${needed} always do`);
      }
    }
    if (info.reset) {
      const before = shapes[i - 1];
      const one = (s: number[] | undefined) => s?.length === 1 && s[0] === 2;
      if (round !== format.rounds.length || !one(before?.sizes) || !one(sizes)) {
        bad(`${where}: a reset is the last round, after a one-game final of two`);
      }
    }
    shapes.push({ info, sizes });
  });
  format.bands.forEach((band, b) => {
    for (const sel of band) {
      if (sel.from === "entrants") continue;
      const source = shapes[sel.round - 1];
      if (!source) bad(`Band ${b + 2}: no round ${sel.round}`);
      else if (sel.group !== undefined && sel.group >= source.sizes.length) {
        bad(`Band ${b + 2}: round ${sel.round} has no group ${sel.group}`);
      }
    }
  });
}
