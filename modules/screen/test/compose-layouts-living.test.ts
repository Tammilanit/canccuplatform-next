/**
 * The living layout's shapes as built-in layouts (#1496, plan Task 3): One big (`pulse`), Busy,
 * Six boxes (`dashboard`) and Quiet, each with a 9:16 variant; `living` names the rule, not a grid.
 */
import { describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import { BUILT_IN_LAYOUTS, chooseLayout, themeLayouts } from "../src/compose/layouts.js";
import type { Layout } from "../src/compose/layouts.js";
import { LIVING, SHAPES } from "../src/compose/layouts-living.js";

const areas = (id: string) =>
  Object.fromEntries(
    (BUILT_IN_LAYOUTS.find((l) => l.id === id)?.regions ?? []).map((r) => [
      r.id,
      [r.area.column, r.area.row, r.area.columns, r.area.rows],
    ]),
  );
const HEAD = { header: [1, 1, 12, 1], ticker: [1, 12, 12, 1] };
const SIDE_HEAD = { header: [1, 1, 6, 2], ticker: [1, 16, 6, 1] };

describe("the shapes", () => {
  it("are the plan's boxes on 16:9", () => {
    expect(areas("busy")).toEqual({ ...HEAD, hero: [1, 2, 8, 6], rail: [9, 2, 4, 6], online: [1, 8, 4, 4], voice: [5, 8, 4, 4], top_games: [9, 8, 4, 4] }); // prettier-ignore
    expect(areas("quiet")).toEqual({ ...HEAD, hero: [1, 2, 7, 10], right_now: [8, 2, 5, 5], rail: [8, 7, 5, 5] }); // prettier-ignore
  });

  it("are the plan's boxes on 9:16", () => {
    expect(areas("busy_portrait")).toEqual({ ...SIDE_HEAD, hero: [1, 3, 6, 5], rail: [1, 8, 6, 3], voice: [1, 11, 6, 3], right_now: [1, 14, 6, 2] }); // prettier-ignore
    expect(areas("dashboard_portrait")).toEqual({ ...SIDE_HEAD, hero: [1, 3, 6, 4], online: [1, 7, 3, 3], voice: [4, 7, 3, 3], top_games: [1, 10, 3, 3], right_now: [4, 10, 3, 3], rail: [1, 13, 6, 3] }); // prettier-ignore
    expect(areas("quiet_portrait")).toEqual({ ...SIDE_HEAD, hero: [1, 3, 6, 7], right_now: [1, 10, 6, 3], rail: [1, 13, 6, 3] }); // prettier-ignore
    for (const id of ["busy_portrait", "dashboard_portrait", "quiet_portrait"]) {
      const l = BUILT_IN_LAYOUTS.find((x) => x.id === id);
      expect(l).toMatchObject({ aspect: "9:16", grid: { columns: 6, rows: 16 } });
    }
  });

  it("give each box the picks of the box with its id today", () => {
    const picks = (id: string, region: string) =>
      BUILT_IN_LAYOUTS.find((l) => l.id === id)?.regions.find((r) => r.id === region)?.widgets.map((w) => w.widget); // prettier-ignore
    expect(picks("busy", "hero")).toEqual(picks("pulse", "hero"));
    expect(picks("busy", "voice")).toEqual(["voice_rooms"]);
    expect(picks("quiet", "right_now")).toEqual(["stats"]);
    expect(picks("dashboard_portrait", "online")).toEqual(["activity_graph"]);
  });

  it("name a layout for each shape and orientation", () => {
    expect(SHAPES).toEqual({
      big: { landscape: "pulse", portrait: "pulse_portrait" },
      busy: { landscape: "busy", portrait: "busy_portrait" },
      six: { landscape: "dashboard", portrait: "dashboard_portrait" },
      quiet: { landscape: "quiet", portrait: "quiet_portrait" },
    });
    expect(LIVING).toBe("living");
  });
});

describe("choosing a living zone's layout", () => {
  const choose = (o: Partial<Parameters<typeof chooseLayout>[0]>) =>
    chooseLayout({ windowLayoutId: null, zoneLayoutId: LIVING, themeLayouts: [], portrait: false, ...o }).id; // prettier-ignore

  it("draws the shape's layout for the screen's orientation", () => {
    expect(choose({ shapeId: "busy" })).toBe("busy");
    expect(choose({ shapeId: "busy", portrait: true })).toBe("busy_portrait");
    expect(choose({ shapeId: "six", portrait: true })).toBe("dashboard_portrait");
  });

  it("falls back to One big with no shape, as null did", () => {
    expect(choose({})).toBe("pulse");
    expect(choose({ portrait: true })).toBe("pulse_portrait");
  });

  it("keeps a window's or a scene's hold over the shape", () => {
    expect(choose({ shapeId: "busy", windowLayoutId: "hero" })).toBe("hero");
    expect(choose({ shapeId: "busy", sceneLayoutId: "ambient" })).toBe("ambient");
  });

  it("plays a theme's grid for a shape, and never a theme layout named living", () => {
    const grid = (id: string): Layout => ({ id, name: id, aspect: "16:9", grid: { columns: 12, rows: 12 }, regions: [{ id: "hero", area: { column: 1, row: 1, columns: 12, rows: 12 }, widgets: [{ widget: "clock" }] }] }); // prettier-ignore
    const theme = themeLayouts([grid("busy"), grid("living")]);
    expect(theme.map((l) => l.id)).toEqual(["busy"]);
    expect(choose({ shapeId: "busy", themeLayouts: theme })).toBe("busy");
    expect(chooseLayout({ windowLayoutId: null, zoneLayoutId: LIVING, themeLayouts: theme, portrait: false, shapeId: "busy" }).regions).toHaveLength(1); // prettier-ignore
  });
});

describe("a held shape on a portrait screen", () => {
  it("draws the shape's own 9:16 variant, unless a theme replaces the shape", () => {
    const pick = (zoneLayoutId: string, themeLayouts: Layout[] = []) => chooseLayout({ windowLayoutId: null, zoneLayoutId, themeLayouts, portrait: true }).id; // prettier-ignore
    expect(pick("pulse")).toBe("pulse_portrait");
    expect(pick("busy")).toBe("busy_portrait");
    expect(pick("dashboard")).toBe("dashboard_portrait");
    expect(pick("split")).toBe("split");
    const theme = themeLayouts([{ id: "busy", name: "b", aspect: "16:9", grid: { columns: 12, rows: 12 }, regions: [{ id: "hero", area: { column: 1, row: 1, columns: 12, rows: 12 }, widgets: [] }] }]); // prettier-ignore
    expect(pick("busy", theme)).toBe("busy");
  });
});

describe("a held layout with hand-set boxes on a portrait screen (U3 A)", () => {
  const facts = { now: new Date("2026-03-14T18:10:00Z"), timeZone: "UTC", origin: "https://demo.example", eventName: "Demo Event", logoUrl: null, agenda: { current: [], next: [] }, venue: null, ticker: { text: null, until: null, source: null } } as never; // prettier-ignore
  type Settings = Record<string, Record<string, unknown>>;
  const build = (layoutId: string | null, regions: Settings, portrait = true, regionsByLayout: Record<string, Settings> = {}) =>
    buildRegions({ zone: { key: "main", layoutId, regions, regionsByLayout }, windowLayoutId: null, themeLayouts: [], portrait, facts }); // prettier-ignore

  it("keeps the layout's own grid and its boxes until the crew lets go, as a landscape screen does", () => {
    const hand = { hero: { area: { column: 1, row: 2, columns: 6, rows: 5 } }, rail: { widgets: [{ widget: "clock" }] } }; // prettier-ignore
    const held = build("dashboard", hand);
    expect(held.layout.id).toBe("dashboard");
    expect(held.regions).toEqual(build("dashboard", hand, false).regions);
    expect(held.regions.find((r) => r.id === "rail")?.widgets.map((w) => w.widget)).toEqual(["clock"]); // prettier-ignore
  });

  it("keeps a held Pulse's grid and its hand-set boxes, as main drew an explicit `pulse`", () => {
    const pinned = { rail: { pin: { widget: "clock" } } };
    const held = build("pulse", pinned);
    expect(held.layout.id).toBe("pulse");
    expect(held.regions).toEqual(build("pulse", pinned, false).regions);
  });

  it("draws Pulse on its side for a zone saved without a layout, whatever its boxes", () => {
    expect(build(null, { rail: { pin: { widget: "clock" } } }).layout.id).toBe("pulse_portrait");
  });

  it("draws the 9:16 variant when no box is set by hand", () => {
    expect(build("dashboard", { hero: { dwell_seconds: 30 } }).layout.id).toBe(
      "dashboard_portrait",
    );
    expect(build("pulse", {}).layout.id).toBe("pulse_portrait");
  });

  it("draws the 9:16 variant with the zone's own settings for it, hand-set boxes or not", () => {
    const qr = { hero: { widgets: [{ widget: "checkin_qr" }] } };
    expect(build("dashboard", qr).layout.id).toBe("dashboard");
    const side = build("dashboard", qr, true, { dashboard_portrait: qr });
    expect(side.layout.id).toBe("dashboard_portrait");
    expect(side.regions.find((r) => r.id === "hero")?.widgets.map((w) => w.widget)).toEqual(["checkin_qr"]); // prettier-ignore
  });
});
