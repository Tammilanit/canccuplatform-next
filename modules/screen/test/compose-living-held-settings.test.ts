/**
 * A living zone under a schedule window's or a scene's hold (#1496; contracts/screen.md, The living
 * layout): the held layout plays its own `regions_by_layout` entry, as on main, and the zone's own
 * `regions` play again once the living rule chooses the layout.
 */
import { describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import type { BuildInput } from "../src/compose/build.js";
import { entriesOf } from "../src/compose/content.js";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import type { Layout } from "../src/compose/layouts.js";

const facts = { now: new Date("2026-03-14T18:10:00Z"), timeZone: "UTC", origin: "https://demo.example", eventName: "Demo Event", logoUrl: null, agenda: { current: [], next: [] }, venue: null, ticker: { text: null, until: null, source: null } } as never; // prettier-ignore
const CLOCK = { pin: { widget: "clock" } };
const zone = {
  key: "main",
  layoutId: "living",
  regions: { hero: { dwell_seconds: 33 } },
  regionsByLayout: {
    pulse: { rail: CLOCK },
    busy: { voice: { widgets: [{ widget: "clock" }] } },
  },
};
const build = (over: Partial<BuildInput>) =>
  buildRegions({ zone, windowLayoutId: null, themeLayouts: [], portrait: false, facts, shapeId: "quiet", ...over }); // prettier-ignore
const box = (b: ReturnType<typeof build>, id: string) => b.regions.find((r) => r.id === id);
const played = (b: ReturnType<typeof build>, id: string) => box(b, id)?.widgets.map((w) => w.widget); // prettier-ignore

describe("a living zone held by a window or a scene", () => {
  it("draws a window's Pulse with Pulse's own pin, not the living settings", () => {
    const held = build({ windowLayoutId: "pulse" });
    expect(held.layout.id).toBe("pulse");
    expect(played(held, "rail")).toEqual(["clock"]);
    expect(box(held, "hero")?.widgets[0]?.dwell_seconds).not.toBe(33);
  });

  it("draws a scene's Busy with Busy's own entry", () => {
    const held = build({ sceneLayoutId: "busy" });
    expect(held.layout.id).toBe("busy");
    expect(played(held, "voice")).toEqual(["clock"]);
  });

  it("keeps a window's hand-set boxes on a portrait screen", () => {
    const held = build({ windowLayoutId: "pulse", portrait: true, shapeId: "quiet" });
    expect(held.layout.id).toBe("pulse");
    expect(played(held, "rail")).toEqual(["clock"]);
  });

  it("plays the zone's own `regions` again once the window ends", () => {
    for (const portrait of [false, true]) {
      const after = build({ shapeId: "big", portrait });
      expect(after.layout.id).toBe(portrait ? "pulse_portrait" : "pulse");
      const hero = box(after, "hero")?.widgets ?? [];
      expect(hero.length).toBeGreaterThan(0);
      expect(hero.every((w) => w.dwell_seconds === 33)).toBe(true);
      expect(played(after, "rail") ?? []).not.toEqual(["clock"]);
    }
  });

  it("reads the sources of the boxes it draws: the held layout's entry under a hold", () => {
    const pulse = BUILT_IN_LAYOUTS.find((l) => l.id === "pulse") as Layout;
    const album = { widget: "photo", props: { album: "held" } };
    const row = { layout_id: "living", regions: {}, regions_by_layout: { pulse: { hero: { widgets: [album] } } } }; // prettier-ignore
    const held = (by: string | null) => entriesOf([{ layout: pulse }], row, by);
    expect(held("pulse")).toContainEqual(album);
    expect(held("living")).not.toContainEqual(album);
  });
});
