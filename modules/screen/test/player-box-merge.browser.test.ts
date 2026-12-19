/// <reference lib="dom" />
/**
 * The Dashboard's column merge in a real browser (#1088, docs/plans/issue-1088.md, Task 6 and
 * Question 1; the lead's frame `01-rules-c-box-merge`): a list too long for its box takes the
 * cells of the box stacked on it while that box shows nothing, and gives them back when it fits
 * its own box again or the box above has something to show. A short list stays in its box.
 */
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { VIEWS, entry, inBox, start, stateFor, stop } from "./box-fill-kit.js";
import type { State } from "./box-fill-kit.js";
import { draw, tick } from "./player-browser.js";

const browser = await start();
afterAll(stop);

/** A leaderboard of `n` players. */
const board = (n: number) =>
  entry("leaderboard", {
    title: "Cup standings",
    rows: Array.from({ length: n }, (_, i) => ({
      rank: String(i + 1),
      name: `Player ${String(i + 1)}`,
      points: String(100 - i),
    })),
  });

/** The Dashboard box's partner: a box over its columns right above it, showing `shows`. */
const above =
  (shows: "nothing" | "countdown") =>
  (s: State): void => {
    s.regions.push({
      ...structuredClone(s.regions.find((r) => r.id === "right_now")),
      id: "online",
      role: null,
      area: { column: 5, row: 2, columns: 4, rows: 5 },
      widgets: shows === "nothing" ? [] : [VIEWS.countdown()],
      order: shows === "nothing" ? [] : [0],
      rotation: "sequence",
      idle: "blank",
      idle_view: null,
      claim: null,
    });
  };

/**
 * A three-high stack over the Dashboard box's columns (#1121; Pulse portrait's hero, rail and
 * Right now): a box above showing `top`, the list's box between, and an empty box below.
 */
const stack =
  (top: "nothing" | "countdown") =>
  (s: State): void => {
    above(top)(s);
    const list = s.regions.find((r) => r.id === "right_now");
    const online = s.regions.find((r) => r.id === "online");
    if (list === undefined || online === undefined) throw new Error("no stack");
    online.area = { column: 5, row: 2, columns: 4, rows: 3 };
    list.area = { column: 5, row: 5, columns: 4, rows: 4 };
    s.regions.push({
      ...structuredClone(online),
      id: "lower",
      area: { column: 5, row: 9, columns: 4, rows: 3 },
      widgets: [],
      order: [],
    });
  };

interface Placed {
  area: string;
  stage: string | null;
  /** The box above drawn, not hidden under the merged box. */
  aboveShown: boolean;
  /** The box below (`stack`'s), likewise. */
  belowShown: boolean;
}

const placed = (page: Page): Promise<Placed> =>
  page.evaluate(() => {
    const own = document.querySelector<HTMLElement>(".lanstage-region--right_now");
    const shown = (id: string) => {
      const partner = document.querySelector<HTMLElement>(`.lanstage-region--${id}`);
      return partner !== null && getComputedStyle(partner).visibility !== "hidden";
    };
    return {
      area: own?.style.getPropertyValue("grid-area") ?? "",
      stage: own?.querySelector<HTMLElement>("[data-fit-stage]")?.dataset.fitStage ?? null,
      aboveShown: shown("online"),
      belowShown: shown("lower"),
    };
  });

const HALF = "7 / 5 / span 5 / span 4";
const COLUMN = "2 / 5 / span 10 / span 4";

describe.skipIf(browser === undefined)("the column merge", { timeout: 120_000 }, () => {
  it("a list too long for its box takes the column of the empty box above it", async () => {
    const m = await inBox("Dashboard box", { entry: board(24) }, placed, "", above("nothing"));
    expect(m).toMatchObject({ area: COLUMN, aboveShown: false });
  });

  it("a short list stays in its own box, and grows there", async () => {
    const m = await inBox("Dashboard box", { entry: board(3) }, placed, "", above("nothing"));
    expect(m).toMatchObject({ area: HALF, stage: "grow", aboveShown: true });
  });

  it("never takes a box with something to show", async () => {
    const m = await inBox("Dashboard box", { entry: board(24) }, placed, "", above("countdown"));
    expect(m).toMatchObject({ area: HALF, aboveShown: true });
  });

  it("in a three-high stack, merges with the empty box below when the one above is full", async () => {
    const m = await inBox("Dashboard box", { entry: board(24) }, placed, "", stack("countdown"));
    expect(m).toMatchObject({
      area: "5 / 5 / span 7 / span 4",
      aboveShown: true,
      belowShown: false,
    });
  });

  it("in a three-high stack, still takes the empty box above first", async () => {
    const m = await inBox("Dashboard box", { entry: board(24) }, placed, "", stack("nothing"));
    expect(m).toMatchObject({
      area: "2 / 5 / span 7 / span 4",
      aboveShown: false,
      belowShown: true,
    });
  });

  it("gives the cells back when the list fits its own box again", async () => {
    const m = await inBox(
      "Dashboard box",
      { entry: board(24) },
      async (page) => {
        const short = stateFor("Dashboard box", { entry: board(3) });
        above("nothing")(short);
        await draw(page, short);
        await tick(page, 1000);
        return placed(page);
      },
      "",
      above("nothing"),
    );
    expect(m).toMatchObject({ area: HALF, aboveShown: true });
  });

  it("gives the cells back when the box above gets something to show", async () => {
    const m = await inBox(
      "Dashboard box",
      { entry: board(24) },
      async (page) => {
        const shown = stateFor("Dashboard box", { entry: board(24) });
        above("countdown")(shown);
        await draw(page, shown);
        await tick(page, 1000);
        return placed(page);
      },
      "",
      above("nothing"),
    );
    expect(m).toMatchObject({ area: HALF, aboveShown: true });
  });
});
