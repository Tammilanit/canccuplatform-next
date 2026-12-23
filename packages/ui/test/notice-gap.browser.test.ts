/// <reference lib="dom" />
/**
 * A notice keeps the kit's gap from the card text beside it (#745, admin's Modules card): the
 * "Saved" notice from the description under it, and the confirm's warning from the list above it
 * as much as from the paragraph below it. Measured in Chromium at phone and desktop widths.
 */
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./chromium.js";

const browser = await launch();
const css = readFileSync(new URL("../ui.css", import.meta.url), "utf8");

// The markup admin's Modules card and its confirm draw (modules/admin, module_switch.py and
// module_confirm.py), with the kit's notice.
const NOTICE = (kind: string, title: string) =>
  `<div class="lanstage-notice lanstage-notice--${kind}" role="status"><div class="lanstage-notice__body"><p class="lanstage-notice__title">${title}</p></div></div>`;
const DOC = `<!doctype html><html><head><style>${css}</style></head><body>
  <section class="lanstage-card" id="saved"><h2 class="lanstage-card__title">Modules</h2>
    ${NOTICE("ok", "Saved. The change applies now.")}
    <p class="lanstage-card__desc">Switch on the parts this event uses.</p></section>
  <section class="lanstage-card lanstage-confirm" id="confirm"><h2 class="lanstage-card__title">Switch Food off?</h2>
    <p>While Food is off:</p>
    <ul class="lanstage-checks"><li>Food leaves the menu and the hub.</li><li>Its pages say it is not at this event.</li></ul>
    ${NOTICE("warn", "2 orders are open. They stay as they are, hidden.")}
    <p>Nothing is deleted.</p></section>
</body></html>`;

/** The space between two elements' boxes, top to bottom. */
const gaps = (width: number) =>
  (async () => {
    if (browser === undefined) throw new Error("the suite runs only with a browser");
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.setContent(DOC);
    const out = await page.evaluate(() => {
      const box = (sel: string) => (document.querySelector(sel) as Element).getBoundingClientRect();
      const between = (a: string, b: string) => box(b).top - box(a).bottom;
      const gap = parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue("--lanstage-gap"),
      );
      return {
        gap: gap * parseFloat(getComputedStyle(document.documentElement).fontSize),
        saved: between("#saved .lanstage-notice", "#saved .lanstage-card__desc"),
        above: between("#confirm .lanstage-checks", "#confirm .lanstage-notice"),
        below: between("#confirm .lanstage-notice", "#confirm .lanstage-notice + p"),
      };
    });
    await page.close();
    return out;
  })();

describe.skipIf(browser === undefined)("a notice's gap in a card (#745)", () => {
  afterAll(async () => {
    await browser?.close();
  });

  for (const width of [390, 1280]) {
    it(`keeps the kit's gap at ${width} px`, async () => {
      const g = await gaps(width);
      expect(g.gap).toBe(16);
      expect(g.saved).toBeCloseTo(g.gap, 0);
      expect(g.above).toBeCloseTo(g.gap, 0);
      expect(g.above).toBeCloseTo(g.below, 0);
    });
  }
});
