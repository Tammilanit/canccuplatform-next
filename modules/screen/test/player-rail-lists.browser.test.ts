/// <reference lib="dom" />
/**
 * The lists the fit cascade fills a Pulse rail with (#1088; the lead's check of the sparse shot):
 * Top games in the rail drew two rows over a tall box, as rail.css stopped every rail widget's
 * rows at two. A list now draws the rows its box holds; the run of show's rows still stop short.
 */
import { afterAll, describe, expect, it } from "vitest";
import { inBox, poolEntry, start, stop } from "./box-fill-kit.js";

const browser = await start();
afterAll(stop);

describe.skipIf(browser === undefined)("lists in the Pulse rail", { timeout: 60_000 }, () => {
  it("Top games draws the rows its box holds, more than two", async () => {
    const rows = await inBox("Pulse rail", { entry: poolEntry("top_games", 6) }, (page) =>
      page.evaluate(
        () =>
          [...document.querySelectorAll(".lanstage-region--rail .lanstage-widget__row")].filter(
            (r) =>
              r.getClientRects().length > 0 && !r.classList.contains("lanstage-widget__row--more"),
          ).length,
      ),
    );
    expect(rows).toBeGreaterThan(2);
  });
});
