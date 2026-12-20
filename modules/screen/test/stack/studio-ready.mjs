// A Studio page ready for its shot (studio-shots.mjs): its live views drawn and settled, and the
// paired screens they show reported.
// Live views keep their streams open, so there is no network idle: each view the page has loaded
// must draw a content box, then a second lets the entry motion end. Which widget a box shows
// depends on the clock since the pool (#923), so any widget but the header's, the ticker's and an
// idle logo counts. Through the iframe element: page.frames() gave the page's own document for an
// iframe the server drew with `src`.
import { expect } from "./client.mjs";

const CONTENT =
  '.lanstage-region:not([data-role="header"]):not([data-role="ticker"]) > ' +
  ".lanstage-widget.lanstage-is-active:not(.lanstage-widget--logo)";
const drawn = (frame) => frame.locator(CONTENT).first().waitFor({ timeout: 30_000 });
export async function studioReady(page) {
  // A full-page shot of a page taller than the window resizes the window while it captures, and
  // studio.js then lets go of the live views and loads them again: they were blank in the shot.
  // So the window takes the page's height first, and the capture changes nothing.
  const { width, height } = page.viewportSize();
  const full = await page.evaluate(() => document.documentElement.scrollHeight);
  if (full > height) await page.setViewportSize({ width, height: full });
  await page
    .locator("[data-zone-preview]")
    .click({ timeout: 1000 })
    .catch(() => undefined);
  await page.waitForTimeout(500);
  const views = page.locator(".lanstage-studio-thumb iframe[src]");
  const count = await views.count();
  for (let i = 0; i < count; i++) await drawn(views.nth(i).contentFrame());
  await page.waitForTimeout(1500);
}

/** Until each device's heartbeat has reported its viewport (contracts/screen.md, Device health). */
export async function reported(demo, ids) {
  for (let tries = 0; tries < 30; tries++) {
    const { devices } = expect(
      await demo.call("GET", "/api/screen/devices"),
      200,
      "the devices",
    ).body;
    const seen = devices.filter((d) => ids.includes(d.id) && d.health?.viewport);
    if (seen.length === ids.length) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("a playing screen reported no viewport within 30 s");
}
