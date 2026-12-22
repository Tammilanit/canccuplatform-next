/**
 * The boxes' turns are the event's times (#1486): a box whose widget, zone and layout name no
 * turn takes `box_turn_seconds` (15 s), and the built-in layouts' hero and venue rail
 * `hero_turn_seconds` (45 s); a theme's own turns still win.
 */
import { describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import type { BuildInput } from "../src/compose/build.js";
import type { Layout } from "../src/compose/layouts.js";
import { DEFAULT_TIMES } from "../src/compose/times.js";
import type { Times } from "../src/compose/times.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const NOW = new Date("2026-01-01T12:00:00Z");

const facts = (times?: Partial<Times>): ZoneFacts => ({
  now: NOW,
  timeZone: "Europe/Helsinki",
  origin: "https://demo.example",
  eventName: "Demo Event",
  logoUrl: null,
  agenda: { current: [], next: [] },
  venue: null,
  ticker: { text: null, until: null, source: null },
  ...(times === undefined ? {} : { times: { ...DEFAULT_TIMES, ...times } }),
});

const main = { id: "main", area: { column: 1, row: 1, columns: 2, rows: 1 }, widgets: [{ widget: "clock" }], pool: false }; // prettier-ignore
const stage: Layout = {
  id: "stage",
  name: "Stage",
  aspect: "16:9",
  grid: { columns: 2, rows: 1 },
  regions: [main],
};

const input = (f: ZoneFacts, layoutId: string | null = null): BuildInput => ({
  zone: { key: "main", regions: {}, layoutId, hubQr: "always" },
  windowLayoutId: null,
  themeLayouts: [stage, { ...stage, id: "own", regions: [{ ...main, rotate_seconds: 25 }] }], // prettier-ignore
  portrait: false,
  facts: f,
});

const dwells = (f: ZoneFacts, region: string, layoutId: string | null = null) =>
  buildRegions(input(f, layoutId))
    .regions.find((r) => r.id === region)
    ?.widgets.map((w) => w.dwell_seconds);
const turns = (f: ZoneFacts, region: string) => [...new Set(dwells(f, region))];

describe("a box's turn", () => {
  it("is 15 s where nothing names one, the event's box_turn_seconds when set", () => {
    expect(dwells(facts(), "main", "stage")).toEqual([15]);
    expect(dwells(facts({ box_turn_seconds: 25 }), "main", "stage")).toEqual([25]);
  });

  it("a layout's own turn still wins", () => {
    expect(dwells(facts({ box_turn_seconds: 40 }), "main", "own")).toEqual([25]);
  });
});

describe("the built-in hero's turn", () => {
  it("is 45 s, the event's hero_turn_seconds when set, and the venue rail turns with it", () => {
    expect(turns(facts(), "venue_rail")).toEqual([45]);
    expect(turns(facts({ hero_turn_seconds: 60 }), "venue_rail")).toEqual([60]);
    // The rail keeps its own 40 s.
    expect(turns(facts({ hero_turn_seconds: 60 }), "rail")).toEqual([40]);
  });
});
