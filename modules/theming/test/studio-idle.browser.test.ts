/// <reference lib="dom" />
/**
 * An edit is never lost (#924), in Chromium: what is changed while a save or its refresh runs is
 * sent by the next save, a click held behind a save waits until the page is idle, and a refresh
 * that fails frees the page. One test for each case #914's review found.
 */
import type { Page, Route } from "playwright-core";
import { describe, expect, it } from "vitest";
import { eventDraft as startDraft } from "./live-frames.js";
import { heldDraft, openStudio, zoneState } from "./screen-preview-page.js";
import { browser, studioSuite } from "./studio-page.js";

describe.skipIf(browser === undefined)("an edit made during a save", { timeout: 40_000 }, () => {
  const s = studioSuite();
  const { open, api, draft, savedAfter } = s;
  const eventDraft = () => startDraft(s);
  const state = (page: Page) => page.getAttribute(".lanstage-studio", "data-save-state");
  /** Sets a value as a person's drag or pick would, with the events the browser sends. */
  const setValue = (page: Page, selector: string, value: string) =>
    page.locator(selector).evaluate((el: HTMLInputElement, v) => {
      el.value = v;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
  const tokens = async () =>
    (await draft()).manifest.tokens as Record<string, Record<string, string> | undefined>;

  it("keeps a box transparency moved while the save's refresh is read, and saves it next", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    const refreshes: Route[] = [];
    await page.route("**/theming/studio/yours", (r) =>
      refreshes.length === 0 ? void refreshes.push(r) : r.continue(),
    );
    const before = (await draft()).draft_version;
    await page.click('input[name="roundness"][value="round"]', { force: true });
    await expect.poll(() => refreshes.length).toBe(1);
    // Moved with the keys, so no slider is `:active` when the refresh is drawn.
    const range = page.locator('input[name="box_opacity"]');
    await range.focus();
    await page.keyboard.press("ArrowLeft");
    const moved = await range.inputValue();
    await refreshes[0]?.continue();
    await savedAfter(page, before + 1);
    await expect
      .poll(async () => (await draft()).manifest.brand)
      .toMatchObject({ roundness: "round", box_opacity: Number(moved) });
    expect(await page.locator('input[name="box_opacity"]').inputValue()).toBe(moved);
  });

  it("runs a Publish clicked during a save once, after the previews show the saved version", async () => {
    // A draft with its own CSS: Publish waits for the previews to show each saved version (D10).
    await heldDraft(s);
    const family = ((await draft()).manifest.fonts as { family: string }[])[0]?.family ?? "";
    const { page } = await openStudio(s, { main: zoneState("Main", null, []) }, { ack: true });
    const publish = page.locator('.lanstage-pagehead [data-action="publish"]');
    await expect.poll(() => publish.isDisabled(), { timeout: 15_000 }).toBe(false);
    const saves: Route[] = [];
    let holding = true;
    await page.route("**/api/theming/draft/tokens", (r) =>
      holding ? void saves.push(r) : r.continue(),
    );
    // The hub frames' loads of the saved version wait, and Publish with them.
    const loads: Route[] = [];
    await page.route("**/theming/studio/preview/hub**", (r) => void loads.push(r));
    let publishes = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/theming/draft/publish")) publishes += 1;
    });
    await page.selectOption('select[name="body"]', family);
    await expect.poll(() => saves.length).toBe(1);
    await publish.click();
    holding = false;
    await saves[0]?.continue();
    await expect.poll(() => loads.length).toBeGreaterThan(0);
    await page.waitForTimeout(1_000);
    // The page drew the saved version; the previews have not: nothing is published yet.
    expect(publishes).toBe(0);
    expect(await publish.isDisabled()).toBe(true);
    await page.unroute("**/theming/studio/preview/hub**");
    await Promise.all([
      page.waitForEvent("load", { timeout: 15_000 }),
      ...loads.splice(0).map((r) => r.continue()),
    ]);
    expect(publishes).toBe(1);
    expect((await (await api("GET", "/api/theming/current")).json()) as unknown).toMatchObject({
      revision: 1,
    });
  });

  it("saves a token changed on Advanced while the editor's file is saved", async () => {
    const applied = await api("PUT", "/api/theming/draft/preset", {
      preset: "level-up",
      scheme: "sunset",
    });
    expect(applied.status).toBe(200);
    // A box look's template: the editor holds no CSS (#1592).
    const page = await open(
      "/theming/studio/advanced?edit=templates%2Fclock.mustache#lanstage-studio-editor",
    );
    const held: Route[] = [];
    let holding = true;
    await page.route("**/api/theming/draft/file?*", (r) =>
      holding && r.request().method() === "PUT" ? void held.push(r) : r.continue(),
    );
    const editor = page.locator("textarea.lanstage-studio-editor__text");
    await editor.fill(`${await editor.inputValue()}\n<p class="t-idle">{{title}}</p>\n`);
    await page.locator("form.lanstage-studio-editor").evaluate((f: HTMLFormElement) => {
      f.requestSubmit();
    });
    await expect.poll(() => held.length).toBe(1);
    const input = 'input[name="colors.primary"]';
    const typed = (await page.locator(input).inputValue()) === "#123456" ? "#654321" : "#123456";
    await setValue(page, input, typed);
    // Its 400 ms pass while the file's save is in flight.
    await page.waitForTimeout(800);
    holding = false;
    await held[0]?.continue();
    await expect
      .poll(async () => (await tokens()).colors?.primary, { timeout: 15_000 })
      .toBe(typed);
    await expect.poll(() => state(page)).toBe("saved");
  });

  it("frees the page and says so when the refresh's body cannot be read", async () => {
    await eventDraft();
    const page = await open("/theming/studio/yours");
    // The connection drops while the page is read again: the response came, its body never does.
    await page.evaluate(() => {
      const real = window.fetch.bind(window);
      let failed = false;
      window.fetch = async (input, init) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (failed || url !== location.href) return real(input, init);
        failed = true;
        const body = new ReadableStream({
          start: (c) => {
            c.error(new TypeError("network error"));
          },
        });
        return new Response(body, { status: 200, headers: { "content-type": "text/html" } });
      };
    });
    let loads = 0;
    page.on("load", () => (loads += 1));
    const before = (await draft()).draft_version;
    await page.click('input[name="roundness"][value="round"]', { force: true });
    await expect.poll(() => page.isVisible(".lanstage-studio-notice")).toBe(true);
    expect(await page.textContent(".lanstage-studio-notice")).toContain("could not be read again");
    expect(await state(page)).not.toBe("saving");
    // Idle again: the next change saves, and its refresh draws the page.
    await page.click('input[name="font_pair"][value="space-inter"]', { force: true });
    await savedAfter(page, before + 1);
    expect((await draft()).manifest.brand).toMatchObject({
      roundness: "round",
      font_pair: "space-inter",
    });
    expect(loads).toBe(0);
  });
});
