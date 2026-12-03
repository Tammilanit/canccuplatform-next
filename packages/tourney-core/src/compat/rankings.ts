// finals-core v1.0.1's `rankings` over presets.finals' bands and tables.
import { finals } from "../presets/finals.js";
import { bands, points, rate } from "../scoring.js";
import { toGames, type Format, type Match, type TeamId } from "./ladder.js";

/** One ranking delta per team of a finished season, keyed by team id. */
export function rankingDeltas(
  matches: readonly Match[],
  teamIds: readonly TeamId[],
  format?: Format,
): Record<TeamId, number> {
  const name = finals.isFinalsFormat(format) ? format : null;
  // v1 reads an unknown (or missing) format as eight, but with no "semifinal tier".
  const data = name
    ? finals.formats[name]
    : { ...finals.formats.eight, bands: finals.formats.eight.bands.slice(0, 1) };
  const table = finals.tables[name ?? "eight"];
  const deltas: Record<TeamId, number> = {};
  for (const { id, band } of bands(data, toGames(matches, data), teamIds)) {
    deltas[id as TeamId] = points(table, band);
  }
  return deltas;
}

/** Clamps a ranking to 0..100. */
export function clamp(n: number): number {
  return rate(n, 0, finals.rating);
}
