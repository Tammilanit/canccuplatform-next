/// <reference lib="dom" />
/**
 * The tournament's quiet marks as Chromium draws them (#1495, drawing 11). Panel 7: a cancelled
 * session in now and next strikes only its name and time, in the muted tone; "cancelled" is not
 * struck, in the tone the countdown's struck line gives it. Panel 6: the standings' "corrected" is
 * the kit's small chip beside the heading where it fits, else the muted line under it.
 */
import { afterAll, describe, expect, it } from "vitest";
import { entry, inBox, start, stop } from "./box-fill-kit.js";
import type { State } from "./box-fill-kit.js";

const browser = await start();
afterAll(stop);

const row = (name: string, state: string, at: string) => ({ id: name, name, state, state_text: (state[0]?.toUpperCase() ?? "") + state.slice(1), starts_at: at, starts_text: at.slice(11, 16), ends_text: null, location: null, delay_minutes: 0 }); // prettier-ignore
const NOW_NEXT = entry("agenda_now", {
  title: "Now and next",
  heading: "Coming next",
  items: [row("Space Duel Heat 3", "cancelled", "2026-11-21T18:15:00Z"), row("Tower Siege Heat 4", "next", "2026-11-21T19:10:00Z")], // prettier-ignore
  later: [],
});
const COUNTDOWN = entry("countdown", {
  label: "Tower Siege Heat 4",
  target_at: "2026-11-21T19:10:00Z",
  struck: { label: "Space Duel Heat 3", state: "cancelled", state_text: "cancelled" },
});

/** Each part's struck line and colour: `sel` under the shown widget of the rail. */
const looks = (sel: string[]) =>
  sel.map((s) => {
    const el = document.querySelector(`.lanstage-region--rail .lanstage-widget.lanstage-is-active ${s}`); // prettier-ignore
    if (el === null) return [s, null];
    const cs = getComputedStyle(el);
    return [s, cs.textDecorationLine, cs.color];
  });

describe.skipIf(browser === undefined)("a cancelled row", { timeout: 120_000 }, () => {
  it("strikes the name and time only, muted, and says cancelled in the countdown's tone", async () => {
    const parts = [".lanstage-widget__row--cancelled", ".lanstage-widget__row--cancelled .lanstage-widget__name", ".lanstage-widget__row--cancelled .lanstage-widget__starts", ".lanstage-widget__row--cancelled .lanstage-widget__state"]; // prettier-ignore
    const row = await inBox("Pulse rail", { entry: NOW_NEXT }, (page) => page.evaluate(looks, parts)); // prettier-ignore
    const line = await inBox("Pulse rail", { entry: COUNTDOWN }, (page) => page.evaluate(looks, [".lanstage-widget__struck-name", ".lanstage-widget__struck-state"])); // prettier-ignore
    const [li, name, starts, state] = row;
    expect(li?.[1]).toBe("none");
    expect(name?.[1]).toBe("line-through");
    expect(starts?.[1]).toBe("line-through");
    expect(state?.[1]).toBe("none");
    expect(name?.[2]).toBe(line[0]?.[2]);
    expect(state?.[2]).toBe(line[1]?.[2]);
  });
});

const board = (title: string) =>
  entry("leaderboard", {
    title,
    corrected: true,
    rows: [
      { rank: 1, name: "Demo Player", points: 21 },
      { rank: 2, name: "Player Two", points: 20 },
    ],
  });

/** The rail's widget moved into the Pulse's small box beside the QR (2 × 4 cells). */
function inSmallBox(state: State): void {
  const regions = state.regions as { id: string; widgets: unknown[]; order: number[] }[];
  const rail = regions.find((r) => r.id === "rail");
  const small = regions.find((r) => r.id === "venue_rail");
  if (rail === undefined || small === undefined) throw new Error("no rail or venue_rail");
  [small.widgets, small.order, rail.widgets, rail.order] = [rail.widgets, [0], [], []];
}

/** Where the chip sits against the heading's words and the box, as drawn. */
const chipOf = (id: string) => {
  const w = document.querySelector(`.lanstage-region--${id} > .lanstage-widget--leaderboard`);
  if (w === null) throw new Error("no standings");
  const chip = w.querySelector<HTMLElement>(".lanstage-widget__corrected");
  const title = w.querySelector(".lanstage-widget__title");
  if (chip === null || title === null) throw new Error("no chip or heading");
  const range = document.createRange();
  range.selectNodeContents(title);
  const words = [...range.getClientRects()];
  const c = chip.getBoundingClientRect();
  const box = w.getBoundingClientRect();
  return {
    line: w.hasAttribute("data-corrected-line"),
    bordered: getComputedStyle(chip).borderTopStyle !== "none",
    besideWords: words.some((r) => r.bottom > c.top && r.top < c.bottom) && words.every((r) => r.right < c.left), // prettier-ignore
    underWords: words.every((r) => r.bottom <= c.top + 1),
    inBox: c.left >= box.left && c.right <= box.right && c.top >= box.top,
  };
};

describe.skipIf(browser === undefined)("the standings corrected", { timeout: 120_000 }, () => {
  it("is the kit's chip on the heading's line where it fits", async () => {
    const at = await inBox("Pulse rail", { entry: board("Standings") }, (page) => page.evaluate(chipOf, "rail")); // prettier-ignore
    expect(at).toEqual({ line: false, bordered: true, besideWords: true, underWords: false, inBox: true }); // prettier-ignore
  });

  it("is the muted line under a heading that leaves it no room", async () => {
    const at = await inBox("Pulse rail", { entry: board("Demo Cup Winter Season standings") }, (page) => page.evaluate(chipOf, "venue_rail"), "", inSmallBox); // prettier-ignore
    expect(at).toMatchObject({ line: true, bordered: false, underWords: true, inBox: true });
  });
});
