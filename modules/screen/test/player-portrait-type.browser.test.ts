/// <reference lib="dom" />
/**
 * Portrait reads from across the room like landscape (#984), in Chromium, on landscape's type
 * scale (#1030): its taller ticker band takes a step larger, its header draws as landscape's, and
 * a box below the hero draws each widget at least as large as landscape's box does and never cuts,
 * hides or crowds out what it drew. 4K is the same screen at twice the pixels.
 */
import { afterAll, describe, expect, it } from "vitest";
import { bands, browser, drawn, HD, LANDSCAPE } from "./portrait-type-kit.js";

afterAll(async () => {
  await browser?.close();
});
describe.skipIf(browser === undefined)("Portrait's type (#984)", { timeout: 180_000 }, () => {
  // #1030 (plan D5, the PO's C4): portrait takes landscape's type scale. Its taller ticker band
  // takes the title step (5.5u against landscape's band 4.4u; #984 drew it 4/3 larger), and the
  // header draws as landscape's (#984 grew it).
  it("draws the ticker a step larger than landscape, the header as landscape's", async () => {
    const wide = await bands("landscape", LANDSCAPE);
    const tall = await bands("portrait", HD);
    expect(tall.ticker).toBeCloseTo((wide.ticker * 5.5) / 4.4, 0);
    expect(tall.time).toBeGreaterThanOrEqual(wide.time - 0.5);
    expect(tall.date).toBeGreaterThanOrEqual(wide.date - 0.5);
    // The event's name is never cut short to grow.
    expect(tall.name).toBeGreaterThanOrEqual(wide.name - 0.5);
    expect(tall.nameCut).toBe(false);
    expect(tall.clipped).toEqual([]);
    // 4K is the same screen: every size doubles.
    const uhd = await bands("portrait", [2160, 3840]);
    for (const part of ["name", "time", "date", "ticker"] as const)
      expect(uhd[part] / tall[part], part).toBeCloseTo(2, 1);
  });

  // The boxes below the hero, and the landscape box of about the same area each is compared
  // with (~/handover box audit, "Box sizes"): Portrait's rail (1080 × 360) with the Pulse's rail
  // (640 × 540), its half venue rail with the Pulse's venue rail, and Right now's strip
  // (1080 × 240) with a Dashboard box (640 × 450).
  const PULSE = "landscape";
  const DASH = "dashboard";
  // Type that scales to its box scales with the square root of the box's area: the strip is a
  // tenth smaller than a Dashboard box, its nearest landscape box, so it is held to about 0.95 of
  // that box's sizes. The rail and venue rail have their comparators' area, and get no factor.
  const AREA = Math.sqrt((1080 * 240) / (640 * 450));
  const CASES: [string, string, typeof PULSE | typeof DASH, string][] = [
    ["rail", "agenda_now", PULSE, "rail"],
    ["rail", "countdown", PULSE, "rail"],
    ["rail", "stats", PULSE, "rail"],
    ["rail", "voice_rooms", PULSE, "rail"],
    ["right_now", "stats", DASH, "rail"],
    ["right_now", "stats_full", DASH, "rail"],
    ["rail", "stats_full", PULSE, "rail"],
    ["right_now", "voice_rooms", DASH, "rail"],
    ["right_now", "agenda_now", DASH, "rail"],
    ["right_now", "agenda_demo", DASH, "rail"],
    ["rail", "agenda_demo", PULSE, "rail"],
    ["venue_rail", "venue_info", PULSE, "venue_rail"],
    ["venue_rail", "food_status", PULSE, "venue_rail"],
    ["rail", "agenda_timeline", PULSE, "rail"],
  ];
  // #1030: the type scale's whole steps (plan D5). Right now's strip (240 px at 1080) holds its three
  // numbers with their two-line peaks at the title step, not number's 8u, so they step down one.
  const STEPPED: Record<string, number> = { "right_now stats_full lanstage-widget__big": 5.5 };
  it.each(CASES)(
    "draws %s's %s no smaller than landscape's, whole",
    async (box, type, kind, wideBox) => {
      const wide = await drawn(kind, LANDSCAPE, wideBox, type);
      const tall = await drawn("portrait", HD, box, type);
      expect(tall.over).toBe(false);
      // Larger type never wraps a line the screen's own unit kept whole.
      expect(tall.lines[0]).toBeLessThanOrEqual(tall.plainLines[0]);
      expect(tall.lines[1]).toBeLessThanOrEqual(tall.plainLines[1]);
      expect(tall.clipped).toEqual([]);
      expect(tall.smallest).toBeGreaterThanOrEqual(27);
      for (const [part, px] of Object.entries(wide.sizes))
        if (part in tall.sizes && !(`${box} ${type} ${part}` in STEPPED))
          expect(tall.sizes[part], part).toBeGreaterThanOrEqual(
            px * (kind === DASH ? AREA : 1) - 0.5,
          );
      for (const [key, units] of Object.entries(STEPPED))
        if (key.startsWith(`${box} ${type} `))
          expect(tall.sizes[key.split(" ")[2] as string]).toBeCloseTo(units * 9.84, 0);
    },
  );

  // The rail with Right now's rows (5 rows), as the demo's Pulse draws it before the bot's counts.
  it.each(["agenda_demo", "agenda_now", "stats", "voice_rooms"])(
    "keeps the rail's %s whole in its taller box",
    async (type) => {
      const tall = await drawn("portrait", HD, "rail", type, 5);
      expect(tall.over).toBe(false);
      expect(tall.clipped).toEqual([]);
      expect(tall.lines[0]).toBeLessThanOrEqual(tall.plainLines[0]);
      expect(tall.lines[1]).toBeLessThanOrEqual(tall.plainLines[1]);
    },
  );

  it.each([
    ["right_now", "stats", DASH, "rail"],
    ["rail", "stats", PULSE, "rail"],
    ["venue_rail", "venue_info", PULSE, "venue_rail"],
    // The food box the issue names is the strip across a portrait screen (a claim), Right now's
    // box here; the half-width venue rail has landscape's rail's area and less height, so it
    // holds landscape's size (the case above) and has no room to grow.
    ["right_now", "food_status", DASH, "rail"],
    ["right_now", "food_here", DASH, "rail"],
    ["rail", "agenda_timeline", PULSE, "rail"],
    // #1030 (plan D5): on landscape's type scale, not grown into the room its box has (#984).
  ] as const)(
    "draws %s's %s on landscape's scale, its largest no smaller",
    async (box, type, kind, wideBox) => {
      const wide = await drawn(kind, LANDSCAPE, wideBox, type);
      const tall = await drawn("portrait", HD, box, type);
      expect(tall.biggest).toBeGreaterThanOrEqual(wide.biggest - 0.5);
      const uhd = await drawn("portrait", [2160, 3840], box, type);
      expect(uhd.biggest / tall.biggest).toBeCloseTo(2, 1);
    },
  );
});
