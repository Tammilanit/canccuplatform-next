/// <reference lib="dom" />
/**
 * The fit check of an imported package in Chromium (#1592; static/studio-fit.js): the studio draws
 * the imported draft at the layout guard's sizes, its cut and clipped checks look at each, and
 * Publish waits for a clean check. A failure names the box and the size. The zone's page is a
 * stand-in for screen's player that draws a fixed screen at its own size and says it drew.
 */
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { demoFiles } from "./packaging.js";
import { zoneState } from "./screen-preview-page.js";
import { browser, studioSuite } from "./studio-page.js";
import { packageZip } from "./zips.js";

/** Top games, its first name cut with no … where `cut` says, as the player lays a box out. */
const screen = (cut: boolean) =>
  `<div class="lanstage-layout" style="position:relative;width:100vw;height:100vh;font:28px sans-serif"><div class="lanstage-region lanstage-region--top_games" style="position:absolute;left:40px;top:40px;width:600px;height:400px"><div class="lanstage-widget lanstage-widget--top_games lanstage-is-active" style="box-sizing:border-box;width:100%;height:100%;padding:24px;overflow:hidden"><p class="lanstage-widget__title" style="margin:0;font:600 30px sans-serif">Top games</p><strong class="lanstage-widget__name" style="display:block;white-space:nowrap;overflow:hidden;width:${cut ? "200px" : "540px"}">Demo Quest: The Long Winter</strong></div></div></div>`;

describe.skipIf(browser === undefined)(
  "the fit check of an imported package",
  { timeout: 90_000 },
  () => {
    const s = studioSuite();

    async function importPackage(): Promise<void> {
      const res = await fetch(`${s.origin}/api/theming/draft/package`, {
        method: "PUT",
        headers: {
          cookie: "lanstage_session=embedder",
          origin: s.origin,
          "content-type": "application/zip",
        },
        body: new Uint8Array(packageZip(await demoFiles("terminal"))),
      });
      expect(res.status).toBe(200);
    }

    /** The studio over one zone whose page draws `cutAt` (portrait, landscape or none) cut. */
    async function open(cutAt: "portrait" | "none"): Promise<Page> {
      const page = await (await s.context()).newPage();
      await page.route("**/api/screen/zones", (r) =>
        r.fulfill({ json: { zones: [{ key: "main", name: "Main" }] } }),
      );
      await page.route("**/api/screen/zones/main/state*", (r) =>
        r.fulfill({ json: zoneState("Main", null, []) }),
      );
      await page.route("**/screen/zones/main*", (r) => {
        const portrait = new URL(r.request().url()).searchParams.get("orientation") === "portrait";
        return r.fulfill({
          contentType: "text/html",
          body: `<body style="margin:0">${screen(cutAt === "portrait" && portrait)}<script>addEventListener("message", (e) => { if (e.data?.type === "lanstage-screen-preview") e.source.postMessage({ type: "lanstage-screen-preview-drawn", id: e.data.id }, e.origin); });</script></body>`,
        });
      });
      await page.goto(`${s.origin}/theming/studio/yours`);
      return page;
    }
    const publish = (page: Page) => page.locator('.lanstage-pagehead [data-action="publish"]');
    const fitOf = async () =>
      ((await (await s.api("GET", "/api/theming/draft")).json()) as { fit_check: unknown })
        .fit_check;

    it("names the box and the size the imported theme cuts, and keeps Publish off", async () => {
      await importPackage();
      const page = await open("portrait");
      expect(await page.locator('[data-fit-check="pending"]').count()).toBe(1);
      await expect
        .poll(() => page.locator('[data-fit-check="failed"]').count(), { timeout: 60_000 })
        .toBe(1);
      const lines = await page.locator('[data-fit-check="failed"] li').allTextContents();
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.every((l) => l.startsWith("Top games at 1080 × 1920: "))).toBe(true);
      expect(await publish(page).isDisabled()).toBe(true);
      expect(await fitOf()).toMatchObject({ state: "failed" });
    });

    it("lets Publish go once the theme fits at every size", async () => {
      await importPackage();
      const page = await open("none");
      await expect
        .poll(() => page.locator("[data-fit-check]").count(), { timeout: 60_000 })
        .toBe(0);
      await expect.poll(() => publish(page).isDisabled()).toBe(false);
      expect(await fitOf()).toEqual({ state: "passed", problems: [] });
    });
  },
);
