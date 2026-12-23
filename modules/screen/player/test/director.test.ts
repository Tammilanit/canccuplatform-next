// @vitest-environment happy-dom
// The Director and the choreographer on the screen (contracts/screen.md, The Director; design
// guideline sheet 13): the turn indicator, a queue jump, the pacing of changes, and the hero's
// own features as the player's templates draw them.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Choreographer, CHANGE_GAP_MS } from "../src/pacing.js";
import { Screen } from "../src/screen.js";
import type { Region, ScreenState, WidgetState } from "../src/state.js";
import { DEFAULT_TEMPLATES } from "../src/templates.js";
import { renderTree } from "../src/tree.js";
import { screenState } from "./fake.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");

const widget = (type: string, view: Record<string, unknown>, dwell = 10): WidgetState => ({
  widget: type,
  template: null,
  dwell_seconds: dwell,
  view: { qr: null, stale: false, empty: false, ...view },
});
const ticker = (text: string, dwell = 10) => widget("ticker", { text }, dwell);

function region(id: string, over: Partial<Region> = {}): Region {
  return {
    id,
    role: id,
    area: { column: 1, row: 1, columns: 6, rows: 6 },
    layer: 0,
    rotation: "director",
    order: [0, 1],
    cycle_started_at: new Date(T0).toISOString(),
    idle: "logo",
    idle_view: null,
    widgets: [ticker("a"), ticker("b")],
    claim: null,
    ...over,
  };
}

const state = (regions: Region[]): ScreenState =>
  screenState({
    layout: { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } },
    regions,
    display: { motion: "none", drift: false },
  });

/** The widget a box turned to last: a turn crossfades also at `none` (#787 D5). */
const shownText = (root: ParentNode, id: string): string | undefined =>
  [...root.querySelectorAll(`.lanstage-region--${id} > .lanstage-widget.lanstage-is-active`)]
    .at(-1)
    ?.querySelector(".lanstage-widget__line")?.textContent ?? undefined;

const draw = (type: string, view: Record<string, unknown>): HTMLElement => {
  const box = document.createElement("div");
  box.append(...renderTree(DEFAULT_TEMPLATES[type] ?? [], { qr: null, stale: false, empty: false, ...view }));
  return box;
}; // prettier-ignore

describe("the turn indicator", () => {
  const host = { serverNow: () => Date.now(), reducedMotion: () => false };
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 + 4000 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is a thin line by default, a ring or nothing as the zone picks", () => {
    const line = new Screen(host).draw(state([region("hero")]));
    expect(line.querySelector(".lanstage-rotation__bar")).not.toBeNull();
    expect(line.querySelector(".lanstage-rotation--ring")).toBeNull();
    const ring = new Screen(host).draw(state([region("hero", { indicator: "ring" })]));
    expect(ring.querySelector(".lanstage-rotation--ring")).not.toBeNull();
    expect(ring.querySelector(".lanstage-rotation")?.getAttribute("style")).toContain("0.4");
    const off = new Screen(host).draw(state([region("hero", { indicator: "off" })]));
    expect(off.querySelector(".lanstage-rotation")).toBeNull();
  });

  it("draws one dot per widget, however often the pool's cycle brings it (#977)", () => {
    // Weight 2 brings widget 0 twice a cycle: three places, two widgets, two dots.
    const hero = region("hero", { order: [0, 1, 0], widgets: [ticker("a"), ticker("b")] });
    const root = new Screen(host).draw(state([hero]));
    const dots = [...root.querySelectorAll(".lanstage-rotation__dot")];
    expect(dots).toHaveLength(2);
    expect(dots.filter((d) => d.classList.contains("lanstage-is-active"))).toHaveLength(1);
    // One widget only, however often: nothing to mark.
    const one = region("hero", { order: [0, 0], widgets: [ticker("a")] });
    expect(new Screen(host).draw(state([one])).querySelector(".lanstage-rotation")).toBeNull();
  });

  it("follows a queue jump: the surging game shows and its minute fills the line", () => {
    const since = new Date(T0 - 26_000).toISOString();
    const hero = region("hero", {
      order: [0, 1],
      widgets: [
        ticker("a"),
        widget("hot_game", { game: { name: "Demo Game" }, players: 14, since }),
      ],
    });
    const root = new Screen(host).draw(state([hero]));
    expect(root.querySelector(".lanstage-region--hero .lanstage-widget--hot_game")).not.toBeNull();
    const marks = root.querySelector<HTMLElement>(".lanstage-rotation");
    expect(marks?.style.getPropertyValue("--lanstage-progress")).toBe("0.5");
    const dots = [...(marks?.querySelectorAll(".lanstage-rotation__dot") ?? [])];
    expect(dots.map((d) => d.classList.contains("lanstage-is-active"))).toEqual([false, true]);
  });

  it("holds the surge as long as the event's setting, its hold_until (#1265)", () => {
    const since = new Date(T0 - 86_000).toISOString();
    const hold_until = new Date(T0 + 34_000).toISOString();
    const hero = region("hero", {
      order: [0, 1],
      widgets: [ticker("a"), widget("hot_game", { game: { name: "Demo Game" }, players: 14, since, hold_until })], // prettier-ignore
    });
    const root = new Screen(host).draw(state([hero]));
    expect(root.querySelector(".lanstage-region--hero .lanstage-widget--hot_game")).not.toBeNull();
    const marks = root.querySelector<HTMLElement>(".lanstage-rotation");
    expect(marks?.style.getPropertyValue("--lanstage-progress")).toBe("0.75");
  });
});

describe("the choreographer", () => {
  it("lets one change through every few seconds, the one waiting longest first", () => {
    const c = new Choreographer();
    expect(c.release(["hero", "rail"], T0)).toBe("hero");
    expect(c.release(["rail"], T0 + 1000)).toBeNull();
    expect(c.release(["venue", "rail"], T0 + 2000)).toBeNull();
    expect(c.release(["venue", "rail"], T0 + CHANGE_GAP_MS)).toBe("rail");
    expect(c.release(["venue"], T0 + 2 * CHANGE_GAP_MS)).toBe("venue");
  });

  it("forgets a change no longer wanted", () => {
    const c = new Choreographer();
    expect(c.release(["hero"], T0)).toBe("hero");
    expect(c.release(["rail"], T0 + 1000)).toBeNull();
    expect(c.release([], T0 + 2000)).toBeNull();
    expect(c.release(["venue", "rail"], T0 + CHANGE_GAP_MS)).toBe("venue");
  });

  it("counts a backwards step of the server clock as elapsed, so the screen never freezes", () => {
    const c = new Choreographer();
    // A fast clock drew the last change; the offset is then corrected ten minutes back.
    expect(c.release(["hero"], T0)).toBe("hero");
    const corrected = T0 - 10 * 60_000;
    expect(c.release(["rail"], corrected)).toBe("rail");
    // From the corrected clock on, the gap holds as before.
    expect(c.release(["venue"], corrected + 1000)).toBeNull();
    expect(c.release(["venue"], corrected + CHANGE_GAP_MS)).toBe("venue");
  });

  describe("on a screen", () => {
    const host = { serverNow: () => Date.now(), reducedMotion: () => false };
    beforeEach(() => {
      vi.useFakeTimers({ now: T0 + 1000 });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("pushes two boxes that would turn together apart by three seconds", () => {
      const screen = new Screen(host);
      const hero = region("hero", { widgets: [ticker("hero 1"), ticker("hero 2")] });
      const rail = region("rail", {
        rotation: "sequence",
        widgets: [ticker("rail 1"), ticker("rail 2")],
      });
      const root = screen.draw(state([hero, rail]));
      expect([shownText(root, "hero"), shownText(root, "rail")]).toEqual(["hero 1", "rail 1"]);
      vi.setSystemTime(T0 + 10_000);
      screen.tick();
      expect([shownText(root, "hero"), shownText(root, "rail")]).toEqual(["hero 2", "rail 1"]);
      vi.setSystemTime(T0 + 12_000);
      screen.tick();
      expect(shownText(root, "rail")).toBe("rail 1");
      vi.setSystemTime(T0 + 13_000);
      screen.tick();
      expect(shownText(root, "rail")).toBe("rail 2");
    });

    it("never holds back a claim: the crew's message shows at once", () => {
      const screen = new Screen(host);
      const hero = region("hero", { widgets: [ticker("hero 1"), ticker("hero 2")] });
      const rail = region("rail", { rotation: "sequence", widgets: [ticker("rail 1")] });
      const root = screen.draw(state([hero, rail]));
      vi.setSystemTime(T0 + 10_000);
      const claim = {
        override_id: "ov_1", hidden: false, role: "rail", rank: 80, template: "announcement",
        content: { title: "Dinner is served", body: "Café", level: "info" }, steps: null, sound: null,
        on_end: "resume", starts_at: new Date(T0 + 9000).toISOString(), ends_at: null, expires_at: null,
      }; // prettier-ignore
      screen.draw(state([hero, { ...rail, claim }]));
      expect(shownText(root, "hero")).toBe("hero 2");
      expect(root.querySelector(".lanstage-region--rail .lanstage-is-claim")).not.toBeNull();
    });
  });
});

describe("the hero's features", () => {
  it("says tonight's highlight is on stage tonight", () => {
    const view = {
      label: "Grand final",
      target_at: "2026-03-14T21:15:00Z",
      highlight: true,
      chip: null,
    };
    expect(draw("countdown", view).querySelector(".lanstage-widget__kicker")?.textContent).toBe(
      "Tonight on stage",
    );
  });

  it("leads the day with the hours played this event (#1496)", () => {
    const box = draw("today_numbers", { title: "Today in numbers", day_text: "Saturday", hours_played: 412, window_hours: 96, photos: 38 }); // prettier-ignore
    const figures = [...box.querySelectorAll(".lanstage-widget__figure")].map((f) => f.textContent);
    expect(figures[0]).toBe("412hours played this event");
    expect(draw("today_numbers", { title: "Today in numbers", photos: 3 }).textContent).not.toContain("hours played"); // prettier-ignore
  });

  it("adds up the day: the peak, the photos and the day's hours as bars", () => {
    const box = draw("today_numbers", {
      title: "Today in numbers",
      day_text: "Saturday",
      online_peak: { count: 231, time_text: "01:30" },
      photos: 38,
      points: [
        { time_text: "10:00", value: 40, level: 2 },
        { time_text: "11:00", value: 231, level: 10 },
      ],
    });
    expect(box.querySelector(".lanstage-widget__title")?.textContent).toBe("Today in numbers");
    expect(box.querySelector(".lanstage-widget__meta")?.textContent).toBe("Saturday, so far");
    expect(box.textContent).toContain("231most online, at 01:30");
    expect(box.textContent).toContain("38photos shared");
    const bars = [...box.querySelectorAll(".lanstage-widget__point")].map((b) => b.className);
    expect(bars).toEqual([
      "lanstage-widget__point lanstage-widget__point--2",
      "lanstage-widget__point lanstage-widget__point--10",
    ]);
  });

  // The day's peak is Right now's alone (#918): the graph's own peak line said it twice.
  it("draws the activity graph with its label and a bar per hour, the peak left to Right now", () => {
    const box = draw("activity_graph", {
      metric: "online",
      label: "Online · 24 h",
      peak: { count: 231, time_text: "01:30" },
      points: [{ time_text: "19:00", value: 120, level: 5 }],
    });
    expect(box.querySelector(".lanstage-widget__title")?.textContent).toBe("Online · 24 h");
    expect(box.querySelector(".lanstage-widget__peak")).toBeNull();
    expect(box.querySelectorAll(".lanstage-widget__point--5")).toHaveLength(1);
  });

  it("draws a graph's value scale beside its bars and the labelled hours under them", () => {
    const box = draw("activity_graph", {
      label: "Online · 24 h",
      scale: [{ value: 300 }, { value: 200 }, { value: 100 }, { value: 0 }],
      points: [
        { time_text: "17:00", value: 120, level: 4 },
        { time_text: "18:00", value: 231, level: 8, tick_text: "18:00" },
      ],
    });
    const lines = [...box.querySelectorAll(".lanstage-widget__scale .lanstage-widget__gridline")];
    expect(lines.map((l) => l.textContent)).toEqual(["300", "200", "100", "0"]);
    // The bars' own labels say what a bar holds; the scale would only repeat it.
    expect(box.querySelector(".lanstage-widget__scale")?.getAttribute("aria-hidden")).toBe("true");
    // One cell per bar, outside the bars: a label inside one would stand on the bar's colour.
    const hours = box.querySelector(".lanstage-widget__hours");
    expect(hours?.getAttribute("aria-hidden")).toBe("true");
    const cells = [...(hours?.querySelectorAll(".lanstage-widget__hour") ?? [])];
    expect(cells.map((c) => c.textContent)).toEqual(["", "18:00"]);
    expect(box.querySelectorAll(".lanstage-widget__point .lanstage-widget__hour")).toHaveLength(0);
  });

  // Sheet 16 (#987): the same graph as an area, hour by day, coloured by top game, collecting.
  it("draws an area: each column rises from the point before it, its shape in the graph's class", () => {
    const box = draw("activity_graph", {
      type: "area",
      shape: "area",
      label: "In voice · whole event",
      meta: "peak 64 · Fri 23:00",
      points: [
        { time_text: "22:00", value: 40, level: 6, from: 6 },
        { time_text: "23:00", value: 64, level: 10, from: 6, tick_text: "Fri" },
      ],
    });
    expect(box.querySelector(".lanstage-widget__graph--area")).not.toBeNull();
    expect(box.querySelector(".lanstage-widget__meta")?.textContent).toBe("peak 64 · Fri 23:00");
    const last = box.querySelectorAll(".lanstage-widget__point")[1];
    expect(last?.classList).toContain("lanstage-widget__point--from-6");
    expect(last?.classList).toContain("lanstage-widget__point--10");
  });

  it("colours each bar by its top game, with the game's initials and a legend", () => {
    const box = draw("activity_graph", {
      shape: "bars",
      label: "Online · 24 h",
      points: [
        { time_text: "22:00", value: 40, level: 6, game: 2 },
        { time_text: "23:00", value: 64, level: 10, game: 1, initial: "DG" },
      ],
      games: [
        { name: "Demo Game", colour: 1 },
        { name: "Demo Quest", colour: 2 },
      ],
    });
    const bars = [...box.querySelectorAll(".lanstage-widget__point")];
    expect(bars[0]?.classList).toContain("lanstage-widget__point--game-2");
    // Over its bar, never inside it: text on a bar's colour fails the readability check.
    const marks = [...box.querySelectorAll(".lanstage-widget__marks .lanstage-widget__mark")];
    expect(marks.map((m) => m.textContent)).toEqual(["", "DG"]);
    expect(marks[1]?.classList).toContain("lanstage-widget__mark--10");
    expect(box.querySelectorAll(".lanstage-widget__point .lanstage-widget__initial")).toHaveLength(
      0,
    );
    const legend = [
      ...box.querySelectorAll(".lanstage-widget__legend .lanstage-widget__legend-game"),
    ];
    expect(legend.map((g) => g.textContent)).toEqual(["Demo Game", "Demo Quest"]);
    expect(legend[1]?.classList).toContain("lanstage-widget__legend-game--2");
  });

  it("draws hour by day: a row a day, a cell an hour with its level and state", () => {
    const cells = (n: number) => Array.from({ length: 24 }, (_, h) => ({ level: h === n ? 10 : 2, state: h === n ? "peak" : "past" })); // prettier-ignore
    const box = draw("activity_graph", {
      type: "hour_by_day",
      label: "Games · hour by day",
      meta: "busiest Sat 01:00",
      scale: [],
      points: [],
      days: [
        { day_text: "Fri", cells: cells(-1) },
        { day_text: "Sat", cells: cells(1) },
      ],
    });
    const days = [...box.querySelectorAll(".lanstage-widget__heat .lanstage-widget__day")];
    expect(days.map((d) => d.querySelector(".lanstage-widget__day-name")?.textContent)).toEqual(["Fri", "Sat"]); // prettier-ignore
    expect(days[1]?.querySelectorAll(".lanstage-widget__cell")).toHaveLength(24);
    const peak = days[1]?.querySelectorAll(".lanstage-widget__cell")[1];
    expect(peak?.classList).toContain("lanstage-widget__cell--peak");
    expect(peak?.classList).toContain("lanstage-widget__cell--10");
    expect([...box.querySelectorAll(".lanstage-widget__heat-hours span")].map((h) => h.textContent)).toEqual(["00", "06", "12", "18", "24"]); // prettier-ignore
  });

  it("draws each top game's hours with its most players at once: hours × players", () => {
    const box = draw("top_games", {
      window_hours: 96,
      games: [
        { name: "Demo Game", rank: 1, hours: 412, level: 10, peak_players: 18, peak_text: "peak: 18 players", move: "flat" }, // prettier-ignore
        { name: "Demo Quest", rank: 2, hours: 233, level: 6, move: "flat" },
      ],
    });
    const rows = [...box.querySelectorAll(".lanstage-widget__row")];
    // As compose words it, "peak: 18 players" (#1030), was "peak 18".
    expect(rows[0]?.querySelector(".lanstage-widget__peak")?.textContent).toBe("peak: 18 players");
    expect(rows[1]?.querySelector(".lanstage-widget__peak")).toBeNull();
  });

  it("says Collecting… while a graph has under three hours, in Studio's preview", () => {
    const box = draw("activity_graph", { label: "Games · 24 h", collecting: true, scale: [], points: [] }); // prettier-ignore
    expect(box.querySelector(".lanstage-widget__collecting")?.textContent).toBe("Collecting…");
    const bars = draw("activity_graph", { label: "Online · 24 h", points: [{ time_text: "19:00", value: 1, level: 5 }] }); // prettier-ignore
    expect(bars.querySelector(".lanstage-widget__collecting")).toBeNull();
  });
});
