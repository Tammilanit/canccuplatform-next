/**
 * Ambient plays the slideshow (#1613, the product owner's answer of 2026-12-25 on #1082): while a
 * slideshow is live, Ambient's big box takes turns between the clock and the slideshow, one run a
 * turn (contracts/screen.md, The slideshow's turn); with none, it shows the clock alone, as before.
 * The box stays `pool: false`, so nothing else enters it.
 */
import { describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import type { RegionView } from "../src/compose/build.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const NOW = new Date("2026-03-14T18:42:00Z");

const facts = (over: Partial<ZoneFacts> = {}): ZoneFacts => ({
  now: NOW,
  timeZone: "UTC",
  origin: "https://demo.example",
  eventName: "Demo Event",
  logoUrl: null,
  agenda: { current: [], next: [] },
  venue: null,
  ticker: { text: null, until: null, source: null },
  ...over,
});

const slideshow = {
  item: {
    kind: "image" as const,
    url: "/api/screen/files/a.png",
    slide_urls: [],
    started_at: "2026-03-14T18:09:00Z",
    offset_seconds: 0,
    duration_seconds: 10,
    muted: true,
  },
  next_item: null,
  run_seconds: 40,
};

const hero = (f: ZoneFacts): RegionView =>
  buildRegions({
    zone: { key: "main", layoutId: "ambient", regions: {}, hubQr: "always" },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts: f,
  }).regions.find((r) => r.id === "hero") as RegionView;

/** The widgets the box plays, in its order, each with its turn. */
const turns = (r: RegionView) =>
  r.order.map((i) => [r.widgets[i]?.widget, r.widgets[i]?.dwell_seconds]);

describe("Ambient's big box", () => {
  it("plays the clock alone while no slideshow is live", () => {
    expect(turns(hero(facts()))).toEqual([["clock", expect.any(Number)]]);
  });

  it("takes turns between the clock and a live slideshow, one run a turn", () => {
    // The Director's rank puts the slideshow first; each comes once a cycle.
    expect(turns(hero(facts({ playlist: slideshow })))).toEqual([
      ["playlist", 40],
      ["clock", 45],
    ]);
  });

  it("keeps its own list: nothing from the zone's pool enters it", () => {
    const widgets = hero(facts({ playlist: slideshow })).widgets.map((w) => w.widget);
    expect(widgets).toEqual(["clock", "playlist"]);
  });
});
