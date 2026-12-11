/// <reference lib="dom" />
/**
 * The redesign's polish on every widget (#1088; docs/design/screen-redesign/r2-style.md, Boxes,
 * Text and glow, Bars): a box is a tinted gradient with a border and a soft glow in the theme's
 * primary colour, its heading glows, and bars are gradients, in the default look and in
 * Synthwave, the PO's preset. Written against the theme tokens, in `canccu-base`, so a theme that
 * draws its own boxes keeps them.
 */
import { afterAll, describe, expect, it } from "vitest";
import { VIEWS, inBox, poolEntry, start, stop } from "./box-fill-kit.js";
import { plainCss, synthwaveCss } from "./player-browser.js";

const browser = await start();
afterAll(stop);

interface Look {
  background: string;
  shadow: string;
  heading: string;
}

const lookOf = (css: string, entry: Record<string, unknown>): Promise<Look> =>
  inBox(
    "Dashboard box",
    { entry },
    (page) =>
      page.evaluate(() => {
        const box = document.querySelector<HTMLElement>(
          ".canccu-region--right_now > .canccu-widget",
        );
        const heading = box?.querySelector<HTMLElement>(".canccu-widget__title");
        return {
          background: box === null ? "" : getComputedStyle(box).backgroundImage,
          shadow: box === null ? "" : getComputedStyle(box).boxShadow,
          heading: heading == null ? "" : getComputedStyle(heading).textShadow,
        };
      }),
    css,
  );

describe.skipIf(browser === undefined)("the polish", { timeout: 120_000 }, () => {
  for (const [name, css] of [
    ["the default look", plainCss()],
    ["Synthwave", synthwaveCss()],
  ] as const) {
    it(`${name}: a tinted gradient box with a glow, and a glowing heading`, async () => {
      for (const entry of [VIEWS.stats(), poolEntry("voice_rooms", 3)]) {
        const look = await lookOf(await css, entry);
        expect(look.background, "the box's fill").toContain("linear-gradient");
        expect(look.shadow, "the box's glow").not.toBe("none");
        expect(look.heading, "the heading's glow").not.toBe("none");
      }
    });
  }
});
