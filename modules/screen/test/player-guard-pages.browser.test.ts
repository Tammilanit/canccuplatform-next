/// <reference lib="dom" />
/**
 * The layout guard checks every page of a paged list (#1204): a name cut only on a later page hid
 * from a guard that checked the page up at its moment (#1188, one run in three). The board's pages
 * turn here by the test page's clock, as the stack's guard turns them by the screen's.
 */
import { layoutProblems } from "@lanstage/ui/layout-guard.js";
import type { LayoutProblem } from "@lanstage/ui/layout-guard.js";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { BOXES, WIDE_FONT, inBox, start, stop } from "./box-fill-kit.js";
import { tick } from "./player-browser.js";
import { fitEntry } from "./stack/fit-sweep.mjs";
import { PAGE_MS, laterPageProblems, onPage, pagedBoxes } from "./stack/guard-pages.mjs";

const browser = await start();
afterAll(stop);

const inPage: () => LayoutProblem[] = layoutProblems;
const GEOMETRY =
  ":root{--lanstage-radius:14px;--lanstage-border-width:2px;--lanstage-gap:1rem;--lanstage-safe-inset:48px}";

/** The board's names on the page after the one up cut short with no "…", as #1188's were. */
async function cutOnNextPage(page: Page): Promise<void> {
  const [board] = await page.evaluate(pagedBoxes);
  if (board === undefined) throw new Error("the board is not paged");
  const next = String((board.page + 1) % board.pages);
  await page.addStyleTag({
    content: `.lanstage-widget[data-fit-page="${next}"] .lanstage-widget__name{max-width:2em;overflow:hidden!important;text-overflow:clip!important}`, // prettier-ignore
  });
}

/** The guard's problems on the page up, and on the board's later pages. */
const guarded = (page: Page) =>
  async (): Promise<{ first: LayoutProblem[]; later: { check: string; detail: string }[] }> => {
    await cutOnNextPage(page);
    const shown = await page.evaluate(pagedBoxes);
    const first = (await page.evaluate(inPage)).map((p) => onPage(p, shown));
    const later = await laterPageProblems(page, first, {
      turn: (p) => tick(p, PAGE_MS),
      settle: () => Promise.resolve(),
      check: (p) => p.evaluate(inPage),
    });
    return { first, later };
  }; // prettier-ignore

describe.skipIf(browser === undefined)("the guard on a paged list", { timeout: 120_000 }, () => {
  it("finds a name cut on the next page, which the page up does not show", async () => {
    const { first, later } = await inBox(
      "Dashboard box",
      { entry: fitEntry("leaderboard", 90) },
      (page) => guarded(page)(),
      GEOMETRY + (await WIDE_FONT),
    );
    // The harness sets no theme's gutters, so its boxes reach out of their places: only cuts count.
    expect(first.filter((p) => p.box === BOXES["Dashboard box"].id && p.check === "cut")).toEqual(
      [],
    );
    expect(later.filter((p) => p.check === "cut").length).toBeGreaterThan(0);
    expect(later.every((p) => /^page 2\/\d+: /.test(p.detail))).toBe(true);
  });

  it("names nothing on a board whose every page is whole", async () => {
    const { later } = await inBox(
      "Dashboard box",
      { entry: fitEntry("leaderboard", 90) },
      async (page) => {
        const first = await page.evaluate(inPage);
        return {
          later: await laterPageProblems(page, first, {
            turn: (p) => tick(p, PAGE_MS),
            settle: () => Promise.resolve(),
            check: (p) => p.evaluate(inPage),
          }),
        };
      },
      GEOMETRY + (await WIDE_FONT),
    );
    expect(later).toEqual([]);
  });
});
