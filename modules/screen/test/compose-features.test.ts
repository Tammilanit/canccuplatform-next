import { describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import { highlightChangeAt, highlightOf } from "../src/compose/features.js";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import { hourlyOf } from "../src/compose/stats.js";
import type { PresenceCount } from "../src/compose/stats.js";
import { isWaiting } from "../src/compose/waiting.js";
import { viewOf } from "../src/compose/widgets.js";
import type { AgendaItem, ZoneFacts } from "../src/compose/widgets.js";

// The hero's own features and the Dashboard's boxes (contracts/screen.md, The Director and
// Widgets; design guideline sheets 10 and 13).
const NOW = Date.parse("2026-03-14T18:42:00Z");
const HOUR = 3600_000;

const item = (id: string, startsIn: number, kind: string): AgendaItem => ({
  id,
  title: `Item ${id}`,
  kind,
  starts_at: new Date(NOW + startsIn).toISOString(),
  ends_at: null,
  delay_minutes: 0,
  location: "Stage",
  visibility: "public",
  status: "scheduled",
  zone: null,
});

function facts(over: Partial<ZoneFacts> = {}): ZoneFacts {
  return {
    now: new Date(NOW),
    timeZone: "UTC",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [item("semis", HOUR, "tournament")] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    ...over,
  };
}

/** A Dashboard box, 4 of 12 columns of a 16:9 screen, in units of its short side. */
const DASHBOARD_BOX_UNITS = (4 / 12) * (1600 / 9);
const HERO_UNITS = (8 / 12) * (1600 / 9);

const count = (hoursAgo: number, online: number, inVoice = 10): PresenceCount => ({
  at: NOW - hoursAgo * HOUR,
  interval_seconds: 60,
  members: 300,
  online,
  in_voice: inVoice,
});

describe("tonight's highlight", () => {
  it("is the next tournament or ceremony of the next 12 hours", () => {
    const items = [
      item("dinner", 10 * 60_000, "meal"),
      item("final", 3 * HOUR, "tournament"),
      item("prizes", 4 * HOUR, "ceremony"),
    ];
    expect(highlightOf(items, NOW)?.id).toBe("final");
    expect(highlightOf([item("late", 13 * HOUR, "ceremony")], NOW)).toBeNull();
    expect(highlightOf([item("over", -HOUR, "tournament")], NOW)).toBeNull();
  });

  it("names when it next changes: the highlight's start, or a big item entering the 12 hours", () => {
    const final = item("final", 3 * HOUR, "tournament");
    const late = item("late", 13 * HOUR, "ceremony");
    // The final leaves at its start, before the ceremony enters the window an hour from now.
    expect(highlightChangeAt([final, late], NOW)).toBe(NOW + HOUR);
    expect(highlightChangeAt([final], NOW)).toBe(NOW + 3 * HOUR);
    // At each of those times the answer does change.
    expect(highlightOf([late], NOW + HOUR)?.id).toBe("late");
    expect(highlightOf([final], NOW + 3 * HOUR)).toBeNull();
    expect(
      highlightChangeAt([item("dinner", HOUR, "meal"), item("over", -HOUR, "tournament")], NOW),
    ).toBeNull();
  });

  it("draws as the Pulse hero's countdown of that item, marked as the highlight", () => {
    const final = item("final", 3 * HOUR, "tournament");
    const view = viewOf("countdown", { highlight: true }, facts({ highlight: final }));
    expect(view).toMatchObject({
      empty: false,
      highlight: true,
      label: "Item final",
      target_at: final.starts_at,
      kind: "tournament",
      // The next item starts first, so the hero still says when.
      chip: { label: "Item semis" },
    });
    expect(viewOf("countdown", { highlight: true }, facts({ highlight: null })).empty).toBe(true);
    expect(viewOf("countdown", {}, facts({ highlight: final })).label).toBe("Item semis");
  });
});

describe("today in numbers", () => {
  const presence = {
    online: hourlyOf([count(5, 100), count(3, 231), count(1, 212)], (c) => c.online, "UTC", NOW),
    in_voice: [],
    online_peak: { count: 231, at: new Date(NOW - 3 * HOUR).toISOString(), time_text: "15:42" },
  };

  it("adds up the last 24 hours at wind-down only", () => {
    const view = viewOf(
      "today_numbers",
      {},
      facts({ phase: "wind_down", presence, photosToday: 38 }),
    );
    expect(view).toMatchObject({
      empty: false,
      title: "Today in numbers",
      day_text: "Saturday",
      online_peak: { count: 231, time_text: "15:42" },
      photos: 38,
    });
    expect(view.points).toEqual([
      { time_text: "13:00", value: 100, level: 3 },
      // Every third hour: the hero panel is wider than a box (a whole screen's width by default).
      { time_text: "15:00", value: 231, level: 8, tick_text: "15:00" },
      { time_text: "17:00", value: 212, level: 7 },
    ]);
    expect(view.scale).toEqual([{ value: 300 }, { value: 200 }, { value: 100 }, { value: 0 }]);
    expect(viewOf("today_numbers", {}, facts({ phase: "peak", presence })).empty).toBe(true);
  });

  it("leads with the hours played this event (#1496), and leaves them out while unknown", () => {
    const hoursPlayed = { hours: 412, window_hours: 96 };
    const view = viewOf("today_numbers", {}, facts({ phase: "wind_down", hoursPlayed }));
    expect(view).toMatchObject({ empty: false, hours_played: 412, window_hours: 96 });
    const none = viewOf("today_numbers", {}, facts({ phase: "wind_down", presence, hoursPlayed: null })); // prettier-ignore
    expect("hours_played" in none).toBe(false);
  });

  it("has nothing to show without a count or a photo", () => {
    const none = { online: [], in_voice: [] };
    const view = viewOf("today_numbers", {}, facts({ phase: "wind_down", presence: none }));
    expect(view.empty).toBe(true);
    const photos = viewOf("today_numbers", {}, facts({ phase: "wind_down", photosToday: 4 }));
    expect(photos).toMatchObject({ empty: false, photos: 4 });
    expect(photos.online_peak).toBeUndefined();
  });

  it('says nothing of photos while none was shared, so never "0 photos shared" (#548)', () => {
    const view = viewOf(
      "today_numbers",
      {},
      facts({ phase: "wind_down", presence, photosToday: 0 }),
    );
    expect(view).toMatchObject({ empty: false, online_peak: { count: 231 } });
    expect("photos" in view).toBe(false);
  });

  it("names the evening's weekday after midnight, not the next day's (#548)", () => {
    const at = (iso: string) => facts({ now: new Date(iso), phase: "wind_down", presence });
    // Saturday 01:00 and 05:59 in the event's zone are still Friday's night.
    expect(viewOf("today_numbers", {}, at("2026-03-14T01:00:00Z")).day_text).toBe("Friday");
    expect(viewOf("today_numbers", {}, at("2026-03-14T05:59:00Z")).day_text).toBe("Friday");
    expect(viewOf("today_numbers", {}, at("2026-03-14T06:00:00Z")).day_text).toBe("Saturday");
    const helsinki = facts({
      now: new Date("2026-03-13T23:00:00Z"),
      timeZone: "Europe/Helsinki",
      phase: "wind_down",
      presence,
    });
    expect(viewOf("today_numbers", {}, helsinki).day_text).toBe("Friday");
  });

  it("draws no graph and no scale over a day without an hour of counts (#527)", () => {
    const photos = viewOf("today_numbers", {}, facts({ phase: "wind_down", photosToday: 4 }));
    expect(photos).toMatchObject({ empty: false, scale: [], points: [] });
  });

  it("names every third hour in the Pulse hero, every sixth in the Dashboard's narrower hero", () => {
    const blank = { idle: "blank" };
    const named = (layoutId: string) => {
      const { regions } = buildRegions({
        // Boxes that keep their cells while their statistics wait, so the hero keeps its size.
        zone: {
          key: "main",
          layoutId,
          // "Today in numbers" plays where a zone lists it (#787 D1).
          regions: {
            voice: blank,
            top_games: blank,
            right_now: blank,
            hero: { widgets: [{ widget: "today_numbers" }] },
          },
        },
        windowLayoutId: null,
        themeLayouts: [],
        portrait: false,
        facts: facts({ phase: "wind_down", presence: { ...presence, online: day } }),
      });
      const hero = regions.find((r) => r.role === "hero");
      const today = hero?.widgets.find((w) => w.widget === "today_numbers");
      return (today?.view.points as { tick_text?: string }[]).flatMap((p) => p.tick_text ?? []);
    };
    const day = Array.from({ length: 12 }, (_, i) => ({
      time_text: `${String(9 + i).padStart(2, "0")}:00`,
      value: 50 + i,
    }));
    expect(named("pulse")).toEqual(["09:00", "12:00", "15:00", "18:00"]);
    expect(named("dashboard")).toEqual(["12:00", "18:00"]);
  });
});

describe("the activity graph", () => {
  it("draws each hour of the last 24 at its highest count (#918)", () => {
    const points = hourlyOf(
      [count(26, 999), count(2.5, 100), count(2.2, 120), count(2.1, 90), count(0.5, 220)],
      (c) => c.online,
      "Europe/Helsinki",
      NOW,
    );
    expect(points).toEqual([
      { time_text: "18:00", value: 120 },
      { time_text: "20:00", value: 220 },
    ]);
  });

  it("starts each hour on the event's own hour in a zone half an hour off UTC (#548)", () => {
    // 18:42 UTC is 00:12 in Kolkata (UTC+5:30): the counts of 17:45 and 18:20 UTC fall in the
    // local hours 23:00 and 23:30–00:00, never a UTC hour named as a local one.
    const points = hourlyOf(
      [count(0.95, 100), count(0.37, 200), count(0.1, 300)],
      (c) => c.online,
      "Asia/Kolkata",
      NOW,
    );
    expect(points).toEqual([
      { time_text: "23:00", value: 200 },
      { time_text: "00:00", value: 300 },
    ]);
  });

  it("draws online or in voice, and waits under three hours of counts", () => {
    const hours = [count(3, 100, 5), count(2, 150, 9), count(1, 200, 12), count(0.5, 230, 12)];
    const presence = {
      online: hourlyOf(hours, (c) => c.online, "UTC", NOW),
      in_voice: hourlyOf(hours, (c) => c.in_voice, "UTC", NOW),
      in_voice_peak: { count: 12, at: "", time_text: "17:42" },
    };
    const online = viewOf("activity_graph", {}, facts({ presence }), null, DASHBOARD_BOX_UNITS);
    expect(online).toMatchObject({ empty: false, metric: "online", label: "Online · 24 h" });
    const voice = viewOf("activity_graph", { metric: "in_voice" }, facts({ presence }));
    expect(voice).toMatchObject({ metric: "in_voice", peak: { count: 12 } });
    expect(voice.scale).toEqual([{ value: 15 }, { value: 10 }, { value: 5 }, { value: 0 }]);
    expect(online.scale).toEqual([{ value: 300 }, { value: 200 }, { value: 100 }, { value: 0 }]);
    // The 24-hour graph in a Dashboard box labels every sixth hour, on its bar; with none among
    // these hours it names the last full one, never now, the bar still filling (#1102).
    expect(online.points).toEqual([
      { time_text: "15:00", value: 100, level: 3 },
      { time_text: "16:00", value: 150, level: 5 },
      { time_text: "17:00", value: 200, level: 7, tick_text: "17:00" },
      { time_text: "18:00", value: 230, level: 8 },
    ]);
    // Counts that stopped three hours ago: their newest hour, 15:00, is over, and named on the
    // hero's step of three hours (#1142).
    const stopped = [count(6, 100), count(5, 150), count(4, 200), count(3, 230)];
    const old = { online: hourlyOf(stopped, (c) => c.online, "UTC", NOW), in_voice: [] };
    const hero = viewOf("activity_graph", {}, facts({ presence: old }), null, HERO_UNITS);
    expect((hero.points as { tick_text?: string }[]).map((p) => p.tick_text)).toEqual(["12:00", undefined, undefined, "15:00"]); // prettier-ignore
    const two = { online: presence.online.slice(2), in_voice: [] };
    expect(viewOf("activity_graph", {}, facts({ presence: two })).empty).toBe(true);
    expect(viewOf("activity_graph", {}, facts()).empty).toBe(true);
  });
});

describe("the Dashboard", () => {
  it("shows six different boxes, as sheet 10 has them", () => {
    const dashboard = BUILT_IN_LAYOUTS.find((l) => l.id === "dashboard");
    const boxes = dashboard?.regions.filter((r) => !["header", "ticker"].includes(r.id)) ?? [];
    const firsts = boxes.map((r) => r.widgets[0]?.widget);
    expect(firsts).toEqual([
      "countdown",
      "activity_graph",
      "voice_rooms",
      "top_games",
      "stats",
      "agenda_now",
    ]);
    expect(new Set(firsts).size).toBe(6);
  });

  it("lets the boxes that wait for the bot's data give their cells away", () => {
    const empty = () => true;
    expect(isWaiting([{ widget: "activity_graph" }], "logo", empty)).toBe(true);
    expect(isWaiting([{ widget: "voice_rooms" }], "logo", empty)).toBe(true);
    expect(viewOf("voice_rooms", {}, facts()).empty).toBe(true);
    expect(viewOf("top_games", {}, facts()).empty).toBe(true);
    const zone = { key: "main", layoutId: "dashboard", regions: {} };
    const { regions } = buildRegions({
      zone,
      windowLayoutId: null,
      themeLayouts: [],
      portrait: false,
      facts: facts({ stats: { checked_in: 12 } }),
    });
    const ids = regions.map((r) => r.id);
    expect(ids).not.toContain("online");
    expect(ids).not.toContain("voice");
    expect(ids).toContain("right_now");
  });
});
