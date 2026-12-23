/**
 * Box settings per layout (#923 D1, D2; contracts/screen.md, Box settings per layout): the zone's
 * `regions` are its own layout's, `regions_by_layout` every other layout's, and the layout a
 * screen draws takes its own settings, whichever drew it.
 */
import { describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import type { BuildInput, RegionView, ZoneSetup } from "../src/compose/build.js";
import { boxSettingsFor } from "../src/compose/box-settings.js";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import type { Layout } from "../src/compose/layouts.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { zoneFields, zoneInput } from "../src/zone-input.js";

const base = { key: "hall", name: "Hall" };
const refused = (body: Record<string, unknown>): string => {
  try {
    zoneInput({ ...base, ...body });
  } catch (e) {
    return (e as Error).message;
  }
  return "accepted";
};

describe("the zone input's settings per layout", () => {
  it("round-trips other layouts' settings, the pool and a pin", () => {
    const zone = zoneInput({
      ...base,
      layout_id: "pulse",
      regions: { rail: { pin: { widget: "leaderboard" } } },
      regions_by_layout: { dashboard: { hero: { widgets: [{ widget: "bracket" }] } } },
      pool: { exclude: ["playlist"] },
    });
    expect(zone.regions_by_layout).toEqual({
      dashboard: { hero: { widgets: [{ widget: "bracket" }] } },
    });
    expect(zone.pool).toEqual({ exclude: ["playlist"] });
    expect(zone.regions.rail?.pin).toEqual({ widget: "leaderboard" });
    expect(zoneFields(zone).regions_by_layout).toEqual(zone.regions_by_layout);
  });

  it("defaults both to empty", () => {
    const zone = zoneInput(base);
    expect(zone.regions_by_layout).toEqual({});
    expect(zone.pool).toEqual({ exclude: [] });
  });

  it("refuses an entry for the zone's own layout, null counting as living (#1496)", () => {
    expect(refused({ regions_by_layout: { living: {} } })).toMatch(/own layout/);
    expect(refused({ regions_by_layout: { pulse: {} } })).toBe("accepted");
    expect(refused({ layout_id: "split", regions_by_layout: { split: {} } })).toMatch(/own layout/);
    expect(refused({ layout_id: "split", regions_by_layout: { pulse: {} } })).toBe("accepted");
  });

  it("checks each entry as `regions` is checked, naming where", () => {
    expect(
      refused({ regions_by_layout: { dashboard: { hero: { rotation: "sideways" } } } }),
    ).toMatch(/regions_by_layout\.dashboard\.hero\.rotation/);
    expect(refused({ regions_by_layout: { "Not an id": {} } })).toMatch(/layout id/);
  });

  it("refuses more than 16 layouts", () => {
    const many = Object.fromEntries(
      Array.from({ length: 17 }, (_, i) => [`layout_${String(i)}`, {}]),
    );
    expect(refused({ regions_by_layout: many })).toMatch(/16/);
  });

  it("refuses a pool exclude that is not a pool widget, and a pin that is not one entry", () => {
    expect(refused({ pool: { exclude: ["clock"] } })).toMatch(/pool\.exclude/);
    expect(refused({ pool: { other: true } })).not.toBe("accepted");
    expect(refused({ regions: { hero: { pin: [{ widget: "photo" }] } } })).toMatch(/pin/);
  });
});

const facts: ZoneFacts = {
  now: new Date("2026-03-14T18:42:00Z"),
  timeZone: "UTC",
  origin: "https://demo.example",
  eventName: "Demo Event",
  logoUrl: null,
  agenda: { current: [], next: [] },
  venue: null,
  ticker: { text: null, until: null, source: null },
};
const layout = (id: string): Layout => BUILT_IN_LAYOUTS.find((l) => l.id === id) as Layout;

function build(zone: Partial<ZoneSetup>, over: Partial<BuildInput> = {}): RegionView[] {
  return buildRegions({
    zone: { key: "main", layoutId: null, regions: {}, hubQr: "rotate", ...zone },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts,
    ...over,
  }).regions.filter((r) => !r.id.startsWith("_"));
}

describe("which settings a drawn layout takes", () => {
  const zone: Partial<ZoneSetup> = {
    layoutId: null,
    regions: { hero: { widgets: [{ widget: "clock" }], dwell_seconds: 20 } },
    regionsByLayout: {
      dashboard: { online: { widgets: [{ widget: "clock" }] }, voice: { hidden: true } },
      pulse_portrait: { hero: { dwell_seconds: 30 } },
    },
  };

  it("the own layout reads `regions`, another its own entry, a third none", () => {
    expect(boxSettingsFor(zone as ZoneSetup, layout("pulse"), null).hero?.dwell_seconds).toBe(20);
    expect(boxSettingsFor(zone as ZoneSetup, layout("dashboard"), null).voice?.hidden).toBe(true);
    expect(boxSettingsFor(zone as ZoneSetup, layout("split"), null)).toEqual({});
  });

  it("a window on Dashboard draws Dashboard's setup, sizes and hidden boxes included", () => {
    const regions = build(zone, { windowLayoutId: "dashboard" });
    expect(regions.find((r) => r.id === "online")?.widgets.map((w) => w.widget)).toEqual(["clock"]);
    expect(regions.some((r) => r.id === "voice")).toBe(false);
  });

  it("a window on Split carries nothing over from the own layout's hero", () => {
    const hero = build(zone, { windowLayoutId: "split" }).find((r) => r.id === "hero");
    expect(hero?.widgets.map((w) => w.widget)).not.toEqual(["clock"]);
  });

  it("a null zone on a portrait screen takes pulse_portrait's own entry", () => {
    const hero = build(zone, { portrait: true }).find((r) => r.id === "hero");
    expect(hero?.widgets[0]?.dwell_seconds).toBe(30);
  });
});
