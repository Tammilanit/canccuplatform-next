/**
 * No change in the middle of a turn (#1496, plan D2): T is the hero's first turn end after every
 * leaving box's turn end; a box whose turn ends sooner keeps its widget until T.
 */
import { describe, expect, it } from "vitest";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import type { Layout } from "../src/compose/layouts.js";
import type { RegionView } from "../src/compose/region.js";
import { applyHolds, changePlan, turnAt } from "../src/compose/shape-hold.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");
const layout = (id: string) => BUILT_IN_LAYOUTS.find((l) => l.id === id) as Layout;
const region = (id: string, role: RegionView["role"], dwells: number[], area = layout("pulse").regions.find((r) => r.id === id)?.area): RegionView => ({ id, role, area: area ?? { column: 1, row: 1, columns: 1, rows: 1 }, layer: 0, rotation: "sequence", order: dwells.map((_, i) => i), cycle_started_at: new Date(T0).toISOString(), indicator: "line", idle: "logo", idle_view: null, widgets: dwells.map((d) => ({ widget: "clock", dwell_seconds: d, view: { empty: false } })), claim: null }) as unknown as RegionView; // prettier-ignore

describe("a box's turns", () => {
  it("names the widget playing and its turn's end, on the cycle from its start", () => {
    const r = region("rail", "rail", [40, 20]);
    expect(turnAt(r, T0 + 10_000)).toEqual({ index: 0, end: T0 + 40_000 });
    expect(turnAt(r, T0 + 45_000)).toEqual({ index: 1, end: T0 + 60_000 });
    expect(turnAt(r, T0 + 70_000)).toEqual({ index: 0, end: T0 + 100_000 });
    expect(turnAt(region("rail", "rail", [40]), T0)).toBeNull();
  });
});

describe("the change's plan", () => {
  it("lands at the hero's first turn end after every leaving box's, holding the sooner ones", () => {
    // One big to Six boxes: the venue rail leaves, the hero and the rail change their areas.
    const regions = [
      region("hero", "hero", [45, 45]),
      region("rail", "rail", [40, 40]),
      region("venue_rail", "rail", [100, 100]),
    ];
    const p = changePlan(regions, layout("dashboard"), T0 + 10_000);
    // The venue rail's turn ends at 100 s; the hero's turns end at 45, 90, 135 s.
    expect(p.at).toBe(T0 + 135_000);
    expect(p.holds).toEqual({ hero: 0, rail: 0, venue_rail: 0 });
  });

  it("holds no box whose area stays, and none that never turns", () => {
    const busy = layout("busy");
    const area = (id: string) => busy.regions.find((r) => r.id === id)?.area;
    const regions = [region("hero", "hero", [45, 45], area("hero")), region("rail", "rail", [40, 40], area("rail"))]; // prettier-ignore
    const p = changePlan(regions, layout("busy"), T0 + 10_000);
    expect(p).toEqual({ at: T0 + 45_000, holds: {} });
  });

  it("plays only the held widget until T, then the clock's", () => {
    const regions = [region("rail", "rail", [40, 40])];
    expect(applyHolds(regions, { rail: 1 }, T0, T0 + 5000)[0]?.order).toEqual([1]);
    expect(applyHolds(regions, { rail: 1 }, T0 + 5000, T0 + 5000)[0]?.order).toEqual([0, 1]);
  });
});
