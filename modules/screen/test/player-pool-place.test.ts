/**
 * The player's pool rules (contracts/screen.md, The pool; #923 D10, D11): one widget once a
 * screen, the larger box first, without two of a kind in a row where it can; and news taking the
 * next turn of the box that turns first.
 */
import { describe, expect, it } from "vitest";
import { KINDS, placedOnce } from "../player/src/pool-place.js";
import { newsTurns } from "../player/src/news.js";
import { setTimes } from "../player/src/times.js";
import { turnShown } from "../player/src/turns.js";
import type { Choice } from "../player/src/turns.js";
import type { Region, ScreenState } from "../player/src/state.js";
import { POOL } from "../src/compose/pool.js";

const view = { qr: null, stale: false, empty: false };
const w = (widget: string, dwell = 40, extra: Record<string, unknown> = {}) => ({
  widget,
  dwell_seconds: dwell,
  view: { ...view, ...extra },
});
const region = (
  id: string,
  role: string | null,
  widgets: ReturnType<typeof w>[],
  columns = 4,
  rotation = "director",
): Region => ({
  id,
  role,
  area: { column: 1, row: 1, columns, rows: 5 },
  layer: 0,
  rotation,
  order: widgets.map((_, i) => i),
  cycle_started_at: "2026-03-14T18:00:00Z",
  idle: "logo",
  idle_view: null,
  widgets,
  claim: null,
});
const state = {
  tenant: { time_zone: "UTC" },
  zone: { key: "main" },
  theme: { logo_url: null, templates: [] },
} as unknown as ScreenState;
const NOW = Date.parse("2026-03-14T18:00:10Z");
const turn = (r: Region, i: number) => turnShown(r, i, state, NOW) ?? null;
const types = (choices: Choice[]) =>
  choices.map((c) => (typeof c === "object" && c !== null ? c.type : c));

describe("one widget once a screen", () => {
  it("sends the smaller box on to its next turn that no larger box shows", () => {
    const big = region("online", null, [w("stats"), w("photo")], 8);
    const small = region("voice", null, [w("stats"), w("top_games")], 4);
    const out = placedOnce([small, big], [turn(small, 0), turn(big, 0)], state, turn, 0);
    expect(types(out)).toEqual(["top_games", "stats"]);
  });

  it("avoids the kind of its own previous turn when another is free", () => {
    const big = region("online", null, [w("stats")], 8);
    const small = region("voice", null, [w("now_playing"), w("stats"), w("top_games"), w("photo")]);
    const out = placedOnce([big, small], [turn(big, 0), turn(small, 1)], state, turn, 0);
    // After now_playing (games), not top_games (games): the photo.
    expect(types(out)).toEqual(["stats", "photo"]);
  });

  it("tells two graphs apart by what they draw, but never shows one graph twice (#987)", () => {
    const graph = (label: string) => w("activity_graph", 40, { label });
    const big = region("online", null, [graph("Online · 24 h")], 8);
    const voice = region("voice", null, [graph("In voice · whole event")]);
    const again = region("right_now", null, [graph("Online · 24 h")]);
    const out = placedOnce([big, voice, again], [turn(big, 0), turn(voice, 0), turn(again, 0)], state, turn, 0); // prettier-ignore
    expect(types(out).slice(0, 2)).toEqual(["activity_graph", "activity_graph"]);
    expect(typeof out[2] === "object" && out[2]?.key.startsWith("idle:")).toBe(true);
  });

  it("tells the bars and the area of one label apart (#1257)", () => {
    const bars = region("online", null, [w("activity_graph", 40, { label: "Online · 24 h", type: "bars" })], 8); // prettier-ignore
    const area = region("voice", null, [w("activity_graph", 40, { label: "Online · 24 h", type: "area" })]); // prettier-ignore
    const out = placedOnce([bars, area], [turn(bars, 0), turn(area, 0)], state, turn, 0);
    expect(types(out)).toEqual(["activity_graph", "activity_graph"]);
  });

  it("picks the first free turn of its order when its own turn is not in the order (#1193)", () => {
    const big = region("online", null, [w("stats")], 8);
    const small = { ...region("voice", null, [w("stats"), w("now_playing"), w("top_games"), w("photo")]), order: [1, 2, 3] }; // prettier-ignore
    const out = placedOnce([big, small], [turn(big, 0), turn(small, 0)], state, turn, 0);
    // No turn came before one outside the order: not order[len - 2] (top_games, games), so
    // now_playing is not skipped for being of that kind.
    expect(types(out)).toEqual(["stats", "now_playing"]);
  });

  it("falls back to the box's idle choice when nothing is left, and leaves claims alone", () => {
    const big = region("online", null, [w("stats")], 8);
    const small = region("voice", null, [w("stats")]);
    const out = placedOnce([big, small], [turn(big, 0), turn(small, 0)], state, turn, 0);
    expect(typeof out[1] === "object" && out[1]?.key.startsWith("idle:")).toBe(true);
  });

  it("shows the logo when a displaced box's idle countdown is already shown (#1257)", () => {
    const big = region("online", null, [w("countdown")], 8);
    const next = { widget: "countdown", view: { ...view, title: "Finals" } };
    const small = { ...region("voice", null, [w("countdown")]), idle: "next", idle_view: next };
    const out = placedOnce([big, small], [turn(big, 0), turn(small, 0)], state, turn, 0);
    expect(types(out)).toEqual(["countdown", "logo"]);
  });

  it("takes the box's place in a cycle that repeats a widget from the clock", () => {
    const big = region("online", null, [w("stats")], 8);
    const small = region("voice", null, [w("stats"), w("photo"), w("top_games")]);
    small.order = [0, 1, 0, 2];
    // 160 s a cycle: at 90 s the box is on its second turn of stats, whose previous turn is the photo.
    const now = Date.parse("2026-03-14T18:00:00Z") + 90_000 + 160_000 * 3;
    const at = (r: Region, i: number) => turnShown(r, i, state, now) ?? null;
    const out = placedOnce([big, small], [at(big, 0), at(small, 0)], state, at, now);
    expect(types(out)).toEqual(["stats", "top_games"]);
  });

  it("keeps its kinds in step with the server's pool", () => {
    for (const p of POOL) expect(KINDS[p.widget]).toBe(p.kind);
  });
});

describe("news", () => {
  const newsAt = "2026-03-14T18:00:05Z";
  // The hero turns at 18:00:45, the rail at 18:00:40: the rail turns first.
  const hero = region("hero", "hero", [w("countdown", 45), w("photo", 45)], 8);
  const board = w("leaderboard", 40, {});
  const rail = region("rail", "rail", [
    w("agenda_now"),
    w("stats"),
    { ...board, news_at: newsAt } as never,
  ]);

  it("takes the next turn of the box that turns first, for that turn only", () => {
    const at = (s: number) => Date.parse(`2026-03-14T18:00:${String(s).padStart(2, "0")}Z`);
    const choose = (t: number) =>
      types(
        newsTurns(
          [hero, rail],
          [turnShown(hero, 0, state, t) ?? null, turnShown(rail, 0, state, t) ?? null],
          "main",
          t,
          (r, i) => turnShown(r, i, state, t) ?? null,
        ),
      );
    expect(choose(at(30))[1]).toBe("agenda_now");
    expect(choose(at(41))[1]).toBe("leaderboard");
    expect(choose(at(41))[0]).toBe("countdown");
    expect(choose(Date.parse("2026-03-14T18:02:01Z"))[1]).toBe("agenda_now");
  });

  it("is news for the event's news_seconds (#1486): 30 s ends before the rail's turn", () => {
    const t = Date.parse("2026-03-14T18:00:41Z");
    const choose = () =>
      types(
        newsTurns(
          [hero, rail],
          [turnShown(hero, 0, state, t) ?? null, turnShown(rail, 0, state, t) ?? null],
          "main",
          t,
          (r, i) => turnShown(r, i, state, t) ?? null,
        ),
      )[1];
    try {
      setTimes({ news_seconds: 30 });
      expect(choose()).not.toBe("leaderboard");
    } finally {
      setTimes(undefined);
    }
    expect(choose()).toBe("leaderboard");
  });

  it("does nothing once 90 s have passed, or for a widget already on the screen", () => {
    const late = region("rail", "rail", [
      w("agenda_now"),
      w("stats"),
      { ...board, news_at: "2026-03-14T17:58:00Z" } as never,
    ]);
    const t = Date.parse("2026-03-14T18:00:41Z");
    const out = newsTurns(
      [hero, late],
      [turnShown(hero, 0, state, t) ?? null, turnShown(late, 0, state, t) ?? null],
      "main",
      t,
      (r, i) => turnShown(r, i, state, t) ?? null,
    );
    expect(types(out)[1]).not.toBe("leaderboard");
    const shownAlready = region("rail", "rail", [
      { ...board, news_at: newsAt } as never,
      w("stats"),
    ]);
    const out2 = newsTurns(
      [hero, shownAlready],
      [turnShown(hero, 0, state, t) ?? null, turnShown(shownAlready, 1, state, t) ?? null],
      "main",
      t,
      (r, i) => turnShown(r, i, state, t) ?? null,
    );
    expect(types(out2)[1]).toBe("stats");
  });
});
