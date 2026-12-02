import { champion } from "./engine.js";
import { select } from "./select.js";
import type { Format, Game, Id } from "./types.js";

/** Band to points: `ranks[0]` for band 1 (the champion), `rest` for no band or one past the table. */
export interface Table {
  ranks: readonly number[];
  rest: number;
  /** For a no-show; `rest` when left out. */
  no_show?: number;
}

/**
 * The band of each entrant: 1 the champion, then the format's bands in order (2 the other
 * finalists, 3… its tiers), null for the rest. Bands do not stack: a team takes the first one
 * it falls in.
 */
export function bands(
  format: Format,
  games: readonly Game[],
  entrant_ids: readonly Id[],
): { id: Id; band: number | null }[] {
  const ctx = { format, games, entrants: entrant_ids };
  const won = champion(format, games);
  const sets = format.bands.map((band) => new Set(band.flatMap((sel) => select(sel, ctx).flat())));
  return entrant_ids.map((id) => {
    if (won !== null && id === won) return { id, band: 1 };
    const i = sets.findIndex((s) => s.has(id));
    return { id, band: i < 0 ? null : i + 2 };
  });
}

export function points(
  table: Table,
  band: number | null,
  opts: { no_show?: boolean } = {},
): number {
  if (opts.no_show) return table.no_show ?? table.rest;
  return band === null ? table.rest : (table.ranks[band - 1] ?? table.rest);
}

/** `current + delta`, clamped to the rating's range. */
export function rate(current: number, delta: number, rating: { min: number; max: number }): number {
  return Math.min(rating.max, Math.max(rating.min, current + delta));
}
