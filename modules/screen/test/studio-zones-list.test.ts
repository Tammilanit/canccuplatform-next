/**
 * Zones and layouts (#1706 points 6–8, drawings zones-1280 and zones-390): each zone's row with a
 * small picture drawn from its layout's own regions, the layout's name and its screens; a living
 * zone's current shape; "New zone" with a name only beside the list; and the Movement card.
 */
import { describe, expect, it } from "vitest";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import type { Layout } from "../src/compose/layouts.js";
import { translator } from "../src/studio/messages.js";
import { motionCard } from "../src/studio/motion-view.js";
import type { ViewContext } from "../src/studio/views.js";
import { zonesView } from "../src/studio/zones-list.js";
import { zone } from "./studio-zone-page.js";

const c = (rights: string[] = ["screen.zones.write"]): ViewContext => ({
  t: translator("en"),
  rights: new Set(rights),
  nowMs: Date.parse("2026-12-28T19:51:00Z"),
  timeZone: "UTC",
  startUrl: null,
});

/** A theme's own layout: a 3 × 2 grid of six boxes, as the drawing's Dashboard. */
const STAGE: Layout = {
  id: "stage",
  name: "Dashboard",
  aspect: "16:9",
  grid: { columns: 3, rows: 2 },
  regions: [0, 1, 2, 3, 4, 5].map((n) => ({
    id: `box${n}`,
    area: { column: (n % 3) + 1, row: Math.floor(n / 3) + 1, columns: 1, rows: 1 },
    widgets: [],
  })),
};
const LAYOUTS = [...BUILT_IN_LAYOUTS, STAGE];
const device = (id: string, zoneKey: string) => ({ id, name: id, zone_key: zoneKey, mirror_of: null }); // prettier-ignore
const ZONES = [
  zone({ key: "entrance", name: "Entrance", layout_id: "stage" }),
  zone({ key: "main", name: "Main hall", layout_id: "pulse" }),
  zone({ key: "lounge", name: "Lounge", layout_id: "living" }),
];
const DEVICES = [device("d1", "entrance"), device("d2", "main"), device("d3", "main")];
const view = (rights?: string[], shapes = new Map([["lounge", "busy"]])) =>
  String(
    zonesView(c(rights), {
      zones: ZONES,
      devices: DEVICES,
      layouts: LAYOUTS,
      themeLayouts: new Set(["stage"]),
      shapes,
    }),
  );
/** A zone's row: the link that names it, up to its end. */
const rowOf = (html: string, name: string) =>
  html
    .split("<a ")
    .find((part) => part.includes(`>${name}<`))
    ?.split("</a>")[0] ?? "";

describe("the zones list", () => {
  it("has a link row per zone: its layout's picture, the layout's name and its screens", () => {
    const html = view();
    const entrance = rowOf(html, "Entrance");
    expect(entrance).toContain('href="/admin/screen/zones/entrance"');
    expect(entrance).toContain("The theme&#39;s layout, Dashboard · 1 screen");
    expect(rowOf(html, "Main hall")).toContain("One big · 2 screens");
    // No key, and no "its layout:" any more.
    expect(html).not.toContain("its layout:");
  });

  it("draws the picture from the layout's own regions, a theme's layout too", () => {
    const entrance = rowOf(view(), "Entrance");
    expect(entrance).toContain('viewBox="0 0 3 2"');
    expect(entrance.match(/<rect\s/g)).toHaveLength(6);
    expect(entrance).toMatch(/<rect\s+x="2\.\d+"\s+y="1\.\d+"\s+width="0\.\d+"\s+height="0\.\d+"/);
    const pulse = BUILT_IN_LAYOUTS.find((l) => l.id === "pulse") as Layout;
    const main = rowOf(view(), "Main hall");
    expect(main).toContain(`viewBox="0 0 ${pulse.grid.columns} ${pulse.grid.rows}"`);
    expect(main.match(/<rect\s/g)).toHaveLength(pulse.regions.length);
  });

  it("shows a living zone at its current shape and says so", () => {
    const busy = BUILT_IN_LAYOUTS.find((l) => l.id === "busy") as Layout;
    const lounge = rowOf(view(), "Lounge");
    expect(lounge).toContain("Living: Busy · 0 screens");
    expect(lounge.match(/<rect\s/g)).toHaveLength(busy.regions.length);
  });

  it.each([
    ["pulse", "One big"],
    ["dashboard", "Six boxes"],
  ])("names a living zone at the %s shape and draws it", (id, name) => {
    const layout = BUILT_IN_LAYOUTS.find((l) => l.id === id) as Layout;
    const lounge = rowOf(view(undefined, new Map([["lounge", id]])), "Lounge");
    expect(lounge).toContain(`Living: ${name} · 0 screens`);
    expect(lounge.match(/<rect\s/g)).toHaveLength(layout.regions.length);
  });

  it("asks a new zone's name only, beside the list, and keeps the keys taken for the form", () => {
    const html = view();
    expect(html).toContain("lanstage-studio-zones");
    expect(html).toContain('id="lanstage-studio-zone-name"');
    expect(html).not.toContain('name="key"');
    expect(html).not.toMatch(/>Key</);
    expect(html).toContain('data-taken="entrance main lounge"');
    expect(html).toContain("Then pair its screens under Devices.");
  });

  it("asks a crew member who cannot change zones for nothing", () => {
    expect(view(["screen.devices.read"])).not.toContain("data-new-zone");
  });
});

describe("the Movement card", () => {
  const read = {
    answer: {
      motion_level: "lively",
      follow_the_day: true,
      theme_motion: "moderate",
      settings_version: 4,
      zones: [
        { key: "entrance", name: "Entrance", motion_level: null, level: "calm", phase: "build_up", next: null }, // prettier-ignore
        { key: "main", name: "Main hall", motion_level: "party", level: "calm", phase: "doors", next: { level: "lively", at: "2026-12-28T21:00:00Z" } }, // prettier-ignore
      ],
    },
    style: { spotlight: "glow_and_trace", speed: "normal", pack: "standard" },
  } as unknown as Parameters<typeof motionCard>[1];
  const html = String(motionCard(c(), read));

  it("says Movement and Save movement, as drawn", () => {
    expect(html).toContain(">Movement<");
    expect(html).toContain("Save movement");
    expect(html).toContain("Whole event");
    expect(html).toContain("As the event");
    expect(html).toContain("The effects come from the theme.");
    expect(html).toContain(">Open Theme studio<");
    expect(html).not.toMatch(/Motion\b/);
  });

  it("has two columns: the event's level, and the zones with their level now in their rows", () => {
    expect(html).toContain("lanstage-studio-motion__event");
    expect(html).toContain("lanstage-studio-motion__zones");
    const zones = html.slice(html.indexOf("lanstage-studio-motion__zones"));
    expect(zones).toMatch(/Entrance<\/label>\s*<span[^>]*>Calm right now<\/span\s*>/);
    expect(zones).toMatch(/Main hall<\/label>\s*<span[^>]*>Calm right now<\/span\s*>/);
    expect(zones).toContain('name="pin.main"');
  });
});
