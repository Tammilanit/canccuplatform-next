/// <reference lib="dom" />
/**
 * The Studio's one save in flight (#911), in Chromium: a page sends one save at a time and reads
 * itself again only after that save's answer, so a version it reads is its own last answer or
 * another organiser's; and the frames get only the tokens being tried, never the saved set. One
 * test for each race #906's review found, and two quick edits overtaken by another organiser.
 */
import type { Frame, Route } from "playwright-core";
import { describe, expect, it } from "vitest";
import { HUB, SCREEN, cssVar, eventDraft as startDraft, frame } from "./live-frames.js";
import { browser, studioSuite } from "./studio-page.js";

describe.skipIf(browser === undefined)("one save in flight", { timeout: 40_000 }, () => {
  const s = studioSuite();
  const { open, api, draft, savedAfter } = s;
  const eventDraft = () => startDraft(s);
  /** What the preview posted on the frame's root; a token nobody tries has none, so the CSS rules. */
  const inline = (f: Frame, name: string) =>
    f.evaluate((n) => document.documentElement.style.getPropertyValue(n), name);
  const state = (page: { getAttribute: (s: string, a: string) => Promise<string | null> }) =>
    page.getAttribute(".lanstage-studio", "data-save-state");

  it("posts no saved value to the frames once a save is read back, only what is tried", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    const hub = await frame(page, HUB);
    const before = (await draft()).draft_version;
    await page.click('input[name="roundness"][value="round"]', { force: true });
    await expect.poll(() => inline(hub, "--lanstage-radius")).toBe("1rem");
    await savedAfter(page, before);
    expect((await draft()).manifest.brand).toMatchObject({ roundness: "round" });
    // Saved, so no longer tried: the frame's own token CSS draws it (an Advanced draft's CSS may
    // redefine it there, which an inline value on the root would override).
    await expect.poll(async () => inline(await frame(page, HUB), "--lanstage-radius")).toBe("");
    await expect.poll(async () => cssVar(await frame(page, HUB), "--lanstage-radius")).toBe("1rem");
  });

  it("keeps a value typed after a save that stored nothing, until its own save is read back", async () => {
    const applied = await api("PUT", "/api/theming/draft/preset", {
      preset: "level-up",
      scheme: "sunset",
    });
    expect(applied.status).toBe(200);
    const page = await open("/theming/studio/advanced");
    const screen = await frame(page, SCREEN);
    await screen.waitForLoadState("load");
    const refreshes: Route[] = [];
    await page.route("**/theming/studio/advanced", (r) =>
      refreshes.length === 0 ? void refreshes.push(r) : r.continue(),
    );
    const saves: Route[] = [];
    await page.route("**/api/theming/draft/tokens", (r) => void saves.push(r));
    const set = (name: string, value: string) =>
      page.locator(`input[name="${name}"]`).evaluate((el: HTMLInputElement, v) => {
        el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }, value);
    // The value it already has: the tokens form stores nothing, and the page is read again.
    const accent = await page.locator('input[name="colors.accent"]').inputValue();
    await set("colors.accent", accent);
    await expect.poll(() => refreshes.length).toBe(1);
    const before = await cssVar(screen, "--lanstage-color-primary");
    const typed = before === "#123456" ? "#654321" : "#123456";
    await set("colors.primary", typed);
    await expect.poll(() => cssVar(screen, "--lanstage-color-primary")).toBe(typed);
    await page.waitForTimeout(600);
    await refreshes[0]?.continue();
    await page.waitForTimeout(500);
    // The typed colour is not saved yet: it is still tried in the frame.
    expect(await cssVar(screen, "--lanstage-color-primary")).toBe(typed);
    await page.unroute("**/api/theming/draft/tokens");
    await expect.poll(() => saves.length).toBe(1);
    await saves[0]?.continue();
    await expect
      .poll(
        async () =>
          ((await draft()).manifest.tokens as { colors?: { primary?: string } }).colors?.primary,
      )
      .toBe(typed);
    await expect.poll(() => state(page)).toBe("saved");
    expect(await page.isVisible(".lanstage-studio-notice")).toBe(false);
  });

  it("never takes its own newer save for another organiser's", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    const refreshes: Route[] = [];
    let holding = true;
    await page.route("**/theming/studio/yours", (r) =>
      refreshes.length === 0 ? void refreshes.push(r) : r.continue(),
    );
    // A save sent while the first refresh is held reaches the server; its answer waits.
    const answers: (() => Promise<void>)[] = [];
    await page.route("**/api/theming/draft/brand", async (r) => {
      if (refreshes.length === 0 || !holding) return r.continue();
      const answer = await r.fetch();
      answers.push(() => r.fulfill({ response: answer }));
    });
    const before = (await draft()).draft_version;
    await page.click('input[name="roundness"][value="round"]', { force: true });
    await expect.poll(() => refreshes.length).toBe(1);
    await page.click('input[name="font_pair"][value="space-inter"]', { force: true });
    await page.waitForTimeout(1_000);
    // The refresh reads whatever the server holds now, then the second save's answer lands.
    holding = false;
    await refreshes[0]?.continue();
    await page.waitForTimeout(300);
    for (const answer of answers.splice(0)) await answer();
    await savedAfter(page, before + 1);
    await page.waitForTimeout(300);
    expect(await state(page)).toBe("saved");
    expect(await page.isVisible(".lanstage-studio-notice")).toBe(false);
    expect((await draft()).manifest.brand).toMatchObject({
      roundness: "round",
      font_pair: "space-inter",
    });
  });

  it("keeps a box transparency moved while a save is in flight, and saves it next", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    const held: Route[] = [];
    let holding = true;
    await page.route("**/api/theming/draft/brand", (r) =>
      holding ? void held.push(r) : r.continue(),
    );
    const before = (await draft()).draft_version;
    await page.click('input[name="roundness"][value="round"]', { force: true });
    await expect.poll(() => held.length).toBe(1);
    // Moved with the keys, so no slider is `:active` when the save's refresh comes.
    const range = page.locator('input[name="box_opacity"]');
    await range.focus();
    await page.keyboard.press("ArrowLeft");
    const moved = await range.inputValue();
    holding = false;
    await held[0]?.continue();
    await savedAfter(page, before + 1);
    await expect
      .poll(async () => (await draft()).manifest.brand)
      .toMatchObject({ box_opacity: Number(moved) });
    expect(await page.locator('input[name="box_opacity"]').inputValue()).toBe(moved);
  });

  it("takes a look from the gallery out of the tried values once it is applied", async () => {
    await eventDraft();
    const page = await open("/theming/studio/");
    const before = (await draft()).draft_version;
    await page.click('[data-action="preset"][data-preset="default"][data-scheme="daylight"]');
    await savedAfter(page, before);
    expect((await draft()).manifest.preset).toEqual({ id: "default", scheme: "daylight" });
    await expect
      .poll(async () => inline(await frame(page, SCREEN), "--lanstage-color-background"))
      .toBe("");
  });

  it("refuses two quick edits once another organiser saved first, and stores neither", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    const saves: Route[] = [];
    await page.route("**/api/theming/draft/brand", (r) =>
      saves.length === 0 ? void saves.push(r) : r.continue(),
    );
    await page.click('input[name="roundness"][value="round"]', { force: true });
    await expect.poll(() => saves.length).toBe(1);
    await page.click('input[name="font_pair"][value="space-inter"]', { force: true });
    await page.waitForTimeout(600);
    const other = await api("PUT", "/api/theming/draft/preset", {
      preset: "default",
      scheme: "daylight",
      draft_version: (await draft()).draft_version,
    });
    expect(other.status).toBe(200);
    const theirs = await draft();
    await saves[0]?.continue();
    await expect.poll(() => state(page)).toBe("conflict");
    expect(await page.textContent(".lanstage-studio-notice")).toContain("Another organiser");
    await page.waitForTimeout(800);
    expect(await draft()).toEqual(theirs);
  });

  it("runs a Reset clicked while a save is read back, once it is read", async () => {
    const applied = await api("PUT", "/api/theming/draft/preset", {
      preset: "level-up",
      scheme: "sunset",
    });
    expect(applied.status).toBe(200);
    const page = await open("/theming/studio/advanced");
    const refreshes: Route[] = [];
    await page.route("**/theming/studio/advanced", (r) =>
      refreshes.length === 0 ? void refreshes.push(r) : r.continue(),
    );
    const input = 'input[name="colors.primary"]';
    const first = await page.locator(input).inputValue();
    await page.locator(input).evaluate(
      (el: HTMLInputElement, v) => {
        el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      },
      first === "#ff0000" ? "#00ff00" : "#ff0000",
    );
    await expect.poll(() => refreshes.length).toBe(1);
    await page.locator('[data-action="reset-ask"]').click();
    await page.locator('#lanstage-studio-reset [data-action="preset"]').click();
    await Promise.all([page.waitForEvent("load"), refreshes[0]?.continue()]);
    expect(await page.locator(input).inputValue()).toBe(first);
  });

  it("leaves a dialog open while a save is read back, and its answer runs", async () => {
    const applied = await api("PUT", "/api/theming/draft/preset", {
      preset: "level-up",
      scheme: "sunset",
    });
    expect(applied.status).toBe(200);
    const page = await open("/theming/studio/advanced");
    const refreshes: Route[] = [];
    await page.route("**/theming/studio/advanced", (r) =>
      refreshes.length === 0 ? void refreshes.push(r) : r.continue(),
    );
    const input = 'input[name="colors.primary"]';
    const first = await page.locator(input).inputValue();
    await page.locator(input).evaluate(
      (el: HTMLInputElement, v) => {
        el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      },
      first === "#ff0000" ? "#00ff00" : "#ff0000",
    );
    await expect.poll(() => refreshes.length).toBe(1);
    await page.locator('[data-action="reset-ask"]').click();
    await refreshes[0]?.continue();
    await page.waitForTimeout(500);
    expect(await page.isVisible("#lanstage-studio-reset")).toBe(true);
    await Promise.all([
      page.waitForEvent("load"),
      page.locator('#lanstage-studio-reset [data-action="preset"]').click(),
    ]);
    expect(await page.locator(input).inputValue()).toBe(first);
  });
});
