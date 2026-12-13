/**
 * Generated zones for the waiting boxes' property tests (#1154): a seeded random source, so a
 * failing case is printed with its seed and runs again the same, and zones tiled at random, as a
 * zone's own box sizes may tile any layout's grid (contracts/screen.md, Box sizes and hidden boxes).
 */
import type { Area, LayoutRegion } from "../src/compose/layouts.js";

export type Random = () => number;

/** mulberry32: small, and the same sequence for the same seed on every machine. */
export function random(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = <T>(rnd: Random, from: readonly T[]): T =>
  from[Math.floor(rnd() * from.length)] as T;

export function shuffle<T>(rnd: Random, list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** Each item kept with a chance of one half. */
export const subset = <T>(rnd: Random, list: readonly T[]): T[] => list.filter(() => rnd() < 0.5);

/** Every subset of `list`, for the built-ins' few boxes: all of them, not a sample. */
export function subsets<T>(list: readonly T[]): T[][] {
  return Array.from({ length: 2 ** list.length }, (_, mask) =>
    list.filter((_, i) => (mask >> i) & 1),
  );
}

/** The area cut in two at a random column or row, or null when it is one cell each way. */
function cut(rnd: Random, a: Area): [Area, Area] | null {
  const across = a.columns > 1 && (a.rows === 1 || rnd() < 0.5);
  if (!across && a.rows === 1) return null;
  if (across) {
    const left = 1 + Math.floor(rnd() * (a.columns - 1));
    return [
      { ...a, columns: left },
      { ...a, column: a.column + left, columns: a.columns - left },
    ];
  }
  const top = 1 + Math.floor(rnd() * (a.rows - 1));
  return [
    { ...a, rows: top },
    { ...a, row: a.row + top, rows: a.rows - top },
  ];
}

/**
 * A grid tiled by cuts into 2 to 9 boxes on layer 0, sometimes with a strip on layer 1 over its
 * last row, as the built-ins' ticker; each box is a run of show (`agenda_now`) one time in four,
 * the coming hours (`agenda_timeline`) one time in ten, else statistics.
 */
export function tiling(rnd: Random, grid: { columns: number; rows: number }): LayoutRegion[] {
  let areas: Area[] = [{ column: 1, row: 1, columns: grid.columns, rows: grid.rows }];
  const boxes = 2 + Math.floor(rnd() * 8);
  while (areas.length < boxes) {
    const at = Math.floor(rnd() * areas.length);
    const halves = cut(rnd, areas[at] as Area);
    if (halves === null) continue;
    areas = [...areas.slice(0, at), ...halves, ...areas.slice(at + 1)];
  }
  const regions: LayoutRegion[] = areas.map((area, i) => ({
    id: `b${String(i)}`,
    area,
    widgets: [{ widget: widgetFor(rnd()) }],
  }));
  if (rnd() < 0.3) {
    const strip = { column: 1, row: grid.rows, columns: grid.columns, rows: 1 };
    regions.push({ id: "strip", area: strip, layer: 1, widgets: [{ widget: "ticker" }] });
  }
  return regions;
}

const widgetFor = (x: number): string =>
  x < 0.25 ? "agenda_now" : x < 0.35 ? "agenda_timeline" : "stats";

/** Whether `outer` holds every cell of `inner`. */
export const covers = (outer: Area, inner: Area): boolean =>
  outer.column <= inner.column &&
  outer.row <= inner.row &&
  outer.column + outer.columns >= inner.column + inner.columns &&
  outer.row + outer.rows >= inner.row + inner.rows;

/** `a` mirrored in `grid` top to bottom (`rows`) or left to right (`columns`). */
export const mirrored = (
  a: Area,
  grid: { columns: number; rows: number },
  axis: "rows" | "columns",
): Area =>
  axis === "rows"
    ? { ...a, row: grid.rows - a.row - a.rows + 2 }
    : { ...a, column: grid.columns - a.column - a.columns + 2 };
