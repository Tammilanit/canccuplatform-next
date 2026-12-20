// @vitest-environment happy-dom
/**
 * A box redrawn in place ends as a fresh draw of the same data (#1148): the marks each after-draw
 * pass leaves on the box it fitted go with the data they were measured for. happy-dom lays nothing
 * out, so the passes write nothing here: each case puts its pass's marks on the box by hand and
 * the redraw must leave the box as a fresh draw leaves it. A mark no pass writes yet stands for the
 * next pass. The header's centre line writes its key even unlaid, so it shows only where it
 * measures: test/player-redraw-in-place.browser.test.ts, which runs every pass for real.
 */
import { describe, expect, it } from "vitest";
import { Screen } from "../src/screen.js";
import type { Region } from "../src/state.js";
import { screenState } from "./fake.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");
const host = { serverNow: () => T0, reducedMotion: () => false };

type Json = Record<string, unknown>;

function region(role: string, widget: string, view: Json): Region {
  return {
    id: role,
    role,
    area: { column: 1, row: 1, columns: 6, rows: 6 },
    layer: 0,
    rotation: "sequence",
    order: [0],
    cycle_started_at: new Date(T0).toISOString(),
    idle: "logo",
    idle_view: null,
    widgets: [
      { widget, template: null, dwell_seconds: 30, view: { qr: null, stale: false, empty: false, ...view } }, // prettier-ignore
    ],
    claim: null,
  };
}

const draw = (screen: Screen, r: Region) =>
  screen.draw(
    screenState({
      layout: { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } },
      regions: [r],
      display: { motion: "none", drift: false },
    }),
  );

const games = (prefix: string) => ({
  available: true,
  games: [1, 2, 3].map((i) => ({ game_id: `g_${String(i)}`, name: `${prefix} ${String(i)}`, players: 9 - i })), // prettier-ignore
  others: { players: prefix.length },
});
const top = (prefix: string) => ({
  window_hours: 96,
  games: [1, 2].map((i) => ({ game_id: `g_${String(i)}`, name: `${prefix} ${String(i)}`, rank: i, hours: 10, level: 1, move: "flat" })), // prettier-ignore
});
const board = (prefix: string) => ({
  title: "Cup",
  rows: [1, 2, 3].map((i) => ({ rank: String(i), name: `${prefix}${String(i)}`, points: "9" })),
});
const chip = (text: string) => ({ kind: "food", label: "Food", text, time: "20:00", detail: null, at: "2026-03-14T20:00:00Z" }); // prettier-ignore
const clock = (text: string) => ({ iso: "", time: "18:00", date: "Sat 14 Mar", chips: [chip(text)] }); // prettier-ignore

/** What each pass leaves on the box it fitted: its attributes, and a style property or none. */
const PASSES: [string, string, string, Json, Json, Record<string, string>, string?][] = [
  [
    "rows fit and its Other games count",
    "rail",
    "now_playing",
    games("Demo"),
    games("Other"),
    { "data-rows-fit": "640x480:3:0", "data-others": "4", "data-rows-tight": "" },
  ],
  [
    "rows grow",
    "rail",
    "top_games",
    top("Demo"),
    top("Other"),
    { "data-rows-grow": "640x480:2", "data-rows-grown": "" },
  ],
  ["the cascade's fit key and page", "rail", "leaderboard", board("Nova"), board("Vega"),
    { "data-fit-key": "640x480:3:0:0", "data-fit-page": "1", "data-fit-stage": "page", "data-fit-pages": "2", "data-fit-more": "0", "data-fit-lean": "", "data-fit-columns": "" }, "--lanstage-fit-step"], // prettier-ignore
  ["the header chips", "header", "clock", clock("Order closes"), clock("Orders open"),
    { "data-chips-key": "640:1:0:0:0", "data-chips-lean": "", "data-chips-small": "", "data-chips-none": "" }], // prettier-ignore
  ["a text fit and the marks' room", "rail", "agenda_now", { title: "Now", items: [{ name: "Dinner", state: "now" }] }, { title: "Now", items: [{ name: "Dinner, moved", state: "now" }] }, // prettier-ignore
    { "data-fit": "k", "data-lanstage-under": "1", "data-lanstage-down": "2", "data-no-details": "", "data-marks-fit": "640x480", "data-marks-over": "640x480" }, "--lanstage-fit"], // prettier-ignore
  [
    "a pass not written yet",
    "rail",
    "agenda_now",
    { title: "Now", items: [] },
    { title: "Later", items: [] },
    { "data-next-pass": "key" },
    "--lanstage-next-pass",
  ],
];

/** The box's attributes, its classes apart (the screen's own, kept as they are). */
const marksOf = (box: Element | null): Record<string, string> =>
  Object.fromEntries(
    [...(box?.attributes ?? [])].filter((a) => a.name !== "class").map((a) => [a.name, a.value]),
  );

describe("a redraw in place", () => {
  it.each(PASSES)(
    "drops what %s left on the box, as a fresh draw has none of it",
    (_, role, widget, first, second, marks, style) => {
      const screen = new Screen(host);
      draw(screen, region(role, widget, first));
      const box = screen.root.querySelector<HTMLElement>(".lanstage-widget");
      if (box === null) throw new Error("no box drawn");
      for (const [name, value] of Object.entries(marks)) box.setAttribute(name, value);
      if (style !== undefined) box.style.setProperty(style, "2");
      draw(screen, region(role, widget, second));
      // In place: the same box, with the new data in it.
      expect(screen.root.querySelector(".lanstage-widget")).toBe(box);
      const fresh = new Screen(host);
      draw(fresh, region(role, widget, second));
      const want = fresh.root.querySelector(".lanstage-widget");
      expect(box.innerHTML).toBe(want?.innerHTML);
      expect(marksOf(box)).toEqual(marksOf(want));
      expect(box.className).toBe(want?.className);
    },
  );

  it("keeps a fade still under way", () => {
    const screen = new Screen(host);
    const view = (name: string) => ({ title: "Now", items: [{ name, state: "now" }] });
    draw(screen, region("rail", "agenda_now", view("Dinner")));
    const box = screen.root.querySelector<HTMLElement>(".lanstage-widget");
    box?.classList.add("lanstage-slot--in", "lanstage-slot--hold");
    draw(screen, region("rail", "agenda_now", view("Dinner, moved")));
    expect(box?.classList.contains("lanstage-slot--in")).toBe(true);
    expect(box?.classList.contains("lanstage-slot--hold")).toBe(true);
    expect(box?.classList.contains("lanstage-is-active")).toBe(true);
  });
});
