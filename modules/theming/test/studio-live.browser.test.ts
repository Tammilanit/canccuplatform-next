/// <reference lib="dom" />
/**
 * The live preview of Pick a look and Make it yours in Chromium (plan issue-784 D2, D3, D11):
 * a change reaches every frame before its save answers, saves never reload the page, a stale save
 * says so, and Publish still waits for the frames to show the saved version. Screen's zones are not
 * served here, so the screen frame is the Studio's sample screen, which takes the same messages.
 */
import type { Route } from "playwright-core";
import { describe, expect, it } from "vitest";
import { HUB, PHONE, SCREEN, cssVar, eventDraft as startDraft, frame } from "./live-frames.js";
import { browser, studioSuite } from "./studio-page.js";

describe.skipIf(browser === undefined)("the live preview in Chromium", { timeout: 40_000 }, () => {
  const s = studioSuite();
  const { open, api, draft, context, savedAfter } = s;
  const eventDraft = () => startDraft(s);

  it("tries a scheme from the gallery in the screen frame without reloading the page", async () => {
    await eventDraft();
    const page = await open("/theming/studio/");
    let loads = 0;
    page.on("load", () => (loads += 1));
    const before = (await draft()).draft_version;
    await page.click('[data-action="preset"][data-preset="default"][data-scheme="daylight"]');
    const screen = await frame(page, SCREEN);
    await expect.poll(() => cssVar(screen, "--lanstage-color-background")).toBe("#f5f6fb");
    await savedAfter(page, before);
    expect(loads).toBe(0);
    expect((await draft()).manifest.preset).toEqual({ id: "default", scheme: "daylight" });
    expect(
      await page.getAttribute(
        '[data-action="preset"][data-preset="default"][data-scheme="daylight"]',
        "aria-pressed",
      ),
    ).toBe("true");
  });

  it("puts the logo on the plate the check suggests, in the screen frame too", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    const suggest = page.locator('[data-action="plate-suggest"]');
    expect(await suggest.getAttribute("data-plate")).toBe("light");
    const before = (await draft()).draft_version;
    await suggest.click();
    await savedAfter(page, before);
    const brand = (await draft()).manifest.brand as { logo_plate?: { kind: string } };
    expect(brand.logo_plate?.kind).toBe("light");
    const screen = await frame(page, SCREEN);
    await expect.poll(() => cssVar(screen, "--lanstage-logo-plate")).toBe("#f7f7f8");
    // Once on a plate, the check has nothing more to say.
    await expect.poll(() => page.locator('[data-action="plate-suggest"]').count()).toBe(0);
  });

  it("sends a colour change to all three frames before its save answers", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    const held: Route[] = [];
    await page.route("**/api/theming/draft/brand", (r) => {
      held.push(r);
    });
    // Only the first save is held: the handler stays, so nothing is left to it when it goes.
    await page.locator('input[data-hex-for="primary"]').fill("#ff7a45");
    for (const selector of [SCREEN, PHONE, HUB]) {
      const f = await frame(page, selector);
      await expect.poll(() => cssVar(f, "--lanstage-color-primary")).toBe("#ff7a45");
    }
    await expect.poll(() => held.length).toBe(1);
    expect(await page.getAttribute(".lanstage-studio", "data-save-state")).toBe("saving");
    await held[0]?.continue();
    await page.waitForFunction(
      () => document.querySelector<HTMLElement>(".lanstage-studio")?.dataset.saveState === "saved",
    );
    expect((await draft()).manifest.brand).toMatchObject({ primary: "#ff7a45" });
  });

  it("applies a change to a frame that was still loading once it is ready", async () => {
    await eventDraft();
    const page = await (await context()).newPage();
    const held: Route[] = [];
    let holding = true;
    await page.route("**/theming/studio/preview/hub?*", (r) =>
      holding ? void held.push(r) : r.continue(),
    );
    await page.goto(`${s.origin}/theming/studio/yours`, { waitUntil: "domcontentloaded" });
    await expect.poll(() => held.length).toBe(2);
    await page.locator('input[data-hex-for="accent"]').fill("#22aa88");
    holding = false;
    await Promise.all(held.map((r) => r.continue()));
    for (const selector of [PHONE, HUB]) {
      const f = await frame(page, selector);
      await expect.poll(() => cssVar(f, "--lanstage-color-accent")).toBe("#22aa88");
    }
  });

  it("says another organiser changed the draft, and saves nothing over it", async () => {
    await eventDraft();
    const first = await open("/theming/studio/yours");
    const second = await open("/theming/studio/yours");
    const before = (await draft()).draft_version;
    await first.click('input[name="roundness"][value="round"]', { force: true });
    await savedAfter(first, before);
    const saved = await draft();
    await second.click('input[name="roundness"][value="square"]', { force: true });
    await second.waitForFunction(
      () =>
        document.querySelector<HTMLElement>(".lanstage-studio")?.dataset.saveState === "conflict",
    );
    expect(await second.textContent(".lanstage-studio-notice")).toContain("Another organiser");
    expect(await draft()).toEqual(saved);
  });

  it("holds Publish after a save until the frames show the saved version", async () => {
    await eventDraft();
    // Terminal brings CSS, so its draft's Publish waits for the previews (issue-185 D10).
    const applied = await api("PUT", "/api/theming/draft/preset", {
      preset: "terminal",
      scheme: "cyan",
      draft_version: (await draft()).draft_version,
    });
    expect(applied.status).toBe(200);
    const page = await open("/theming/studio/yours");
    const publish = page.locator('.lanstage-pagehead [data-action="publish"]');
    await expect.poll(() => publish.isDisabled()).toBe(false);
    const held: Route[] = [];
    let holding = true;
    await page.route("**/theming/studio/preview/**", (r) =>
      holding ? void held.push(r) : r.continue(),
    );
    const before = (await draft()).draft_version;
    await page.click('input[name="roundness"][value="round"]', { force: true });
    await savedAfter(page, before);
    await expect.poll(() => held.length).toBeGreaterThan(0);
    expect(await publish.isDisabled()).toBe(true);
    holding = false;
    await Promise.all(held.map((r) => r.continue()));
    await expect.poll(() => publish.isDisabled()).toBe(false);
  });

  it("saves the box transparency and shows it on the screen frame before the save answers", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    const before = (await draft()).draft_version;
    await page.locator('input[name="box_opacity"]').fill("1");
    const screen = await frame(page, SCREEN);
    await expect.poll(() => cssVar(screen, "--lanstage-box-opacity")).toBe("1");
    await savedAfter(page, before);
    expect((await draft()).manifest.brand).toMatchObject({ box_opacity: 1 });
  });

  it("keeps the screen frame in place over a save: the page never reloads it", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    // Where the frame sits in the preview column, which stays in view as the page scrolls.
    const box = () =>
      page.evaluate((sel) => {
        const frame = document.querySelector(sel)?.getBoundingClientRect();
        const column = document.querySelector(".lanstage-studio-column")?.getBoundingClientRect();
        return frame && column
          ? { x: frame.x - column.x, y: frame.y - column.y, w: frame.width, h: frame.height }
          : undefined;
      }, SCREEN);
    const at = await box();
    const before = (await draft()).draft_version;
    await page.click('input[name="font_pair"][value="space-inter"]', { force: true });
    await savedAfter(page, before);
    expect(await box()).toEqual(at);
    const screen = await frame(page, SCREEN);
    await expect.poll(() => cssVar(screen, "--lanstage-font-heading")).toContain("Space Grotesk");
  });
  it("keeps the preset's pair and corners through the next edit after Reset", async () => {
    await eventDraft();
    const preset = (await draft()).manifest.brand as Record<string, unknown>;
    const page = await open("/theming/studio/yours");
    let before = (await draft()).draft_version;
    await page.click('input[name="font_pair"][value="space-inter"]', { force: true });
    await page.click('input[name="roundness"][value="round"]', { force: true });
    await savedAfter(page, before);
    expect((await draft()).manifest.brand).toMatchObject({
      font_pair: "space-inter",
      roundness: "round",
    });
    await page.click('[data-action="reset-ask"]');
    await Promise.all([
      page.waitForEvent("load"),
      page.click('#lanstage-studio-reset [data-action="preset"]'),
    ]);
    before = (await draft()).draft_version;
    await page.click('[data-action="plate-suggest"]');
    await savedAfter(page, before);
    const brand = (await draft()).manifest.brand as Record<string, unknown>;
    expect(brand.font_pair).toEqual(preset.font_pair);
    // The form sends its corners on every save: the preset's, or Soft where it names none.
    expect(brand.roundness).toEqual(preset.roundness ?? "soft");
  });

  it("asks before Publish when a save without a reload turns the draft light", async () => {
    await eventDraft();
    const page = await open("/theming/studio/");
    const before = (await draft()).draft_version;
    await page.click('[data-action="preset"][data-preset="default"][data-scheme="daylight"]');
    await savedAfter(page, before);
    const publish = page.locator('.lanstage-pagehead [data-action="light-ask"]');
    await expect.poll(() => publish.isDisabled()).toBe(false);
    await publish.click();
    await expect.poll(() => page.isVisible("#lanstage-studio-light")).toBe(true);
  });

  it("names the loss in Reset's dialog when the draft holds its own CSS", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    const note = page.locator("#lanstage-studio-reset .lanstage-studio-own-note");
    await page.click('[data-action="reset-ask"]');
    expect(await note.isVisible()).toBe(false);
    await page.click('#lanstage-studio-reset [data-action="dialog-close"]');
    const css = await fetch(
      `${s.origin}/api/theming/draft/file?path=css%2Fextra.css&draft_version=${(await draft()).draft_version}`,
      {
        method: "PUT",
        headers: { cookie: "lanstage_session=embedder", origin: s.origin },
        body: "a { color: red; }",
      },
    );
    expect(css.status).toBe(200);
    const again = await open("/theming/studio/yours");
    await again.click('[data-action="reset-ask"]');
    const named = again.locator("#lanstage-studio-reset .lanstage-studio-own-note");
    expect(await named.isVisible()).toBe(true);
    expect(await named.textContent()).toContain("own CSS");
  });
});
