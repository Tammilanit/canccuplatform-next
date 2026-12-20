/// <reference lib="dom" />
/**
 * The screen preview gates Publish (#551): Publish waits until the player says it drew the draft,
 * and a save posts the zone again as it is now (#900 C). Screen is stood in for as in
 * studio-preview.browser.test.ts (screen-preview-page.ts).
 */
import type { Route } from "playwright-core";
import { describe, expect, it } from "vitest";
import { heldDraft as held, openStudio, surfacesShown, zoneState } from "./screen-preview-page.js";
import { browser, studioSuite } from "./studio-page.js";

describe.skipIf(browser === undefined)(
  "the screen preview's hold on Publish in Chromium",
  { timeout: 30_000 },
  () => {
    const s = studioSuite();
    const { draft } = s;
    const studio = (states: Record<string, unknown>, o: { ack?: boolean } = {}) =>
      openStudio(s, states, o);
    const heldDraft = () => held(s);

    it("keeps Publish locked while the player has not drawn the draft", async () => {
      await heldDraft();
      const { page, posted } = await studio({ main: zoneState("Main", null, []) });
      const publish = page.locator('.lanstage-pagehead [data-action="publish"]');
      await expect.poll(() => posted("main")).toBeDefined();
      await expect.poll(() => surfacesShown(page)).toBe(true);
      await page.waitForTimeout(1000);
      expect(await publish.isDisabled()).toBe(true);
      // A player that never answers (one that refused the state, or a pinned bundle from before
      // the answer) gives way to the Studio's sample screen, so Publish is never held for good.
      const frame = page.locator("iframe[data-screen-preview]");
      await expect
        .poll(() => frame.getAttribute("src"), { timeout: 15_000 })
        .toMatch(/^\/theming\/studio\/preview\/screen\?lanstage_theme=draft/);
      await expect.poll(() => publish.isDisabled()).toBe(false);
      expect(await page.textContent(".lanstage-studio-zone")).toBe("");
    });

    it("keeps Publish held after a save the previews do not show, whatever draws next", async () => {
      await heldDraft();
      const family = ((await draft()).manifest.fonts as { family: string }[])[0]?.family ?? "";
      const { page, posted } = await studio(
        { main: zoneState("Main", null, []), cafe: zoneState("Cafe", null, []) },
        { ack: true },
      );
      const publish = page.locator('.lanstage-pagehead [data-action="publish"]');
      await expect.poll(() => publish.isDisabled()).toBe(false);
      // The font saves, the refused colour keeps the page: the previews still show the old version.
      const primary = page.locator('input[name="primary"]');
      await primary.fill("abc");
      await primary.blur();
      await expect.poll(() => page.isVisible(".lanstage-studio-notice")).toBe(true);
      await page.selectOption('select[name="body"]', family);
      await expect.poll(() => publish.isDisabled()).toBe(true);
      // Another zone drawn and confirmed does not release it.
      await page.selectOption(".lanstage-studio-zones", "cafe");
      await expect.poll(() => posted("cafe")).toBeDefined();
      await page.waitForTimeout(500);
      expect(await publish.isDisabled()).toBe(true);
      expect(await page.textContent(".lanstage-studio-publish-hint")).toContain(
        "Put the colour right",
      );
    });

    it("releases Publish once the colour is put right and its save is drawn", async () => {
      await heldDraft();
      const family = ((await draft()).manifest.fonts as { family: string }[])[0]?.family ?? "";
      const { page } = await studio({ main: zoneState("Main", null, []) }, { ack: true });
      const publish = page.locator('.lanstage-pagehead [data-action="publish"]');
      await expect.poll(() => publish.isDisabled()).toBe(false);
      const primary = page.locator('input[name="primary"]');
      await primary.fill("abc");
      await primary.blur();
      await page.selectOption('select[name="body"]', family);
      await expect.poll(() => publish.isDisabled()).toBe(true);
      // Put right, it saves: the page then draws that version, and the frames show it.
      await primary.fill("#ff7a45");
      await primary.blur();
      await expect
        .poll(async () => ((await draft()).manifest.brand as { primary?: string }).primary)
        .toBe("#ff7a45");
      await expect.poll(() => publish.isDisabled(), { timeout: 15_000 }).toBe(false);
    });

    // #900 C: a save posted the state read when the page opened, with that moment's time, so the
    // preview's clock, rotation and content went back to then, unlike the zone's screens.
    it("posts the zone's state as it is now after a save: read again, its time and content", async () => {
      await heldDraft();
      const family = ((await draft()).manifest.fonts as { family: string }[])[0]?.family ?? "";
      let reads = 0;
      const now = async (r: Route) => {
        reads += 1;
        await r.fulfill({ json: { ...zoneState(`Main ${String(reads)}`, null, []), time: new Date().toISOString() } }); // prettier-ignore
      };
      const { page, posted } = await studio({ main: now }, { ack: true });
      await expect.poll(() => posted("main")).toBeDefined();
      const first = await posted("main");
      await page.waitForTimeout(1100);
      await page.selectOption('select[name="body"]', family);
      await expect
        .poll(async () => (await posted("main"))?.state.time, { timeout: 15_000 })
        .not.toBe(first?.state.time);
      const after = await posted("main");
      // The last read is what the frame was given: the zone as it is, not as it was at the open.
      expect(after?.state.device).toMatchObject({ name: `Main ${String(reads)}` });
      expect(Date.parse(String(after?.state.time))).toBeGreaterThan(
        Date.parse(String(first?.state.time)),
      );
    });

    // The state is read again before each post, so a save's hold must start before that read
    // returns: the hub frames load the new version meanwhile, and the screen's earlier drawn
    // answer must not unlock Publish for a version the screen has not drawn.
    it("keeps Publish locked after a save while the zone's state is still being read", async () => {
      await heldDraft();
      const family = ((await draft()).manifest.fonts as { family: string }[])[0]?.family ?? "";
      let reads = 0;
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const slow = async (r: Route) => {
        reads += 1;
        // The first two reads (the zone's pick and its first post) answer at once.
        if (reads > 2) await gate;
        await r.fulfill({ json: zoneState("Main", null, []) });
      };
      const { page } = await studio({ main: slow }, { ack: true });
      const publish = page.locator('.lanstage-pagehead [data-action="publish"]');
      await expect.poll(() => publish.isDisabled()).toBe(false);
      await page.selectOption('select[name="body"]', family);
      await expect.poll(() => reads).toBeGreaterThan(2);
      // The redraw has put its disabled Publish and the hub frames have had time to load.
      await page.waitForTimeout(1500);
      expect(await publish.isDisabled()).toBe(true);
      release();
      await expect.poll(() => publish.isDisabled(), { timeout: 15_000 }).toBe(false);
    });

    it("unlocks Publish once the player confirms it drew the draft", async () => {
      await heldDraft();
      const { page } = await studio({ main: zoneState("Main", null, []) }, { ack: true });
      const publish = page.locator('.lanstage-pagehead [data-action="publish"]');
      await expect.poll(() => publish.isDisabled()).toBe(false);
    });
  },
);
