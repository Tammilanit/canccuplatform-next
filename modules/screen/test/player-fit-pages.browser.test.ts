/// <reference lib="dom" />
/**
 * Every page of a paged list keeps its names whole (#1188): a row's rank and points take its own
 * grid's width, and "27" is wider than "1", so a name cell on a later page is narrower than the
 * first row's. The stack's guard checks only the page on screen at its moment, which is how a cut
 * on the third page of the arcade 2560 × 1440 board failed one run in three.
 */
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import type { Box } from "./box-fill-kit.js";
import { WIDE_FONT, inBox, start, stop } from "./box-fill-kit.js";
import { tick } from "./player-browser.js";
import { NICK, fitEntry } from "./stack/fit-sweep.mjs";

const browser = await start();
afterAll(stop);

const GEOMETRY =
  ":root{--lanstage-radius:14px;--lanstage-border-width:2px;--lanstage-gap:1rem;--lanstage-safe-inset:48px}";
/** A rank in the wide display face, as Arcade sets its figures: two digits take twice one. */
const WIDE_RANKS = ".lanstage-widget__rank{font-family:var(--lanstage-font-display)}";

/** The names cut on each page of the board in the right_now box, its pages turned by the clock. */
async function cutPerPage(page: Page): Promise<string[][]> {
  const read = () =>
    page.evaluate(() => {
      const box = document.querySelector<HTMLElement>(".lanstage-region--right_now > .lanstage-widget--leaderboard"); // prettier-ignore
      if (box === null) throw new Error("no leaderboard");
      const shown = [...box.querySelectorAll<HTMLElement>(".lanstage-widget__row:not([data-fit-away], .lanstage-widget__row--off) .lanstage-widget__name")]; // prettier-ignore
      const cut = shown.filter((n) => n.getClientRects().length > 0 && n.scrollWidth > n.clientWidth + 1); // prettier-ignore
      return { pages: Number(box.dataset.fitPages ?? 1), cut: cut.map((n) => n.textContent) };
    });
  const first = await read();
  const pages = [first.cut];
  for (let i = 1; i < first.pages; i++) {
    await tick(page, 8000);
    pages.push((await read()).cut);
  }
  return pages;
}

describe.skipIf(browser === undefined)("a paged list", { timeout: 120_000 }, () => {
  for (const box of ["Dashboard box", "Dashboard grown box"] as Box[])
    it(`${box}: the 90-row board cuts no name but the nick, on any page`, async () => {
      const pages = await inBox(
        box,
        { entry: fitEntry("leaderboard", 90, NICK) },
        cutPerPage,
        GEOMETRY + (await WIDE_FONT) + WIDE_RANKS,
      );
      expect(pages.length).toBeGreaterThan(1);
      expect(pages.flat().filter((name) => name !== NICK)).toEqual([]);
    });
});
