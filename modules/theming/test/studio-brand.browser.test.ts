/// <reference lib="dom" />
/**
 * Make it yours (the brand kit grown, plan issue-784) and the tokens in Chromium (studio.browser.test.ts has the rest of the
 * pages): each change saves by itself without a reload, a change made mid-save follows it, and a refused file or font
 * is put right.
 */
import type { Route } from "playwright-core";
import { describe, expect, it } from "vitest";
import { SCRIPTED, png } from "./drafting.js";
import { demoZip } from "./packaging.js";
import { browser, studioSuite } from "./studio-page.js";

describe.skipIf(browser === undefined)("the brand kit in Chromium", { timeout: 30_000 }, () => {
  const s = studioSuite();
  const { open, api, draft, act, change, typeHex, savedAfter } = s;

  it("saves the brand kit with a new logo, keeping what it does not show", async () => {
    await api("POST", "/api/theming/draft", { from: "defaults" });
    const page = await open("/theming/studio/yours");
    const logo = {
      name: "Our Logo.PNG",
      mimeType: "image/png",
      buffer: await png("#ff7a45", 32),
    };
    await change(page, () => page.setInputFiles('input[name="logo_file"]', logo));
    await typeHex(page, "primary", "#ff7a45");
    await change(page, () => page.check('input[name="scheme"][value="light"]'));
    const saved = await draft();
    expect(saved.manifest.brand).toMatchObject({
      primary: "#ff7a45",
      accent: "#f59e0b",
      scheme: "light",
    });
    expect(saved.manifest.images).toEqual({ logo: "images/logo.png" });
    expect(await page.locator("img.lanstage-studio-drop__logo").count()).toBe(1);

    // A colour picked on the swatch is its hex too; saving without a new file keeps the logo.
    await change(page, () => page.fill('input[data-hex-for="accent"]', "#7c5cff"));
    expect(await page.inputValue('input[name="accent"]')).toBe("#7c5cff");
    const again = await draft();
    expect((again.manifest.brand as { accent: string }).accent).toBe("#7c5cff");
    expect(again.manifest.images).toEqual({ logo: "images/logo.png" });
  });

  it("saves a change made while the last one is still saving, never reloading", async () => {
    await api("POST", "/api/theming/draft", { from: "defaults" });
    const page = await open("/theming/studio/yours");
    const logo = { name: "logo.png", mimeType: "image/png", buffer: await png("#ff7a45", 32) };
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    let saves = 0;
    // The first save waits until every other change is made, so they all land mid-save.
    await page.route("**/api/theming/draft/brand", async (route: Route) => {
      saves += 1;
      if (saves === 1) await held;
      await route.continue();
    });
    let loads = 0;
    page.on("load", () => (loads += 1));
    const version = (await draft()).draft_version;
    await page.setInputFiles('input[name="logo_file"]', logo);
    // Past the 400 ms a change waits for more, so the first save is under way.
    await expect.poll(() => saves).toBe(1);
    const field = page.locator('input[name="primary"]');
    await field.fill("#7c5cff");
    await field.blur();
    await page.check('input[name="scheme"][value="light"]');
    release();
    await expect.poll(() => saves).toBe(2);
    await savedAfter(page, version + 2);

    expect(saves).toBe(2);
    expect(loads).toBe(0);
    const saved = await draft();
    expect(saved.manifest.brand).toMatchObject({
      primary: "#7c5cff",
      accent: "#f59e0b",
      scheme: "light",
    });
    expect(saved.manifest.images).toEqual({ logo: "images/logo.png" });
    expect(await page.isChecked('input[name="scheme"][value="light"]')).toBe(true);
    expect(await page.isHidden(".lanstage-studio-notice")).toBe(true);
  });

  it("keeps an invalid colour as typed and says why, without saving or reloading", async () => {
    await api("POST", "/api/theming/draft", { from: "defaults" });
    const page = await open("/theming/studio/yours");
    let saves = 0;
    await page.route("**/api/theming/draft/brand", async (route: Route) => {
      saves += 1;
      await route.continue();
    });
    let loads = 0;
    page.on("load", () => (loads += 1));
    const field = page.locator('input[name="primary"]');
    for (const typed of ["#12", ""]) {
      await field.fill(typed);
      await field.blur();
      await expect.poll(() => page.isVisible(".lanstage-studio-notice")).toBe(true);
      expect(await page.textContent(".lanstage-studio-notice")).toContain("hex digits");
      await page.waitForTimeout(300);
      expect(await field.inputValue()).toBe(typed);
      expect(await field.evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(false);
    }
    expect([saves, loads]).toEqual([0, 0]);
    // Put right, it saves as any change does.
    await typeHex(page, "primary", "#7c5cff");
    expect((await draft()).manifest.brand).toMatchObject({ primary: "#7c5cff" });
  });

  it("keeps a refused colour unsaved, so a later save does not reload over it", async () => {
    const res = await fetch(`${s.origin}/api/theming/draft/package`, {
      method: "PUT",
      headers: {
        cookie: "lanstage_session=embedder",
        origin: s.origin,
        "content-type": "application/zip",
      },
      body: new Uint8Array(await demoZip("terminal")),
    });
    expect(res.status).toBe(200);
    const family = ((await draft()).manifest.fonts as { family: string }[])[0]?.family ?? "";
    const page = await open("/theming/studio/yours");
    let loads = 0;
    page.on("load", () => (loads += 1));
    const primary = page.locator('input[name="primary"]');
    await primary.fill("abc");
    await primary.blur();
    const accent = page.locator('input[name="accent"]');
    await accent.fill("#7c5cff");
    await accent.blur();
    await expect.poll(() => page.isVisible(".lanstage-studio-notice")).toBe(true);
    await page.selectOption('select[name="body"]', family);
    const font = () =>
      draft().then((d) => (d.manifest.tokens as { fonts?: { body?: string } }).fonts?.body);
    await expect.poll(font).toBe(family);
    await page.waitForTimeout(500);
    expect(loads).toBe(0);
    expect([await primary.inputValue(), await accent.inputValue()]).toEqual(["abc", "#7c5cff"]);
    expect(await page.textContent(".lanstage-studio-notice")).toContain("hex digits");
  });

  it("stops the saves queued behind one refused as stale, and says another organiser changed it", async () => {
    await api("POST", "/api/theming/draft", { from: "defaults" });
    const before = (await draft()).manifest.brand;
    const page = await open("/theming/studio/yours");
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    let saves = 0;
    await page.route("**/api/theming/draft/brand", async (route: Route) => {
      saves += 1;
      if (saves > 1) return route.continue();
      await held;
      await route.fulfill({
        status: 409,
        json: { error: { code: "version_conflict", message: "The first save failed." } },
      });
    });
    const field = page.locator('input[name="primary"]');
    await field.fill("#7c5cff");
    await field.blur();
    await expect.poll(() => saves).toBe(1);
    await page.check('input[name="scheme"][value="light"]');
    release();
    await expect
      .poll(() => page.getAttribute(".lanstage-studio", "data-save-state"))
      .toBe("conflict");
    await page.waitForTimeout(600);
    expect(saves).toBe(1);
    expect(await page.textContent(".lanstage-studio-notice")).toContain("Another organiser");
    expect((await draft()).manifest.brand).toEqual(before);
  });

  it("saves a field still being typed in with the save under way", async () => {
    await api("POST", "/api/theming/draft", { from: "defaults" });
    const page = await open("/theming/studio/yours");
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    let saves = 0;
    await page.route("**/api/theming/draft/brand", async (route: Route) => {
      saves += 1;
      if (saves === 1) await held;
      await route.continue();
    });
    const version = (await draft()).draft_version;
    await page.check('input[name="scheme"][value="light"]');
    await expect.poll(() => saves).toBe(1);
    // Typed, never left: no change event comes before the first save ends.
    await page.locator('input[name="accent"]').fill("#7c5cff");
    release();
    await savedAfter(page, version + 1);
    expect(saves).toBe(2);
    expect((await draft()).manifest.brand).toMatchObject({ accent: "#7c5cff", scheme: "light" });
    expect(await page.inputValue('input[name="accent"]')).toBe("#7c5cff");
  });

  it("takes a file dropped on the logo box as the logo", async () => {
    await api("POST", "/api/theming/draft", { from: "defaults" });
    const page = await open("/theming/studio/yours");
    const bytes = [...(await png("#ff7a45", 32))];
    const version = (await draft()).draft_version;
    const [taken] = await Promise.all([
      page.evaluate((bytes) => {
        const data = new DataTransfer();
        data.items.add(new File([new Uint8Array(bytes)], "dropped.png", { type: "image/png" }));
        const box = document.querySelector(".lanstage-studio-drop");
        const events = ["dragover", "drop"].map(
          (type) => new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }),
        );
        for (const event of events) box?.dispatchEvent(event);
        // Not taken by the page, the browser would open the file and leave the Studio.
        return events.every((e) => e.defaultPrevented);
      }, bytes),
    ]);
    await savedAfter(page, version);
    expect(taken).toBe(true);
    expect((await draft()).manifest.images).toEqual({ logo: "images/logo.png" });
    expect(await page.locator("img.lanstage-studio-drop__logo").count()).toBe(1);
  });

  it("takes a refused logo out of the draft again and says why", async () => {
    await api("POST", "/api/theming/draft", { from: "defaults" });
    const page = await open("/theming/studio/yours");
    const logo = { name: "logo.svg", mimeType: "image/svg+xml", buffer: SCRIPTED };
    await page.setInputFiles('input[name="logo_file"]', logo);
    await expect
      .poll(() => page.getAttribute(".lanstage-studio", "data-save-state"))
      .toBe("failed");
    expect(await page.textContent(".lanstage-studio-notice")).toContain("images/logo.svg");
    // The page knows the version the refusal left, so the next change saves.
    await typeHex(page, "primary", "#7c5cff");
    const after = await draft();
    expect((after.files ?? []).map((f) => f.path)).not.toContain("images/logo.svg");
    expect(after.problems.filter((p) => p.severity === "error")).toEqual([]);
  });

  it("fixes a font the theme does not hold in one click", async () => {
    await api("POST", "/api/theming/draft", { from: "defaults" });
    const v = (await draft()).draft_version;
    await api("PATCH", "/api/theming/draft/tokens", {
      draft_version: v,
      tokens: { fonts: { body: "Inter" } },
    });
    const page = await open("/theming/studio/yours");
    expect(await page.locator('.lanstage-pagehead [data-action="publish"]').isDisabled()).toBe(
      true,
    );
    expect(await page.inputValue('select[name="body"]')).toBe("Inter");
    await act(page, '[data-action="font-system"][data-token="body"]');
    expect((await draft()).problems).toEqual([]);
    // Not the notice of a preview on a screen, which waits hidden above (#444).
    const title = ".lanstage-notice__title:not([data-screen-preview-title])";
    expect(await page.textContent(title)).toBe("Ready to publish");
    // With no font of its own left, the theme offers only the pairs.
    expect(await page.locator('select[name="body"]').count()).toBe(0);
  });

  it("sets the text font to a font the theme holds, and back to the system font", async () => {
    const res = await fetch(`${s.origin}/api/theming/draft/package`, {
      method: "PUT",
      headers: {
        cookie: "lanstage_session=embedder",
        origin: s.origin,
        "content-type": "application/zip",
      },
      body: new Uint8Array(await demoZip("terminal")),
    });
    expect(res.status).toBe(200);
    const fonts = (await draft()).manifest.fonts as { family: string }[];
    const family = fonts[0]?.family ?? "";
    expect(family).not.toBe("");
    const page = await open("/theming/studio/yours");
    await change(page, () => page.selectOption('select[name="body"]', ""));
    const tokens = () =>
      draft().then((d) => (d.manifest.tokens as { fonts?: { body?: string } }).fonts?.body);
    expect(await tokens()).toBeUndefined();
    await change(page, () => page.selectOption('select[name="body"]', family));
    expect(await tokens()).toBe(family);
    expect(await page.inputValue('select[name="body"]')).toBe(family);
  });

  it("saves only the tokens that changed", async () => {
    await api("POST", "/api/theming/draft", { from: "defaults" });
    const page = await open("/theming/studio/advanced");
    // A slider's drag, which Advanced saves by itself (it has no Save).
    await change(page, () =>
      page.locator('input[name="sizes.radius"]').evaluate((el: HTMLInputElement) => {
        el.value = "0";
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }),
    );
    const saved = await draft();
    expect(saved.manifest.mode).toBe("advanced");
    expect((saved.manifest.tokens as { sizes?: unknown }).sizes).toEqual({ radius: "0px" });
    expect((saved.manifest.tokens as { fonts?: unknown }).fonts).toBeUndefined();
  });
});
