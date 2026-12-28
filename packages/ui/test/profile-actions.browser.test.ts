/// <reference lib="dom" />
/**
 * The Event profile's three action cards (admin's profile_views.py, sheet 09 A): a long button,
 * "Load the Demo Event profile again…", wraps inside its card instead of running into the card's
 * padding (#1698). Measured in Chromium at the page's PC and phone widths.
 */
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./chromium.js";

const browser = await launch();
const css = readFileSync(new URL("../ui.css", import.meta.url), "utf8");

const CARD = (title: string, body: string) =>
  `<section class="lanstage-card"><h2 class="lanstage-card__title">${title}</h2><p class="lanstage-card__desc">What it does.</p>${body}</section>`;
const ASKS = "lanstage-button lanstage-button--secondary";
// The markup admin draws, in a column as wide as the shell's main column at 1280 px.
const DOC = `<!doctype html><html><head><style>${css}</style></head><body>
  <main style="max-inline-size: 60rem; padding: 0 1rem"><div class="lanstage-grid lanstage-profile-actions">
    ${CARD("Save this event", `<form><button class="lanstage-button lanstage-button--primary">Save now</button></form>`)}
    ${CARD("Load a profile", `<div class="lanstage-cluster"><a class="${ASKS}" href="#">Upload a profile…</a><a class="${ASKS}" id="long" href="#">Load the Demo Event profile again…</a></div>`)}
    ${CARD("Start from the demo", `<div class="lanstage-cluster"><a class="${ASKS}" href="#">Use the demo…</a></div>`)}
  </div></main>
</body></html>`;

/** How far the long button reaches past its card's content edge, in px (0 or less: inside). */
const past = async (width: number) => {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.setContent(DOC);
  const out = await page.evaluate(() => {
    const button = document.querySelector("#long") as HTMLElement;
    const card = button.closest(".lanstage-card") as HTMLElement;
    const edge =
      card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
    return button.getBoundingClientRect().right - edge;
  });
  await page.close();
  return out;
};

describe.skipIf(browser === undefined)("the Event profile's action cards (#1698)", () => {
  afterAll(async () => {
    await browser?.close();
  });

  for (const width of [390, 1280]) {
    it(`keeps a long button inside its card at ${width} px`, async () => {
      expect(await past(width)).toBeLessThanOrEqual(0.5);
    });
  }
});
