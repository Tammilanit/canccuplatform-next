/**
 * Finals in the pool (#1730; decision 0037, point 6): between its news it stays small, so it
 * never takes the hero (Studio's "Main spot"), and the evening tournament's hype does not make it
 * play more often. Where the hero is the only box it fits, the tag beside the clock is enough.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import type { RegionView } from "../src/compose/build.js";
import { finalsModel } from "../src/compose/finals.js";
import type { FinalsRead } from "../src/compose/finals.js";
import { weightOf } from "../src/compose/pool-weights.js";
import type { WeightInputs } from "../src/compose/pool-weights.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("fixtures/finals-formats.json", import.meta.url), "utf8"),
) as { stages: Record<string, FinalsRead> };

const NOW = Date.parse("2027-01-02T18:00:00Z");
const season = () => {
  const r = structuredClone(FIXTURE.stages.live3 as FinalsRead);
  return finalsModel({ ...r, last_activity_at: new Date(NOW - 60_000).toISOString() }, NOW);
};

const inputs = (over: Partial<WeightInputs> = {}): WeightInputs => ({
  now: new Date(NOW),
  hypePhase: null,
  phase: "peak",
  nextStarts: [],
  closes: [],
  home: [],
  exclude: [],
  ...over,
});
const weigh = (over: Partial<WeightInputs>) => weightOf("finals", "finals", inputs(over));

describe("Finals' weight", () => {
  it("is 0 in the hero, whatever the hype", () => {
    for (const hypePhase of [null, "quiet", "building", "live", "after"])
      expect(weigh({ hypePhase, hero: true })).toBe(0);
    expect(weigh({ hero: true, home: ["finals"] })).toBe(0);
  });

  it("keeps its normal weight while the evening tournament's hype builds and is live", () => {
    for (const hypePhase of [null, "quiet", "building", "live", "after"]) {
      expect(weigh({ hypePhase })).toBe(1);
      expect(weigh({ hypePhase, home: ["finals"] })).toBe(2);
    }
    // The tournament's own widgets still rise with it.
    expect(weightOf("bracket", "bracket", inputs({ hypePhase: "live" }))).toBe(3);
  });
});

const facts = (): ZoneFacts =>
  ({
    now: new Date(NOW),
    timeZone: "UTC",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    stats: { members: 300, online: 120, in_voice: 30 },
    finals: season(),
  }) as ZoneFacts;

function played(layoutId: string, hypePhase: string | null): Record<string, (string | undefined)[]> {
  const regions = buildRegions({
    zone: { key: "main", layoutId, regions: {}, hubQr: "rotate" },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts: facts(),
    hypePhase,
  }).regions.filter((r: RegionView) => !r.id.startsWith("_"));
  return Object.fromEntries(regions.map((r) => [r.id, r.order.map((i) => r.widgets[i]?.widget)]));
}

describe("Finals in a layout's turns, a season on", () => {
  it("never plays in the hero of Hero, One big or Split", () => {
    for (const layout of ["hero", "pulse", "split"])
      for (const hype of [null, "building", "live"])
        expect(played(layout, hype).hero, `${layout} ${String(hype)}`).not.toContain("finals");
  });

  it("plays in One big's rail and in a Six boxes box", () => {
    expect(played("pulse", null).rail).toContain("finals");
    const dashboard = played("dashboard", null);
    const boxes = Object.entries(dashboard).filter(([id]) => id !== "hero");
    expect(boxes.some(([, turns]) => turns.includes("finals"))).toBe(true);
  });
});
