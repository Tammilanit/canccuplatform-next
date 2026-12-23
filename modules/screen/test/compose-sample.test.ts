/**
 * "Preview with sample data" (#1498, O3; contracts/screen.md, Zones and assignments, Preview):
 * Studio's zone preview may ask for sample data, so an organiser sees the bot's boxes filled
 * before the bot runs. Each box filled so carries `sample: true`, which the player marks
 * "Sample"; a box with real numbers keeps them, and nothing else is ever filled.
 */
import { describe, expect, it } from "vitest";
import { SAMPLE_TYPES } from "../src/compose/sample.js";
import { viewOf } from "../src/compose/widgets.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const NOW = Date.parse("2026-12-05T17:47:00Z");

const facts = (o: Partial<ZoneFacts> = {}): ZoneFacts =>
  ({
    now: new Date(NOW),
    timeZone: "Europe/Helsinki",
    origin: "https://demo.test",
    eventName: "Demo",
    logoUrl: null,
    agenda: null,
    venue: null,
    ticker: { text: null, until: null, source: null },
    phase: "evening",
    ...o,
  }) as unknown as ZoneFacts;

describe("sample data in a preview", () => {
  it("fills each of the bot's empty boxes, marked as a sample", () => {
    for (const type of SAMPLE_TYPES) {
      const view = viewOf(type, {}, facts({ sample: true }));
      expect(view.empty, type).toBe(false);
      expect(view.sample, type).toBe(true);
    }
    expect([...SAMPLE_TYPES].sort()).toEqual(
      ["activity_graph", "now_playing", "stats", "top_games", "voice_rooms"].sort(),
    );
  });

  it("draws the sample in each box's real shape", () => {
    const f = facts({ sample: true });
    const playing = viewOf("now_playing", {}, f);
    expect((playing.games as unknown[]).length).toBeGreaterThan(0);
    const rooms = viewOf("voice_rooms", {}, f).rooms as { name: unknown }[];
    expect(rooms.every((r) => typeof r.name === "string")).toBe(true);
    expect(rooms.length).toBeGreaterThan(0);
    expect(viewOf("stats", {}, f).online).toEqual(expect.any(Number));
    expect((viewOf("top_games", {}, f).games as unknown[]).length).toBeGreaterThan(0);
    // The graph needs three hours of counts: the sample has a day of them.
    expect((viewOf("activity_graph", {}, f).points as unknown[]).length).toBeGreaterThan(0);
  });

  it("keeps a box's real numbers, unmarked", () => {
    const real = { rooms: [{ name: "Lobby", member_count: 3 }] };
    const view = viewOf("voice_rooms", {}, facts({ sample: true, voice: real }));
    expect(view.rooms).toEqual(real.rooms);
    expect(view.sample).toBeUndefined();
  });

  it("fills nothing outside a sample preview, and no box that is not the bot's", () => {
    expect(viewOf("now_playing", {}, facts()).empty).toBe(true);
    expect(viewOf("now_playing", {}, facts()).sample).toBeUndefined();
    expect(viewOf("food_status", {}, facts({ sample: true })).empty).toBe(true);
    expect(viewOf("photo", {}, facts({ sample: true })).empty).toBe(true);
  });
});
