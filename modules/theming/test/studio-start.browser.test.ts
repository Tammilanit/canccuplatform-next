/// <reference lib="dom" />
/**
 * Make it yours and Advanced without a draft (#895), in Chromium: right after Publish (which ends
 * the draft) the tab starts a draft from the published look and opens on it, and before anything
 * is published from the look the event shows; it never sends the organiser back to the gallery.
 */
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { browser, studioSuite } from "./studio-page.js";

describe.skipIf(browser === undefined)("a depth without a draft", { timeout: 40_000 }, () => {
  const s = studioSuite();
  const { open, api, change } = s;
  const draft = async () =>
    (await (await api("GET", "/api/theming/draft")).json()) as {
      base_revision: number;
      manifest: Record<string, unknown>;
    };

  /** Synthwave · Sunset with round corners, published, so no draft is left. */
  async function published(): Promise<void> {
    const applied = await api("PUT", "/api/theming/draft/preset", {
      preset: "synthwave",
      scheme: "sunset",
    });
    expect(applied.status).toBe(200);
    const done = await api("POST", "/api/theming/draft/publish", {
      draft_version: ((await applied.json()) as { draft_version: number }).draft_version,
    });
    expect(done.status).toBe(201);
    expect((await api("GET", "/api/theming/draft")).status).toBe(404);
  }

  /** The page once it holds the draft it started: the start reloads it on the same tab. */
  async function started(page: Page, tab: string): Promise<void> {
    await page.waitForSelector(".lanstage-studio[data-draft-version]", { timeout: 15_000 });
    expect(new URL(page.url()).pathname).toBe(`/theming/studio/${tab}`);
  }

  for (const tab of ["yours", "advanced"]) {
    it(`opens ${tab} on the published look, and a change saves into it`, async () => {
      await published();
      const page = await open(`/theming/studio/${tab}`);
      await started(page, tab);
      const d = await draft();
      expect(d.base_revision).toBe(1);
      expect(d.manifest.preset).toEqual({ id: "synthwave", scheme: "sunset" });
      // Nothing to pick again: the tab's own controls, no gallery.
      expect(await page.locator('[data-refresh="gallery"]').count()).toBe(0);
      if (tab === "yours") {
        await change(page, () =>
          page.locator('input[name="roundness"][value="square"]').check({ force: true }),
        );
        expect(((await draft()).manifest.brand as { roundness?: string }).roundness).toBe("square");
      }
    });
  }

  it("starts from the look the event shows when nothing is published yet", async () => {
    const page = await open("/theming/studio/yours");
    await started(page, "yours");
    const d = await draft();
    expect(d.base_revision).toBe(0);
    expect(d.manifest.name).toBe("Default");
  });

  it("says why and stays on the tab when the draft cannot start", async () => {
    // A refusal of the start (here a role without the right, as the API would say it).
    const page = await (await s.context()).newPage();
    await page.route("**/api/theming/draft", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await route.fulfill({
        status: 403,
        json: { error: { code: "missing_right", message: "No." } },
      });
    });
    await page.goto(`${s.origin}/theming/studio/advanced`);
    await page.waitForSelector(".lanstage-studio-notice:not([hidden])", { timeout: 15_000 });
    expect(await page.textContent(".lanstage-studio-notice")).toContain(
      "Your role doesn't include",
    );
    expect(new URL(page.url()).pathname).toBe("/theming/studio/advanced");
    // Once refused, it offers the start as a button instead of trying again by itself.
    expect(await page.locator('[data-action="start"]').isVisible()).toBe(true);
    expect((await api("GET", "/api/theming/draft")).status).toBe(404);
  });
});
