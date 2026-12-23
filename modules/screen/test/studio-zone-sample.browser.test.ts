/// <reference lib="dom" />
/**
 * The zone editor's sample preview (#1498, O3) in Chromium, with its frame: opened from the Live
 * data list, the preview runs at once, and its state must reach the player's page, not the frame's
 * first `about:blank` document, which already reads "complete" before the player's page loads.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./player-browser.js";

const SCRIPT = await readFile(new URL("../static/studio-screen-preview.js", import.meta.url), "utf8"); // prettier-ignore
const ORIGIN = "http://studio.test";

/** The editor's frame and sample box, as zone-views.ts and preview-view.ts draw them. */
const EDITOR = `<!doctype html>
<form><iframe data-preview src="/screen/zones/main"></iframe><button type="button" data-zone-preview>Preview</button></form>
<input type="checkbox" data-preview-sample checked>
<script type="module">
  import { zonePreview } from "/static/studio-screen-preview.js";
  zonePreview(document.querySelector("form"), {
    api: async () => ({ ok: true, data: { sample: "state" } }),
    url: "/api/screen/zones/main",
    ready: () => true,
    zone: () => ({ key: "main" }),
    fail: () => {},
  });
</script>`;

/** A player's page that, like player/src/main.ts, listens once its script has run. */
const PLAYER = `<!doctype html><script type="module">
  addEventListener("message", (event) => { parent.document.body.dataset.got = JSON.stringify(event.data.state); });
</script>`;

const browser = await launch();
afterAll(async () => {
  await browser?.close();
});

describe.skipIf(browser === undefined)("the zone editor's sample preview in Chromium", () => {
  it("reaches the player's page in the frame, though the preview answers before it loads", async () => {
    if (browser === undefined) throw new Error("no browser");
    const page = await browser.newPage();
    try {
      await page.route(`${ORIGIN}/**`, async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === "/static/studio-screen-preview.js")
          return route.fulfill({ contentType: "text/javascript", body: SCRIPT });
        if (path === "/screen/zones/main") {
          // The player's page comes well after the preview's answer.
          await new Promise((resolve) => setTimeout(resolve, 500));
          return route.fulfill({ contentType: "text/html", body: PLAYER });
        }
        return route.fulfill({ contentType: "text/html", body: EDITOR });
      });
      await page.goto(`${ORIGIN}/studio/zones/main?sample=1`);
      await page.waitForFunction(() => document.body.dataset.got !== undefined, undefined, {
        timeout: 3000,
      });
      expect(await page.evaluate(() => document.body.dataset.got)).toBe('{"sample":"state"}');
    } finally {
      await page.close();
    }
  }, 20_000);
});
