/// <reference lib="dom" />
/**
 * The races of the Studio's live preview in Chromium (#905): the page keeps one idea of the draft
 * (its version, its saved values, whether it exists), taken only from the server's answers. One
 * test for each way it drifted from the server's before: a save sent while an earlier one is re-read,
 * a save the server changed, another organiser's newer version, a draft gone between a save and its
 * re-read, a look whose apply fails, a value typed while an earlier save is re-read, and the Fonts
 * and Corners of every preset reaching the saved theme.
 */
import type { Frame, Route } from "playwright-core";
import { describe, expect, it } from "vitest";
import { generateColors } from "../src/brand.js";
import { minBoxOpacity } from "../src/contrast.js";
import { PRESETS, PRESET_IDS } from "../src/presets.js";
import { seeThrough } from "../src/studio-yours-background.js";
import { manifestTokens } from "../src/tokens.js";
import { HUB, PHONE, SCREEN, cssVar, eventDraft as startDraft, frame } from "./live-frames.js";
import { png } from "./drafting.js";
import { browser, studioSuite } from "./studio-page.js";

describe.skipIf(browser === undefined)("the live preview's races", { timeout: 40_000 }, () => {
  const s = studioSuite();
  const { open, api, draft, savedAfter } = s;
  const eventDraft = () => startDraft(s);
  const root = ".lanstage-studio";
  /** What the preview posted on the frame's root; a token nobody tried has none, so the CSS rules. */
  const inline = (f: Frame, name: string) =>
    f.evaluate((n) => document.documentElement.style.getPropertyValue(n), name);

  it("shows the raised box transparency the screens draw, in the frame and on the slider", async () => {
    await eventDraft();
    // Colours whose boxes need more than 0.5 of solid (box-opacity.test.ts).
    const brand = { primary: "#ff4fd8", accent: "#22e4ff", scheme: "dark" as const };
    const min = minBoxOpacity(generateColors(brand).colors);
    expect(min).toBeGreaterThan(0.5);
    const put = await api("PUT", "/api/theming/draft/brand", {
      ...brand,
      box_opacity: 1,
      draft_version: (await draft()).draft_version,
    });
    expect(put.status).toBe(200);
    const page = await open("/theming/studio/yours");
    const slider = page.locator('input[name="box_opacity"]');
    const screen = await frame(page, SCREEN);
    const before = (await draft()).draft_version;
    await slider.fill("0.5");
    await expect.poll(() => cssVar(screen, "--lanstage-box-opacity")).toBe("0.5");
    await savedAfter(page, before);
    expect((await draft()).manifest.brand).toMatchObject({ box_opacity: min });
    // The save raised it: the frame and the slider show what the screens draw, not what was asked.
    await expect.poll(() => cssVar(screen, "--lanstage-box-opacity")).toBe(String(min));
    await expect.poll(() => slider.inputValue()).toBe(String(min));
    await expect
      .poll(() => page.locator('output[for="lanstage-studio-box-opacity"]').textContent())
      .toBe(seeThrough(min));
  });

  it("never names an older version than the last save, and sends none while one is re-read", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    // The first refresh is held: one save in flight, read back before the next is sent (#911).
    const refreshes: Route[] = [];
    await page.route("**/theming/studio/yours", (r) =>
      refreshes.length === 0 ? void refreshes.push(r) : r.continue(),
    );
    let puts = 0;
    await page.route("**/api/theming/draft/brand", (r) => {
      puts += 1;
      return r.continue();
    });
    let before = (await draft()).draft_version;
    await page.click('input[name="roundness"][value="round"]', { force: true });
    await expect.poll(() => refreshes.length).toBe(1);
    await page.click('input[name="roundness"][value="square"]', { force: true });
    await page.waitForTimeout(800);
    expect(puts).toBe(1);
    await refreshes[0]?.continue();
    await savedAfter(page, before + 1);
    expect(puts).toBe(2);
    before = (await draft()).draft_version;
    await page.click('input[name="font_pair"][value="space-inter"]', { force: true });
    await savedAfter(page, before);
    expect(await page.getAttribute(".lanstage-studio", "data-save-state")).toBe("saved");
    expect((await draft()).manifest.brand).toMatchObject({
      roundness: "square",
      font_pair: "space-inter",
    });
  });

  it("stops, rather than adopt a version another organiser wrote before the refresh was read", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    let hold = true;
    await page.route("**/theming/studio/yours", async (r) => {
      if (!hold) return r.continue();
      hold = false;
      // Another organiser saves after this page's save and before its refresh is read.
      const other = await api("PUT", "/api/theming/draft/preset", {
        preset: "default",
        scheme: "daylight",
        draft_version: (await draft()).draft_version,
      });
      expect(other.status).toBe(200);
      await r.continue();
    });
    const before = (await draft()).draft_version;
    await page.click('input[name="roundness"][value="round"]', { force: true });
    await page.waitForFunction(
      () =>
        document.querySelector<HTMLElement>(".lanstage-studio")?.dataset.saveState === "conflict",
    );
    expect(await page.textContent(".lanstage-studio-notice")).toContain("Another organiser");
    const stored = await draft();
    expect(stored.draft_version).toBeGreaterThan(before + 1);
    await page.click('input[name="roundness"][value="square"]', { force: true });
    await page.waitForTimeout(800);
    expect(await draft()).toEqual(stored);
  });

  it("shows the draft's colours again when a look is refused, or kept out by Keep my draft", async () => {
    await eventDraft();
    const page = await open("/theming/studio/");
    const screen = await frame(page, SCREEN);
    const tokens = (await draft()).manifest.tokens as { colors: { background: string } };
    const night = tokens.colors.background;
    await expect.poll(() => cssVar(screen, "--lanstage-color-background")).toBe(night);
    await page.route("**/api/theming/draft/preset", (r) =>
      r.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "missing_right", message: "No." } }),
      }),
    );
    await page.click('[data-action="preset"][data-preset="default"][data-scheme="daylight"]');
    await expect.poll(() => page.isVisible(".lanstage-studio-notice")).toBe(true);
    await expect.poll(() => cssVar(screen, "--lanstage-color-background")).toBe(night);

    // Own CSS under the preset: the look waits for a yes, and the frames with it.
    await page.unroute("**/api/theming/draft/preset");
    const css = await fetch(
      `${s.origin}/api/theming/draft/file?path=css%2Fextra.css&draft_version=${(await draft()).draft_version}`,
      {
        method: "PUT",
        headers: { cookie: "lanstage_session=embedder", origin: s.origin },
        body: "a { color: red; }",
      },
    );
    expect(css.status).toBe(200);
    const asked = await open("/theming/studio/");
    const asking = await frame(asked, SCREEN);
    await expect.poll(() => cssVar(asking, "--lanstage-color-background")).toBe(night);
    await asked.click('[data-action="preset"][data-preset="default"][data-scheme="daylight"]');
    await expect.poll(() => asked.isVisible("#lanstage-studio-replace")).toBe(true);
    await asked.click('#lanstage-studio-replace [data-action="dialog-close"]');
    await asked.waitForTimeout(300);
    expect(await cssVar(asking, "--lanstage-color-background")).toBe(night);
    expect((await draft()).manifest.preset).toEqual({ id: "default", scheme: "night" });
  });

  it("keeps a logo picked just before an earlier save's refresh lands", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    const held: Route[] = [];
    await page.route("**/theming/studio/yours", (r) =>
      held.length === 0 ? void held.push(r) : r.continue(),
    );
    const before = (await draft()).draft_version;
    await page.click('input[name="roundness"][value="round"]', { force: true });
    await expect.poll(() => held.length).toBe(1);
    await page.setInputFiles('input[name="logo_file"]', {
      name: "logo.png",
      mimeType: "image/png",
      buffer: await png("#ff0000", 64),
    });
    // The refresh lands inside the 400 ms before the logo's save.
    await held[0]?.continue();
    const logo = async () => ((await draft()).manifest.images as { logo?: string }).logo;
    await expect.poll(logo, { timeout: 15_000 }).toBe("images/logo.png");
    await savedAfter(page, before);
  });

  it("reloads to the start when the draft went away between a save and its re-read", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    let held = true;
    await page.route("**/theming/studio/yours", async (r) => {
      if (!held) return r.continue();
      held = false;
      // Another organiser discards the draft after this page's save and before its re-read.
      const gone = await api(
        "DELETE",
        `/api/theming/draft?draft_version=${(await draft()).draft_version}`,
      );
      expect(gone.status).toBe(204);
      await r.continue();
    });
    await Promise.all([
      page.waitForEvent("load", { timeout: 15_000 }),
      page.click('input[name="roundness"][value="round"]', { force: true }),
    ]);
    // The page as it is now: no draft, and the start offered rather than made (a reload never starts).
    await page.waitForSelector('[data-action="start"]');
    expect(await page.getAttribute(root, "data-draft-version")).toBeNull();
    await page.waitForTimeout(500);
    expect((await api("GET", "/api/theming/draft")).status).toBe(404);
  });

  it("keeps a colour typed while an earlier save is re-read, in every frame", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    const refreshes: Route[] = [];
    await page.route("**/theming/studio/yours", (r) =>
      refreshes.length === 0 ? void refreshes.push(r) : r.continue(),
    );
    const before = (await draft()).draft_version;
    await page.click('input[name="roundness"][value="round"]', { force: true });
    await expect.poll(() => refreshes.length).toBe(1);
    // The colour's own save waits for the first save's re-read, and is then held too, so the frames
    // are read after the re-read and before the colour is saved.
    const saves: Route[] = [];
    await page.route("**/api/theming/draft/brand", (r) => void saves.push(r));
    await page.locator('input[data-hex-for="primary"]').fill("#ff7a45");
    await page.waitForTimeout(600);
    expect(saves).toHaveLength(0);
    await refreshes[0]?.continue();
    await expect.poll(() => saves.length).toBe(1);
    for (const selector of [SCREEN, PHONE, HUB]) {
      await expect
        .poll(async () => cssVar(await frame(page, selector), "--lanstage-color-primary"))
        .toBe("#ff7a45");
    }
    await page.unroute("**/api/theming/draft/brand");
    await saves[0]?.continue();
    await savedAfter(page, before + 1);
    expect((await draft()).manifest.brand).toMatchObject({
      primary: "#ff7a45",
      roundness: "round",
    });
    // The save's answer comes before the page's re-read and the screen frame's reload to the new
    // version, so the frame is read once it has settled, not in between.
    await expect
      .poll(async () => cssVar(await frame(page, SCREEN), "--lanstage-color-primary"))
      .toBe("#ff7a45");
  });

  it("saves Fonts and Corners on every preset, and the frames show the saved theme", async () => {
    for (const preset of PRESET_IDS) {
      const applied = await api("PUT", "/api/theming/draft/preset", {
        preset,
        scheme: PRESETS.get(preset)?.schemes[0]?.id,
        ...((await api("GET", "/api/theming/draft")).status === 200
          ? { draft_version: (await draft()).draft_version }
          : {}),
      });
      expect(applied.status, preset).toBe(200);
      const page = await open("/theming/studio/yours");
      const before = (await draft()).draft_version;
      await page.click('input[name="font_pair"][value="space-inter"]', { force: true });
      await page.click('input[name="roundness"][value="round"]', { force: true });
      await savedAfter(page, before);
      const tokens = manifestTokens((await draft()).manifest);
      expect(tokens.fonts.heading, preset).toBe("Space Grotesk");
      expect(tokens.fonts.body, preset).toBe("Inter");
      expect(tokens.sizes.radius, preset).toBe("1rem");
      const hub = await frame(page, HUB);
      await expect.poll(() => cssVar(hub, "--lanstage-radius")).toBe("1rem");
      await expect.poll(() => cssVar(hub, "--lanstage-font-heading")).toContain("Space Grotesk");
      await page.close();
    }
  }, 120_000);

  it("leaves a token the draft's own CSS sets to that CSS, on load and after a save", async () => {
    await eventDraft();
    const css = await fetch(
      `${s.origin}/api/theming/draft/file?path=css%2Ftheme.css&draft_version=${(await draft()).draft_version}`,
      {
        method: "PUT",
        headers: { cookie: "lanstage_session=embedder", origin: s.origin },
        body: ":root { --lanstage-radius: 0 !important; }",
      },
    );
    expect(css.status).toBe(200);
    // The theme lists the file, as Advanced's editor does after the first save.
    const listed = await api("PATCH", "/api/theming/draft/parts", {
      draft_version: ((await css.json()) as { draft_version: number }).draft_version,
      css: ["css/theme.css"],
    });
    expect(listed.status).toBe(200);
    const page = await open("/theming/studio/yours");
    const hub = await frame(page, HUB);
    // Nothing edited: the saved values are not posted over what the theme's CSS sets.
    await page.waitForTimeout(300);
    expect(await cssVar(hub, "--lanstage-radius")).toBe("0");
    expect(await inline(hub, "--lanstage-radius")).toBe("");
    const before = (await draft()).draft_version;
    await page.click('input[name="font_pair"][value="space-inter"]', { force: true });
    await savedAfter(page, before);
    // The frame loads the saved version again; poll through its navigation.
    await expect.poll(() => cssVar(hub, "--lanstage-font-heading")).toContain("Space Grotesk");
    await expect.poll(() => cssVar(hub, "--lanstage-radius")).toBe("0");
    await expect.poll(() => inline(hub, "--lanstage-radius")).toBe("");
  });
});
