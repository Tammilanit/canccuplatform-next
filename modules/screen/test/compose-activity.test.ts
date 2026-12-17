import { describe, expect, it } from "vitest";
import { botHoursOf } from "../src/compose/bot-hours.js";
import type { BotHour } from "../src/compose/bot-hours.js";
import { graphSettings } from "../src/compose/activity.js";
import type { Props } from "../src/compose/layouts.js";
import { viewOf } from "../src/compose/widgets.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

// The activity graph as sheet 16 draws it (#987; contracts/screen.md, Widgets): over the bot's
// hours, the whole event as an area, hour by day, games played and each bar by its top game.
// Thursday 12 March 2026, 17:00 UTC, to Saturday 14 March, 18:42: the event so far.
const NOW = Date.parse("2026-03-14T18:42:00Z");
const HOUR = 3600_000;
const FIRST = Date.parse("2026-03-12T17:00:00Z");
const BOX = (4 / 12) * (1600 / 9);
const GAMES = ["Demo Game", "Demo Quest", "Demo Racer", "Demo Arena", "Demo Kart", "Demo Golf"];

/** The event's hours from Thursday 17:00 to now; online follows the day, the games take turns. */
function eventHours(): BotHour[] {
  const out: BotHour[] = [];
  for (let at = FIRST; at <= NOW; at += HOUR) {
    const i = (at - FIRST) / HOUR;
    const hourOfDay = new Date(at).getUTCHours();
    const busy = hourOfDay >= 18 || hourOfDay < 2 ? 200 : 50;
    out.push({
      hour: new Date(at).toISOString(),
      online: busy + (i % 7),
      in_voice: Math.round(busy / 5),
      messages: i % 3 === 0 ? null : 10 + i,
      player_hours: busy / 4,
      top_game: GAMES[i % 9 < 4 ? 0 : i % 6] ?? null,
    });
  }
  return out;
}

function facts(over: Partial<ZoneFacts> = {}): ZoneFacts {
  return {
    now: new Date(NOW),
    timeZone: "UTC",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    activity: { hours: eventHours(), window_hours: 96 },
    ...over,
  };
}

const graph = (props: Props, over: Partial<ZoneFacts> = {}) =>
  viewOf("activity_graph", props, facts(over), null, BOX) as unknown as Record<string, unknown> & {
    points: Record<string, unknown>[];
  };

describe("the activity graph's settings", () => {
  it("reads the metric, the window, the type and the colour, each with its default", () => {
    expect(graphSettings({})).toEqual({ metric: "online", window: 24, type: "bars", byGame: false }); // prettier-ignore
    const all = { metric: "games", window: "event", type: "hour_by_day", colour: "top_game" };
    expect(graphSettings(all)).toEqual({ metric: "games", window: "event", type: "hour_by_day", byGame: true }); // prettier-ignore
    expect(graphSettings({ window: 48 }).window).toBe(48);
    for (const window of [0, 169, 2.5, "48", "week"]) expect(graphSettings({ window }).window).toBe(24); // prettier-ignore
    expect(graphSettings({ metric: "dnd", type: "pie" })).toMatchObject({ metric: "online", type: "bars" }); // prettier-ignore
  });
});

describe("the activity graph over the bot's hours", () => {
  it("draws games played by the hour, in player-hours", () => {
    const g = graph({ metric: "games" });
    expect(g).toMatchObject({ empty: false, metric: "games", type: "bars", label: "Games · 24 h" });
    expect(g.points).toHaveLength(24);
    expect(g.points.at(-1)).toMatchObject({ time_text: "18:00", value: 50 });
  });

  it("names its newest hour once the bot's hours stopped before now (#1142)", () => {
    const upToNoon = eventHours().filter((h) => Date.parse(h.hour) <= NOW - 6 * HOUR - 42 * 60_000); // prettier-ignore
    const g = graph({ metric: "games" }, { activity: { hours: upToNoon, window_hours: 96 } });
    expect(g.points.at(-1)).toMatchObject({ time_text: "12:00" });
    // 12:00 is over at 18:42: a whole hour of the step, no longer the bar still filling.
    expect(g.points.flatMap((p) => p.tick_text ?? [])).toEqual(["00:00", "06:00", "12:00"]);
  });

  it("draws the whole event as an area: each point rises from the one before, days named", () => {
    const g = graph({ metric: "in_voice", window: "event", type: "area" });
    expect(g).toMatchObject({ type: "area", shape: "area", label: "In voice · whole event" });
    // Thursday 17:00 to Saturday 18:00: 50 hours, within the event's 96.
    expect(g.points).toHaveLength(50);
    const [first, second] = g.points;
    expect(first?.from).toBe(first?.level);
    expect(second?.from).toBe(first?.level);
    expect(g.points.filter((p) => p.tick_text !== undefined).map((p) => p.tick_text)).toEqual(["Fri", "Sat"]); // prettier-ignore
    expect(g.meta).toBe("peak 40 · Thu 18:00");
  });

  it("keeps a custom window to its hours, and many bars close up", () => {
    const g = graph({ window: 48 });
    expect(g.label).toBe("Online · 48 h");
    expect(g.points).toHaveLength(48);
    expect(g.shape).toBe("bars");
    expect(graph({ window: 72 }).shape).toBe("dense");
  });

  it("draws hour by day: a row a day, darker is busier, the busiest ringed, the hours to come faint", () => {
    const g = graph({ metric: "games", window: "event", type: "hour_by_day" });
    expect(g).toMatchObject({ type: "hour_by_day", label: "Games · hour by day" });
    const days = g.days as { day_text: string; cells: { level: number; state: string }[] }[];
    expect(days.map((d) => d.day_text)).toEqual(["Thu", "Fri", "Sat"]);
    expect(days.every((d) => d.cells.length === 24)).toBe(true);
    expect(days[0]?.cells[16]).toEqual({ level: 0, state: "none" });
    expect(days[0]?.cells[18]).toEqual({ level: 10, state: "peak" });
    expect(days[1]?.cells[18]).toEqual({ level: 10, state: "past" });
    expect(days[2]?.cells[3]).toEqual({ level: 3, state: "past" });
    expect(days[2]?.cells[19]).toEqual({ level: 0, state: "ahead" });
    expect(g.meta).toBe("busiest Thu 18:00");
    expect(g.points).toEqual([]);
  });

  it("keeps the busiest hour's ring on the night clocks go back (#1257)", () => {
    // 2026-10-25 in Helsinki: 03:00 comes twice, at 00:00 and 01:00 UTC; the first is the busiest.
    const hours = Array.from({ length: 8 }, (_, i): BotHour => {
      const at = Date.parse("2026-10-24T20:00:00Z") + i * HOUR;
      const online = at === Date.parse("2026-10-25T00:00:00Z") ? 300 : 100;
      return { hour: new Date(at).toISOString(), online, in_voice: 0, messages: null, player_hours: 0, top_game: null }; // prettier-ignore
    });
    const now = new Date(Date.parse("2026-10-25T04:00:00Z"));
    const g = graph({ type: "hour_by_day" }, { now, timeZone: "Europe/Helsinki", activity: { hours, window_hours: 96 } }); // prettier-ignore
    const cells = (g.days as { cells: { level: number; state: string }[] }[]).flatMap((d) => d.cells); // prettier-ignore
    expect(cells.filter((c) => c.state === "peak")).toEqual([{ level: 10, state: "peak" }]);
  });

  it("names the hours of a graph over more than a day that has no day's change yet (#1257)", () => {
    const today = eventHours().filter((h) => Date.parse(h.hour) >= Date.parse("2026-03-14T12:00:00Z")); // prettier-ignore
    const g = graph({ window: 48 }, { activity: { hours: today, window_hours: 96 } });
    expect(g.points.flatMap((p) => (p.tick_text === undefined ? [] : [p.tick_text]))).toEqual(["12:00"]); // prettier-ignore
  });

  it("names the window of an hour by day that is not the whole event's (#1257)", () => {
    const g = graph({ metric: "games", window: 48, type: "hour_by_day" });
    expect(g.label).toBe("Games · hour by day · 48 h");
  });

  it("colours each bar by its hour's top game, with a legend and the game's initials on its highest bar", () => {
    const g = graph({ colour: "top_game" });
    expect(g.label).toBe("Online · 24 h · by top game");
    const legend = g.games as { name: string; colour: number }[];
    expect(legend.map((l) => l.colour)).toEqual([1, 2, 3, 4]);
    expect(legend[0]?.name).toBe("Demo Game");
    const byName = new Map(legend.map((l) => [l.name, l.colour]));
    for (const p of g.points) {
      const hour = eventHours().find((h) => h.hour.slice(11, 16) === p.time_text && Date.parse(h.hour) > NOW - 24 * HOUR); // prettier-ignore
      expect(p.game).toBe(byName.get(hour?.top_game ?? "") ?? 5);
    }
    const initials = g.points.filter((p) => p.initial !== undefined);
    // The first letters of its first two words: "Demo Game" and "Demo Quest" stay apart.
    const want = legend.map((l) =>
      l.name
        .split(" ")
        .map((w) => w[0])
        .join(""),
    );
    // Each game's once; one whose highest bar stands too close to a higher one's goes without.
    const drawn = initials.map((p) => p.initial as string);
    expect(new Set(drawn).size).toBe(drawn.length);
    expect(drawn.length).toBeGreaterThanOrEqual(3);
    expect(want).toEqual(expect.arrayContaining(drawn));
  });

  it("keeps the initials apart: of two games' highest bars close together, the higher keeps its own", () => {
    const hours = eventHours().map((h, i, all) => {
      // The last hours' tops side by side, each its game's highest: only every third keeps them.
      const fromEnd = all.length - 1 - i;
      return fromEnd < 4 ? { ...h, online: 900 - fromEnd, top_game: GAMES[fromEnd] ?? null } : h;
    });
    const { points } = graph({ colour: "top_game" }, { activity: { hours, window_hours: 96 } });
    const at = points.flatMap((p, i) => (p.initial === undefined ? [] : [i]));
    for (let k = 1; k < at.length; k++) expect((at[k] ?? 0) - (at[k - 1] ?? 0)).toBeGreaterThanOrEqual(3); // prettier-ignore
    expect(points.at(-1)?.initial).toBe("DG");
    expect(points.at(-2)?.initial).toBeUndefined();
  });

  it("leaves an hour without the metric's count out: no data is not zero", () => {
    const chat = graph({ metric: "messages", window: "event", type: "area" });
    expect(chat.points.length).toBe(eventHours().filter((h) => h.messages !== null).length);
  });

  it("waits under three hours, and says Collecting… only in Studio's preview", () => {
    const few = { activity: { hours: eventHours().slice(-2), window_hours: 96 } };
    expect(graph({ metric: "games" }, few).empty).toBe(true);
    expect(graph({ metric: "games" }, { activity: null }).empty).toBe(true);
    const preview = graph({ metric: "games" }, { ...few, collecting: true });
    expect(preview).toMatchObject({ empty: false, collecting: true, label: "Games · 24 h", points: [] }); // prettier-ignore
    // The live 24-hour bars wait the same way.
    expect(graph({}, { collecting: true })).toMatchObject({ empty: false, collecting: true });
  });
});

describe("the bot's hours as Screen keeps them", () => {
  it("keeps the well-formed hours only", () => {
    const good = eventHours()[0] as BotHour;
    const bad = [
      { ...good, hour: "noon" },
      { ...good, online: -1 },
      { ...good, top_game: 3 },
      null,
    ];
    expect(botHoursOf([good, ...bad])).toEqual([good]);
    expect(botHoursOf("hours")).toEqual([]);
  });
});
