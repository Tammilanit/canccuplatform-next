/// <reference lib="dom" />
/**
 * The screen preview's background and its chips in Chromium (#895): the state the Studio posts to
 * screen's virtual screen carries the draft's own background (its looks and switches, its picture
 * at the draft's address), so the stage the chips move is the draft's; a chip posts its moment to
 * the screen frame; and a chip the draft's background cannot answer says so and cannot be clicked.
 * Screen's API and its virtual screen are stood in for; the stand-in keeps every message.
 */
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { png } from "./drafting.js";
import { browser, studioSuite } from "./studio-page.js";

interface Message {
  type: string;
  state?: { theme?: { backdrop?: Record<string, unknown> } } & Record<string, unknown>;
}

const zone = {
  state_version: 1,
  time: new Date().toISOString(),
  tenant: { id: "local", name: "Demo Event", time_zone: "UTC", status: "live" },
  device: { id: "mirror", name: "Main", mirror: true },
  zone: { key: "main", name: "Main", epoch: "e1" },
  theme: {
    revision: 1,
    tokens_css_url: "/theming/a/tokens.css",
    css_url: null,
    logo_url: null,
    templates: [],
    layouts: [],
    // The published look's background, which the draft's must replace.
    backdrop: { looks: ["waves"], game_art: true, daylight: true, hype: true },
  },
  layout: {
    id: "pulse",
    name: "Pulse",
    aspect: "16:9",
    grid: { columns: 12, rows: 12 },
    regions: [],
  },
  regions: [],
};

describe.skipIf(browser === undefined)(
  "the preview's chips in Chromium",
  { timeout: 30_000 },
  () => {
    const s = studioSuite();
    const { api, draft, context } = s;

    async function studio(path = "/theming/studio/yours"): Promise<Page> {
      const page = await (await context()).newPage();
      await page.route("**/api/screen/zones", (r) =>
        r.fulfill({ json: { zones: [{ key: "main", name: "Main" }] } }),
      );
      await page.route("**/api/screen/zones/main/state", (r) => r.fulfill({ json: zone }));
      await page.route("**/screen/zones/main", (r) =>
        r.fulfill({
          contentType: "text/html",
          body: `<body><script>window.seen = []; addEventListener("message", (e) => { window.seen.push(e.data); if (e.data.type === "lanstage-screen-preview") e.source.postMessage({ type: "lanstage-screen-preview-drawn", id: e.data.id }, e.origin); });</script></body>`,
        }),
      );
      await page.goto(s.origin + path);
      return page;
    }
    const seen = async (page: Page): Promise<Message[]> =>
      (await page
        .frame({ url: /\/screen\/zones\/main$/ })
        ?.evaluate(() => (window as unknown as { seen?: Message[] }).seen)) ?? [];
    const lastState = async (page: Page) =>
      (await seen(page)).filter((m) => m.type === "lanstage-screen-preview").at(-1)?.state;

    it("posts the draft's background, not the published one", async () => {
      const applied = await api("PUT", "/api/theming/draft/preset", {
        preset: "synthwave",
        scheme: "sunset",
      });
      expect(applied.status).toBe(200);
      const page = await studio();
      await expect
        .poll(async () => (await lastState(page))?.theme?.backdrop)
        .toEqual({
          looks: ["glows", "gradient"],
          game_art: false,
          daylight: true,
          hype: true,
        });
    });

    it("posts the draft's own picture at its draft address", async () => {
      await api("POST", "/api/theming/draft", { from: "defaults" });
      const q = `path=${encodeURIComponent("images/stage.png")}&draft_version=${(await draft()).draft_version}`;
      const put = await fetch(`${s.origin}/api/theming/draft/file?${q}`, {
        method: "PUT",
        headers: {
          cookie: "lanstage_session=embedder",
          origin: s.origin,
          "content-type": "image/png",
        },
        body: new Uint8Array(await png("#336699", 64)),
      });
      expect(put.status).toBe(200);
      const parts = await api("PATCH", "/api/theming/draft/parts", {
        draft_version: ((await put.json()) as { draft_version: number }).draft_version,
        backdrop_image: "images/stage.png",
      });
      expect(parts.status).toBe(200);
      const page = await studio("/theming/studio/advanced");
      await expect
        .poll(async () => (await lastState(page))?.theme?.backdrop?.image_url)
        .toMatch(/^\/theming\/draft\/[0-9a-f]{64}\.png$/);
    });

    it("posts each chip's moment to the screen frame", async () => {
      await api("PUT", "/api/theming/draft/preset", { preset: "default", scheme: "night" });
      const page = await studio();
      await expect.poll(async () => (await lastState(page)) !== undefined).toBe(true);
      await page.locator('input[name="lanstage-live-scene"][value="live"]').check({ force: true });
      await page
        .locator('input[name="lanstage-live-daypart"][value="late"]')
        .check({ force: true });
      await expect
        .poll(async () =>
          (await seen(page))
            .filter((m) => m.type === "lanstage-theme-live" && m.state !== undefined)
            .at(-1),
        )
        .toEqual({ type: "lanstage-theme-live", state: { scene: "live", daypart: "late" } });
    });

    it("says so where the draft's background answers neither chip", async () => {
      const applied = await api("PUT", "/api/theming/draft/preset", {
        preset: "default",
        scheme: "night",
      });
      const brand = await api("PUT", "/api/theming/draft/brand", {
        draft_version: ((await applied.json()) as { draft_version: number }).draft_version,
        primary: "#ff7a45",
        accent: "#7c5cff",
        scheme: "dark",
        backdrop: { looks: ["glows"], hype: false, daylight: false },
      });
      expect(brand.status).toBe(200);
      const page = await studio();
      for (const name of ["scene", "daypart"]) {
        const chips = page.locator(`input[name="lanstage-live-${name}"]`);
        expect(await chips.count()).toBe(3);
        for (const chip of await chips.all()) expect(await chip.isDisabled()).toBe(true);
      }
      const said = await page.locator(".lanstage-studio-chips").textContent();
      expect(said).toContain("This look keeps its background the same however busy it is.");
      expect(said).toContain("This look keeps its background the same all day.");
    });
  },
);
