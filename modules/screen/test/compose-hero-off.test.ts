/**
 * Right now (`stats`) leaves the Pulse's hero rotation (#1105): the builder never plays it there,
 * a list naming it goes on to its next item, and the Dashboard's Right now box still plays it.
 */
import { describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import type { BuildInput } from "../src/compose/build.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const NOW = new Date("2026-01-01T12:00:07Z");

function facts(over: Partial<ZoneFacts> = {}): ZoneFacts {
  return {
    now: NOW,
    timeZone: "Europe/Helsinki",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    ...over,
  };
}

function input(over: Partial<BuildInput> = {}): BuildInput {
  return {
    // The fixed hub QR card these cases were written with; `rotate` is the default since #787 D14.
    zone: { key: "main", regions: {}, layoutId: null, hubQr: "always" },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts: facts(),
    ...over,
  };
}

describe("the hero's turns", () => {
  it("never plays Right now (`stats`) in the hero; a list naming it goes on to its next item (#1105)", () => {
    const typesOf = (r: { order: number[]; widgets: { widget: string }[] } | undefined) =>
      (r?.order ?? []).map((i) => r?.widgets[i]?.widget);
    // Every source present: `skip_empty: false` keeps every item as if it had something.
    const all = { key: "main", layoutId: null, regions: { hero: { skip_empty: false } } };
    const hero = buildRegions(input({ zone: all })).regions.find((r) => r.id === "hero");
    expect(hero?.widgets.some((w) => w.widget === "stats")).toBe(true);
    expect(typesOf(hero)).not.toContain("stats");
    expect(typesOf(hero)).toContain("countdown");
    // A zone that names `stats` for the hero: the next item plays instead.
    const own = {
      key: "main",
      layoutId: null,
      regions: {
        hero: { skip_empty: false, widgets: [{ widget: "stats" }, { widget: "countdown" }] },
      },
    };
    const named = buildRegions(input({ zone: own })).regions.find((r) => r.id === "hero");
    expect(typesOf(named)).toEqual(["countdown"]);
    // With people counted, the Pulse hero still skips it, and the Dashboard's Right now box plays it.
    const counted = facts({ stats: { members: 300, online: 120, in_voice: 30 } });
    const pulse = buildRegions(input({ facts: counted })).regions.find((r) => r.id === "hero");
    expect(typesOf(pulse)).not.toContain("stats");
    const dash = { key: "main", layoutId: "dashboard", regions: {} };
    const built = buildRegions(input({ zone: dash, facts: counted })).regions;
    expect(new Set(typesOf(built.find((r) => r.id === "right_now")))).toEqual(new Set(["stats"]));
  });
});
