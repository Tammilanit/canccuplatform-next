// The demo zones' portrait screens in the screenshots (#966): since #923 D1 a portrait screen's
// layout takes only its own box settings, so the Weekly's portrait shots found the main zone's
// hero idling on the logo instead of counting down to the next item, and the venue rail on its
// slow turn. The zones API here keeps zones as Screen's does, merged by the fixture's saveZone.
import { describe, expect, it } from "vitest";
import { portraitLikeOwn, withQuickVenueRail } from "./stack/fixture.mjs";

type Regions = Record<string, Record<string, unknown>>;
interface Zone {
  key: string;
  regions: Regions;
  regions_by_layout: Record<string, Regions>;
}

function zonesApi(zones: Zone[]) {
  const byKey = new Map(zones.map((z) => [z.key, structuredClone(z)]));
  return {
    zone: (key: string) => byKey.get(key),
    call: (method: string, path: string, { body }: { body?: unknown } = {}) => {
      const key = path.split("/").pop() ?? "";
      const zone = byKey.get(key);
      if (zone === undefined) return Promise.resolve({ status: 404, body: { error: "not_found" } });
      if (method === "PUT") {
        // Screen refuses an entry for the zone's own layout (contracts/screen.md, Box settings).
        if ("pulse" in (body as Zone).regions_by_layout)
          return Promise.resolve({ status: 400, body: { error: "invalid_request" } });
        byKey.set(key, structuredClone(body as Zone));
      }
      return Promise.resolve({ status: 200, body: structuredClone(byKey.get(key)) });
    },
  };
}

const main = (): Zone => ({
  key: "main",
  regions: { hero: { idle: "next" } },
  regions_by_layout: {},
});
const entrance = (): Zone => ({
  key: "entrance",
  regions: { hero: { widgets: [{ widget: "checkin_qr" }], idle: "next" } },
  regions_by_layout: { dashboard: { hero: { idle: "logo" } } },
});

describe("the demo zones' portrait screens", () => {
  it("draw each zone's portrait layout with its own layout's box settings", async () => {
    const demo = zonesApi([main(), entrance()]);
    await portraitLikeOwn(demo);
    expect(demo.zone("main")?.regions_by_layout).toEqual({ pulse_portrait: main().regions });
    expect(demo.zone("entrance")?.regions_by_layout).toEqual({
      dashboard: { hero: { idle: "logo" } },
      pulse_portrait: entrance().regions,
    });
  });

  it("put each zone's settings back as they were", async () => {
    const demo = zonesApi([main(), entrance()]);
    const back = await portraitLikeOwn(demo);
    await back();
    expect(demo.zone("main")).toEqual(main());
    expect(demo.zone("entrance")).toEqual(entrance());
  });

  it("turn the venue rail quickly on the portrait layout too, then as before", async () => {
    const demo = zonesApi([main(), entrance()]);
    await portraitLikeOwn(demo);
    const during = await withQuickVenueRail(demo, () => Promise.resolve(demo.zone("main")));
    expect(during?.regions.venue_rail).toEqual({ dwell_seconds: 10 });
    expect(during?.regions_by_layout.pulse_portrait?.venue_rail).toEqual({ dwell_seconds: 10 });
    expect(demo.zone("main")?.regions_by_layout).toEqual({ pulse_portrait: main().regions });
    expect(demo.zone("main")?.regions).toEqual(main().regions);
  });
});
