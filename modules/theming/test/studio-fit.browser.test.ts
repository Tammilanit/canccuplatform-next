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
  { timeout: 120_000 },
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

    /**
     * What the zone's page does: draws the screen cut in portrait, draws it whole, draws a page
     * without a layout, draws it but never holds still, or never answers the posted state.
     */
    type Zone = "cut-portrait" | "fits" | "no-layout" | "never-still" | "silent";
    const ANSWER = `addEventListener("message", (e) => { if (e.data?.type === "lanstage-screen-preview") e.source.postMessage({ type: "lanstage-screen-preview-drawn", id: e.data.id }, e.origin); });`;
    // A fade begun every second, each shorter than the guard's 3 s: the screen is always mid-turn.
    const RESTLESS = `setInterval(() => document.body.animate([{ opacity: 1 }, { opacity: 0.99 }], 2500), 1000);`;
    function zonePage(zone: Zone, portrait: boolean): string {
      const drawn = zone === "no-layout" ? "<p>Demo Event</p>" : screen(zone === "cut-portrait" && portrait); // prettier-ignore
      const script = zone === "silent" ? "" : zone === "never-still" ? ANSWER + RESTLESS : ANSWER;
      return `<body style="margin:0">${drawn}<script>${script}</script></body>`;
    }

    /** The studio over one zone whose page is `zone`, its state readable unless `state` is false. */
    async function open(zone: Zone, state = true): Promise<Page> {
      const page = await (await s.context()).newPage();
      await page.route("**/api/screen/zones", (r) =>
        r.fulfill({ json: { zones: [{ key: "main", name: "Main" }] } }),
      );
      await page.route("**/api/screen/zones/main/state*", (r) =>
        state ? r.fulfill({ json: zoneState("Main", null, []) }) : r.fulfill({ status: 503 }),
      );
      await page.route("**/screen/zones/main*", (r) => {
        const portrait = new URL(r.request().url()).searchParams.get("orientation") === "portrait";
        return r.fulfill({ contentType: "text/html", body: zonePage(zone, portrait) });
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
      const page = await open("cut-portrait");
      expect(await page.locator('[data-fit-check="pending"]').count()).toBe(1);
      await expect
        .poll(() => page.locator('[data-fit-check="failed"]').count(), { timeout: 60_000 })
        .toBe(1);
      expect(await page.locator('[data-fit-check="failed"]').getAttribute("class")).toContain(
        "lanstage-notice--down",
      );
      const lines = await page.locator('[data-fit-check="failed"] li').allTextContents();
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.every((l) => l.startsWith("Top games at 1080 × 1920: "))).toBe(true);
      expect(await publish(page).isDisabled()).toBe(true);
      expect(["passed", "failed"]).toContain(((await fitOf()) as { state?: string } | null)?.state);
    });

    it("lets Publish go once the theme fits at every size", async () => {
      await importPackage();
      const page = await open("fits");
      await expect
        .poll(() => page.locator("[data-fit-check]").count(), { timeout: 60_000 })
        .toBe(0);
      await expect.poll(() => publish(page).isDisabled()).toBe(false);
      expect(await fitOf()).toEqual({ state: "passed", problems: [] });
    });

    for (const [status, says] of [
      [500, "The check could not be saved. Reload the page to check again."],
      // Another version meanwhile: its own redraw starts its own check, so nothing is said.
      [409, "Checking its text and glows"],
    ] as const)
      it(`says ${status === 409 ? "nothing new" : "so"} when the check's save answers ${status}`, async () => {
        await importPackage();
        const page = await open("fits");
        let saves = 0;
        await page.route("**/api/theming/draft/fit", (r) => {
          saves += 1;
          return r.fulfill({ status, json: { error: { code: "x", message: "x" } } });
        });
        await expect.poll(() => saves, { timeout: 60_000 }).toBe(1);
        const said = page.locator('[data-fit-check="pending"] [data-fit-say]');
        await expect.poll(() => said.textContent()).toContain(says);
        expect(await publish(page).isDisabled()).toBe(true);
      });

    for (const zone of ["no-layout", "never-still"] as const)
      it(`counts a page ${zone === "no-layout" ? "without a layout" : "never seen still"} as not checked, and stores nothing`, async () => {
        await importPackage();
        const page = await open(zone);
        await expect
          .poll(() => page.locator('[data-fit-check="pending"] [data-fit-say]').textContent(), {
            timeout: 75_000,
          })
          .toContain("so the theme is not checked yet");
        expect(await fitOf()).toEqual({ state: "pending", problems: [] });
        expect(await publish(page).isDisabled()).toBe(true);
      });

    // As the screen preview does (studio-previews.js): the Studio's sample screen stands in.
    for (const [why, zone, state] of [
      ["the zone's state can't be read", "fits", false],
      ["the player doesn't answer", "silent", true],
    ] as const)
      it(`checks the sample screen when ${why}, and the check ends`, async () => {
        await importPackage();
        const page = await open(zone, state);
        await expect
          .poll(() => page.locator('[data-fit-check="pending"]').count(), { timeout: 75_000 })
          .toBe(0);
        const fit = (await fitOf()) as { state?: string } | null;
        expect(["passed", "failed"]).toContain(fit?.state);
      });
  },
);
