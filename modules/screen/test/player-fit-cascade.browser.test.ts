/// <reference lib="dom" />
/**
 * The fit cascade in a real browser (#1088, docs/plans/issue-1088.md, Task 2; the lead's frame
 * `r2-01-rules-b-fit-cascade`): a list of 1, 5, 12, 24, 60 or 90 items in a Dashboard box and in
 * the Pulse rail grows, scales to the floor, condenses into columns, pages (at most 3, 8 s each)
 * and ends in "+N more", and its text is never cut or too small (readability.mjs, as the screen
 * shots judge it). A nick still too wide at the floor ends in "…".
 */
import { afterAll, describe, expect, it } from "vitest";
import { entry, filled, inBox, poolEntry, start, stateFor, stop } from "./box-fill-kit.js";
import type { Box } from "./box-fill-kit.js";
import { draw, tick } from "./player-browser.js";

const browser = await start();
afterAll(stop);

type Json = Record<string, unknown>;

const NICKS = ["Nova", "Kestrel", "Juno", "Pike", "Vega", "Orion", "Lyra", "Talon", "Ember"];
const nick = (i: number): string => `${NICKS[i % NICKS.length] ?? "Nova"}${i < 9 ? "" : String(i)}`;
const LONG = "ThisNickIsExactlyThirtyTwoChars!";

/** Voice rooms with `n` rooms, as compose sends them. */
function rooms(n: number): Json {
  const base = poolEntry("voice_rooms", 1) as { view: Json & { rooms: Json[] } };
  const room = base.view.rooms[0] ?? {};
  const list = Array.from({ length: n }, (_, i) => ({
    ...room,
    name: `Room ${nick(i)}`,
    member_count: n - i,
  }));
  return { ...base, view: { ...base.view, rooms: list } };
}

/** A leaderboard of `n` players, the first with `first` as its name. */
const board = (n: number, first?: string): Json =>
  entry("leaderboard", {
    title: "Cup standings",
    rows: Array.from({ length: n }, (_, i) => ({
      rank: String(i + 1),
      name: i === 0 && first !== undefined ? first : nick(i),
      points: String(100 - i),
    })),
  });

interface Fit {
  stage: string | null;
  pages: number;
  page: number;
  more: number;
  /** Rows given a page (shown on some page). */
  paged: number;
  /** The "+N more" line's text, where drawn on the page on screen. */
  moreText: string | null;
  /** Names drawn shorter than their text ("…"). */
  cut: string[];
}

const fitOf = (box: Box, holds: Json, ms = 0): Promise<Fit> =>
  inBox(box, { entry: holds }, async (page) => {
    if (ms > 0) await tick(page, ms);
    return page.evaluate(() => {
      const w = document.querySelector<HTMLElement>(".lanstage-widget[data-fit-stage]");
      const rows = [...(w?.querySelectorAll<HTMLElement>(".lanstage-widget__row") ?? [])];
      return {
        stage: w?.dataset.fitStage ?? null,
        pages: Number(w?.dataset.fitPages ?? 0),
        page: Number(w?.dataset.fitPage ?? 0),
        more: Number(w?.dataset.fitMore ?? 0),
        paged: rows.filter(
          (r) =>
            r.dataset.fitPage !== undefined && !r.classList.contains("lanstage-widget__row--more"),
        ).length,
        moreText:
          [...(w?.querySelectorAll<HTMLElement>(".lanstage-widget__row--more") ?? [])]
            .find((m) => m.getClientRects().length > 0)
            ?.textContent.trim() ?? null,
        cut: [...(w?.querySelectorAll<HTMLElement>(".lanstage-widget__name") ?? [])]
          .filter((n) => n.getClientRects().length > 0 && n.scrollWidth > n.clientWidth + 1)
          .map((n) => n.textContent),
      };
    });
  });

const BOXES: Box[] = ["Dashboard box", "Pulse rail"];
const COUNTS = [1, 5, 12, 24, 60, 90];
const CASES = BOXES.flatMap((box) =>
  COUNTS.flatMap((n) => [
    ["voice_rooms", n, box, rooms(n)] as const,
    ["leaderboard", n, box, board(n)] as const,
  ]),
);

describe.skipIf(browser === undefined)("the fit cascade", { timeout: 600_000 }, () => {
  it.each(CASES)("%s with %i items in the %s fits, never cut", async (_type, n, box, holds) => {
    const f = await filled(box, { entry: holds });
    expect(f.problems, "the screen's text, as the screen shots judge it").toEqual([]);
    expect(f.whole, "every part inside its box").toBe(true);
    const fit = await fitOf(box, holds);
    expect(fit.stage, "the cascade ran").not.toBeNull();
    expect(fit.pages).toBeLessThanOrEqual(3);
    // "+N more" counts exactly what no page shows.
    expect(fit.paged + fit.more).toBe(n);
    if (fit.more > 0) expect(fit.stage).toBe("more");
  });

  it("90 players end in +N more on the last page, and the pages turn every 8 s", async () => {
    const first = await fitOf("Dashboard box", board(90));
    expect(first).toMatchObject({ stage: "more", pages: 3, page: 0 });
    expect(first.moreText).toBeNull();
    const next = await fitOf("Dashboard box", board(90), 8000);
    expect(next.page).toBe(1);
    const last = await fitOf("Dashboard box", board(90), 16000);
    expect(last.page).toBe(2);
    expect(last.moreText).toBe(`+${String(last.more)} more`);
  });

  it("new scores for the same 90 players keep the pages, the dots and the +N more line", async () => {
    const seen = await inBox("Dashboard box", { entry: board(90) }, async (page) => {
      // The same count, other names: the shown widget is redrawn in place.
      await draw(page, stateFor("Dashboard box", { entry: board(90, "Renamed") }));
      await tick(page, 16000);
      return page.evaluate(() => {
        const w = document.querySelector<HTMLElement>(".lanstage-widget[data-fit-stage]");
        const more = [...(w?.querySelectorAll<HTMLElement>(".lanstage-widget__row--more") ?? [])];
        return {
          pages: Number(w?.dataset.fitPages ?? 0),
          dots: w?.querySelectorAll(".lanstage-fit-dots").length ?? 0,
          more: more.some((m) => m.getClientRects().length > 0),
          // Every player on a page or in the "+N more" count, as before the redraw.
          accounted:
            [...(w?.querySelectorAll<HTMLElement>(".lanstage-widget__row:not(.lanstage-widget__row--more)") ?? [])].filter((r) => r.dataset.fitPage !== undefined).length + Number(w?.dataset.fitMore ?? 0), // prettier-ignore
        };
      });
    });
    expect(seen).toEqual({ pages: 3, dots: 1, more: true, accounted: 90 });
  });

  it("the 32-character nick ends in … at the floor, and only it", async () => {
    const fit = await fitOf("Pulse rail", board(5, LONG));
    expect(fit.cut).toEqual([LONG]);
    const short = await fitOf("Pulse rail", board(5));
    expect(short.cut).toEqual([]);
  });
});
