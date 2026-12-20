/// <reference lib="dom" />
/**
 * Who plays, on Playing now's banners (#1088, the product owner's fix-round comment): a nick is
 * never cut. Where the line has no room for the second nick, it folds into "+N" ("Kestrel +3", not
 * "Kestrel, Ve… +2"); only a first nick too wide for the line alone ends in "…".
 */
import { afterAll, describe, expect, it } from "vitest";
import type { Box } from "./box-fill-kit.js";
import { entry, inBox, start, stop } from "./box-fill-kit.js";
import { synthwaveCss } from "./player-browser.js";
import { playingGames } from "./stack/playing-fixture.mjs";

const browser = await start();
afterAll(stop);

interface Who {
  game: string;
  players: number;
  nicks: string;
  more: number;
  cut: boolean;
}

const whoLines = (box: Box, css: string): Promise<Who[]> =>
  inBox(
    box,
    { entry: entry("now_playing", { available: true, games: playingGames(8) }) },
    (page) =>
      page.evaluate(() =>
        [
          ...document.querySelectorAll<HTMLElement>(
            ".lanstage-widget--now_playing .lanstage-widget__row",
          ),
        ]
          .filter((r) => r.getClientRects().length > 0 && r.querySelector(".lanstage-widget__who"))
          .map((r) => {
            // The line's shown form: the two nicks, or the folded one (who-fit.ts).
            const seen = (sel: string) =>
              [...r.querySelectorAll<HTMLElement>(sel)].find((e) => e.getClientRects().length > 0) ?? null; // prettier-ignore
            const nicks = seen(".lanstage-widget__nicks");
            const more = seen(".lanstage-widget__more");
            return {
              game: r.querySelector(".lanstage-widget__name")?.textContent ?? "",
              players:
                parseFloat(r.querySelector(".lanstage-widget__meta")?.textContent ?? "") || 0,
              nicks: nicks?.textContent ?? "",
              more: more === null ? 0 : Number(more.textContent.slice(1)),
              cut: nicks !== null && nicks.scrollWidth > nicks.clientWidth + 1,
            };
          }),
      ),
    css,
  );

const BOXES: Box[] = ["Dashboard box", "Dashboard hero", "Pulse rail", "Pulse hero"];

describe.skipIf(browser === undefined)("who plays", { timeout: 120_000 }, () => {
  it.each(BOXES)("in the %s in Synthwave: no nick cut, the rest in +N", async (box) => {
    const lines = await whoLines(box, await synthwaveCss());
    expect(lines.length, "banners with a who line").toBeGreaterThan(0);
    for (const w of lines) {
      const shown = w.nicks === "" ? 0 : w.nicks.split(", ").length;
      expect(shown + w.more, `${w.game}: every player shown or counted`).toBe(w.players);
      // Only a lone nick may end in "…": one too wide for the line by itself.
      if (shown > 1) expect(w.cut, `${w.game}: "${w.nicks}" cut`).toBe(false);
    }
  });
});
