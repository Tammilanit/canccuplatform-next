/// <reference lib="dom" />
/**
 * The Event page's Look card (#1522) in Chromium at phone width: a theme's name may be 80
 * characters with no space (contracts/theme.schema.json), and it must wrap inside the card
 * rather than push the page sideways.
 */
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { html } from "../src/html.js";
import { shellPage } from "../src/shell.js";
import { launch } from "./chromium.js";

const browser = await launch();
const css = readFileSync(new URL("../ui.css", import.meta.url), "utf8");

/** The page's scroll width at 390 px with the Look card naming the theme `name`. */
async function scrollWidth(name: string): Promise<number> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const body = html`<section class="lanstage-card" id="look" aria-labelledby="look-title">
    <h2 class="lanstage-card__title" id="look-title">Look</h2>
    <div class="lanstage-look"><div class="lanstage-look__plate"></div>
    <div class="lanstage-look__about"><p class="lanstage-look__title">Logo and theme</p>
    <p class="lanstage-look__name">Theme: ${name}</p></div></div></section>`;
  const doc = String(
    shellPage({
      title: "Event",
      description: "The event's settings.",
      body,
      session: { userName: "Demo Organiser", rights: new Set(["admin.settings.read"]) },
    }),
  )
    .replace(/<link rel="stylesheet"[^>]*>/, `<style>${css}</style>`)
    .replace(/<script[^>]*><\/script>/g, "")
    .replace("<head>", '<head><meta name="viewport" content="width=device-width, initial-scale=1">'); // prettier-ignore
  const page = await browser.newPage({ viewport: { width: 390, height: 800 }, isMobile: true });
  try {
    await page.setContent(doc);
    return await page.evaluate(() => document.documentElement.scrollWidth);
  } finally {
    await page.close();
  }
}

describe.skipIf(browser === undefined)("the Look card at 390 px", { timeout: 30_000 }, () => {
  afterAll(async () => {
    await browser?.close();
  });

  it("wraps a long theme name with no spaces instead of scrolling sideways", async () => {
    expect(await scrollWidth("Midwinter Neon")).toBe(390);
    expect(await scrollWidth("WinterPartyNeonEditionThemeVersionTwo2026")).toBe(390);
    expect(await scrollWidth("winter_lan_neon_theme_2026_with_a_much_longer_tail_x")).toBe(390);
  });
});
