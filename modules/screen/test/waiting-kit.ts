/** The composed boxes of a zone with waiting boxes, for the waiting and hand-over tests. */
import { buildRegions } from "../src/compose/build.js";
import type { BuildInput, RegionView, ZoneSetup } from "../src/compose/build.js";
import type { Area, LayoutRegion } from "../src/compose/layouts.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

export const facts: ZoneFacts = {
  now: new Date("2026-03-14T18:42:00Z"),
  timeZone: "UTC",
  origin: "https://demo.example",
  eventName: "Demo Event",
  logoUrl: "https://demo.example/logo.svg",
  agenda: { current: [], next: [] },
  venue: null,
  ticker: { text: null, until: null, source: null },
};

export const at = (column: number, row: number, columns: number, rows: number): Area => ({
  column,
  row,
  columns,
  rows,
});

export function build(zone: Partial<ZoneSetup> = {}, over: Partial<BuildInput> = {}): RegionView[] {
  return buildRegions({
    zone: { key: "main", layoutId: "dashboard", regions: {}, ...zone },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts,
    ...over,
  }).regions.filter((r) => !r.id.startsWith("_"));
}
export const areas = (regions: RegionView[]) =>
  Object.fromEntries(regions.map((r) => [r.id, r.area]));
/** Pairs of boxes on one layer that share a cell. */
export function overlapping(
  regions: readonly Pick<LayoutRegion, "id" | "area" | "layer">[],
): string[] {
  const out: string[] = [];
  const apart = (a: Area, b: Area) =>
    a.column + a.columns <= b.column ||
    b.column + b.columns <= a.column ||
    a.row + a.rows <= b.row ||
    b.row + b.rows <= a.row;
  regions.forEach((a, i) => {
    for (const b of regions.slice(i + 1))
      if ((a.layer ?? 0) === (b.layer ?? 0) && !apart(a.area, b.area)) out.push(`${a.id}/${b.id}`);
  });
  return out;
}
export const box = (id: string, area: Area, layer?: number): LayoutRegion => ({
  id,
  area,
  widgets: [],
  ...(layer === undefined ? {} : { layer }),
});
