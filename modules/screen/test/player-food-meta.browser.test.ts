/// <reference lib="dom" />
/**
 * A food row's status (`__meta`) in the player's own cascade (food.css, #982, #1329 item 3): the
 * box draws what a row adds (`__detail`), so a row with a detail hides its status, and so does the
 * first row after the lead, which says it. A theme's own template that prints the status in
 * `__meta` with no detail keeps every other row's status; the ticker's one line keeps it too.
 */
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { bundle, launch } from "./player-browser.js";

const browser = await launch();
afterAll(async () => {
  await browser?.close();
});
const css = browser === undefined ? "" : (await bundle()).css;

const lead = '<p class="lanstage-widget__lead"><span class="lanstage-widget__label">Order closes at</span><strong class="lanstage-widget__big">18:30</strong></p>'; // prettier-ignore
const row = (meta: string, detail?: string) =>
  `<p class="lanstage-widget__row"><strong class="lanstage-widget__name">Demo Pizzeria</strong>` +
  `<span id="${meta}" class="lanstage-widget__meta">Open · closes 18:30 · 9 pizzas</span>` +
  (detail === undefined ? "" : `<span class="lanstage-widget__detail">${detail}</span>`) +
  "</p>";
const box = (role: string, inner: string) =>
  `<div class="lanstage-region" data-role="${role}" style="position:absolute;inset:0">` +
  `<div class="lanstage-widget lanstage-widget--food_status">${inner}</div></div>`;

async function displays(html: string): Promise<Record<string, string>> {
  if (browser === undefined) throw new Error("no browser");
  const page: Page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  try {
    await page.setContent(`<!doctype html><style>${css}</style><body>${html}</body>`);
    return await page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll<HTMLElement>(".lanstage-widget__meta")].map((m) => [
          m.id,
          getComputedStyle(m).display,
        ]),
      ),
    );
  } finally {
    await page.close();
  }
}

describe.skipIf(browser === undefined)("a food row's status", () => {
  it("hides in the built-in box: each row's detail says it, or the lead does", async () => {
    // An open order's lead and a second order; then an order on the way, whose lead row has no detail.
    expect(await displays(box("rail", `${lead}${row("a", "9 pizzas")}${row("b", "On the way")}`))).toEqual({ a: "none", b: "none" }); // prettier-ignore
    expect(await displays(box("rail", `${lead}${row("c")}`))).toEqual({ c: "none" });
  });

  it("shows in a theme's template that has no detail, but on the first row after a lead", async () => {
    const plain = await displays(box("rail", `${row("a")}${row("b")}`));
    expect([plain.a, plain.b]).not.toContain("none");
    const led = await displays(box("rail", `${lead}${row("c")}${row("d")}`));
    expect(led.c).toBe("none");
    expect(led.d).not.toBe("none");
  });

  it("shows on the ticker's one line, whose lead is hidden", async () => {
    // Not `inline` as food-ticker.css says: the row is a flex box, so its items compute as blocks.
    expect((await displays(box("ticker", `${lead}${row("a", "9 pizzas")}`))).a).not.toBe("none");
  });
});
