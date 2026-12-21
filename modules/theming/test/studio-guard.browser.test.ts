/// <reference lib="dom" />
/**
 * The layout guard in the Theme studio's screen preview (#1007): the preview runs the screens'
 * own checks (packages/ui's layout guard) on the screen it draws and says what breaks before
 * Publish. It warns and never holds Publish.
 */
import { describe, expect, it } from "vitest";
import { heldDraft, openStudio, zoneState } from "./screen-preview-page.js";
import { browser, studioSuite } from "./studio-page.js";

const box = (id: string, left: number, inner: string) =>
  `<div class="lanstage-region lanstage-region--${id}" style="position:absolute;left:${String(left)}px;top:40px;width:600px;height:400px"><div class="lanstage-widget lanstage-widget--${id} lanstage-is-active" style="box-sizing:border-box;width:100%;height:100%;padding:24px;overflow:hidden">${inner}</div></div>`;
/** A screen as the player lays it out: Top games, its first name cut with no …, beside a graph. */
const screen = (name: string, kicker: string) =>
  `<div class="lanstage-layout" style="position:relative;width:1920px;height:1080px;font:28px sans-serif">${box("top_games", 40, `<p class="lanstage-widget__title" style="margin:0;font:600 30px sans-serif">Top games</p><strong class="lanstage-widget__name" style="display:block;white-space:nowrap;overflow:hidden;width:200px">${name}</strong>`)}${box("online", 680, `<p class="lanstage-widget__kicker" style="margin:0;font:600 ${kicker} sans-serif">Online · 24 h</p>`)}</div>`;

describe.skipIf(browser === undefined)(
  "the layout guard in the Studio's screen preview",
  { timeout: 30_000 },
  () => {
    const s = studioSuite();

    it("says what breaks on the screen, and Publish still opens", async () => {
      await heldDraft(s);
      const { page } = await openStudio(
        s,
        { main: zoneState("Main", null, []) },
        { ack: true, screen: screen("Demo Quest: The Long Winter Campaign", "34px") },
      );
      const notice = page.locator("[data-layout-guard]");
      await expect.poll(() => notice.isVisible(), { timeout: 15_000 }).toBe(true);
      const lines = await page.locator("[data-layout-guard-list] li").allTextContents();
      expect(lines).toEqual([
        "Headings differ in 1 box: Online · 24 h",
        "Text is cut in Top games",
      ]);
      const publish = page.locator('.lanstage-pagehead [data-action="publish"]');
      await expect.poll(() => publish.isDisabled()).toBe(false);
    });

    it("looks at the sample screen the preview shows when no zone answers", async () => {
      // The real sample page, with a draft whose type runs out of the sample's boxes.
      await heldDraft(s, ".lanstage-surface--screen .lanstage-widget__body { font-size: 30rem; }");
      const { page } = await openStudio(s, {});
      const notice = page.locator("[data-layout-guard]");
      await expect.poll(() => notice.isVisible(), { timeout: 15_000 }).toBe(true);
      expect(await page.locator("[data-layout-guard-list] li").allTextContents()).toEqual([
        "Content spills out of Now, Time and Info",
      ]);
    });

    it("shows nothing for the sample screen in a look that fits it", async () => {
      await heldDraft(s);
      const { page } = await openStudio(s, {});
      await expect
        .poll(() => page.locator("[data-layout-guard]").getAttribute("data-checked"), {
          timeout: 15_000,
        })
        .toBe("1");
      expect(await page.locator("[data-layout-guard]").isVisible()).toBe(false);
    });

    it("looks only at a still screen: not while a box's widgets cross", async () => {
      await heldDraft(s);
      // Mid-turn for five seconds: the outgoing widget still on the page (player/src/slots.ts).
      const turning = `<div class="lanstage-slot--out" id="out"></div><script>setTimeout(() => document.getElementById("out").remove(), 5000)</script>`;
      const { page } = await openStudio(
        s,
        { main: zoneState("Main", null, []) },
        { ack: true, screen: screen("Demo Quest: The Long Winter Campaign", "30px") + turning },
      );
      const notice = page.locator("[data-layout-guard]");
      await page.waitForTimeout(3000);
      expect(await notice.getAttribute("data-checked")).toBeNull();
      await expect.poll(() => notice.isVisible(), { timeout: 15_000 }).toBe(true);
      expect(await page.locator("[data-layout-guard-list] li").allTextContents()).toEqual([
        "Text is cut in Top games",
      ]);
    });

    it("does not flag an endless crawl inside a clipping box, as the screens' own run does not", async () => {
      await heldDraft(s);
      const crawl = `<style>@keyframes c { from { transform: translateX(0); } to { transform: translateX(-3000px); } }</style><div style="overflow:hidden;width:300px"><div style="white-space:nowrap;width:max-content;animation:c 90s linear infinite">${"Crawling line of text ".repeat(20)}</div></div>`;
      const { page } = await openStudio(
        s,
        { main: zoneState("Main", null, []) },
        {
          ack: true,
          screen: screen("Demo Game", "30px").replace(
            "</div></div></div>",
            `${crawl}</div></div></div>`,
          ),
        },
      );
      await expect
        .poll(() => page.locator("[data-layout-guard]").getAttribute("data-checked"))
        .toBe("1");
      expect(await page.locator("[data-layout-guard]").isVisible()).toBe(false);
    });

    it("shows nothing for a screen drawn well", async () => {
      await heldDraft(s);
      const { page } = await openStudio(
        s,
        { main: zoneState("Main", null, []) },
        { ack: true, screen: screen("Demo Game", "30px") },
      );
      const publish = page.locator('.lanstage-pagehead [data-action="publish"]');
      await expect.poll(() => publish.isDisabled()).toBe(false);
      // The guard has looked at the drawn screen by the time its first check is in.
      await expect
        .poll(() => page.locator("[data-layout-guard]").getAttribute("data-checked"))
        .toBe("1");
      expect(await page.locator("[data-layout-guard]").isVisible()).toBe(false);
    });
  },
);
