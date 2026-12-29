/// <reference lib="dom" />
/**
 * Priorities in Chromium (#624, mockup 08): static/moments.js moves a class by its handle with a
 * mouse, a finger or the arrow keys, keeps Emergency first and the draft in the form and the
 * address, and the rules' slider says its value in words. The page is the server's own view.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { DEFAULT_AIR } from "../src/air-settings.js";
import { DEFAULT_TIMES } from "../src/times.js";
import { type Class, DEFAULT_ORDER } from "../src/arbiter.js";
import type { RuleView } from "../src/rules.js";
import { prioritiesView } from "../src/settings-views.js";
import { launch } from "./chromium.js";

const browser = await launch();
const file = (url: URL | string) => readFileSync(url, "utf8");
const css = [
  file(createRequire(import.meta.url).resolve("@lanstage/ui/ui.css")),
  file(new URL("../static/moments.css", import.meta.url)),
  file(new URL("../static/organiser.css", import.meta.url)),
].join("\n");
const script = file(new URL("../static/moments.js", import.meta.url));

const RULE: RuleView = {
  rule_id: "standings",
  on: ["tournament.leaderboard.changed"],
  template: "leaderboard",
  templates: ["leaderboard"],
  enabled: true,
  class: "tournament",
  regions: ["hero", "rail"],
  ttl_seconds: 120,
  zones: [],
  cue: null,
  revision: 0,
};

const ORIGIN = "http://moments.test";

const view = (stored: readonly Class[]) =>
  String(
    prioritiesView({
      scope: "",
      order: stored,
      draft: false,
      zones: ["main"],
      zoneName: (z) => z,
      own: [],
      revision: 0,
      air: DEFAULT_AIR,
      times: DEFAULT_TIMES,
      preview: null,
      rules: [RULE],
      cues: ["tournament.start"],
      canWrite: true,
    }),
  );

async function open(width: number, height = 900, stored = DEFAULT_ORDER): Promise<Page> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true });
  const page = await context.newPage();
  const body = view(stored);
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><head><style>${css}</style></head><body class="lanstage-page">${body}<script>${script}</script></body></html>`,
    }),
  );
  await page.goto(`${ORIGIN}/moments/priorities?scope=`);
  return page;
}

const order = (page: Page) =>
  page.$$eval("[data-order] > li", (rows) => rows.map((r) => (r as HTMLElement).dataset.class));
const handle = (page: Page, c: string) => page.locator(`[data-class="${c}"] [data-order-handle]`);
// The stream has no row while nothing fills it (#1672); the order sent keeps it second, as stored.
const sent = (shown: (string | undefined)[]) => [shown[0], "stream", ...shown.slice(1)].join(",");

describe.skipIf(browser === undefined)("Priorities in Chromium", { timeout: 30_000 }, () => {
  afterAll(async () => {
    await browser?.close();
  });

  it("moves a class with the arrow keys, says where, and keeps the draft", async () => {
    const page = await open(1280);
    await handle(page, "tournament").focus();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    const now = await order(page);
    expect(DEFAULT_ORDER.indexOf("tournament")).toBe(6);
    expect(now).not.toContain("stream");
    expect(now.indexOf("tournament")).toBe(3);
    expect(await page.textContent("[data-order-said]")).toBe("Tournament: 4 of 9");
    expect(await page.inputValue("[data-order-input]")).toBe(sent(now));
    expect(await page.isVisible("[data-order-unsaved]")).toBe(true);
    expect(new URL(page.url()).searchParams.get("order")).toBe(sent(now));
    // The focus stays on the handle, so the next press moves it again.
    expect(await page.evaluate(() => document.activeElement?.closest("li")?.dataset.class)).toBe(
      "tournament",
    );
    await handle(page, "announcement").focus();
    await page.keyboard.press("ArrowUp");
    expect((await order(page))[0]).toBe("emergency");
  });

  it("saves the order the no-script arrows send, wherever the hidden class is stored (#1675)", async () => {
    // The stream is hidden and stored sixth: a move past its neighbours leaves it where it was.
    const stored: Class[] = [
      "emergency",
      "announcement",
      "spotlight",
      "finals",
      "storyboard",
      "stream",
      "tournament",
      "hot_game",
      "reactions",
      "ticker",
    ];
    const markup = view(stored);
    // The no-script arrow's link: the draft it sends is its `order`.
    const arrow = (name: string, way: string) => {
      const found = new RegExp(
        `href="[^"]*order=([^"&]*)"\\s+aria-label="Move ${name} ${way}"`,
      ).exec(markup);
      if (found === null) throw new Error(`no ${way} arrow for ${name}`);
      return found[1];
    };
    for (const [c, name, key, way] of [
      ["tournament", "Tournament", "ArrowUp", "up"],
      ["storyboard", "Storyboard", "ArrowDown", "down"],
      ["hot_game", "Hot game", "ArrowUp", "up"],
      ["finals", "Finals", "ArrowDown", "down"],
    ] as const) {
      const page = await open(1280, 900, stored);
      await handle(page, c).focus();
      await page.keyboard.press(key);
      expect(await page.inputValue("[data-order-input]"), `${c} ${way}`).toBe(arrow(name, way));
      await page.context().close();
    }
  });

  it("drags a class with the mouse, never above Emergency", async () => {
    const page = await open(1280);
    const from = await handle(page, "ticker").boundingBox();
    const top = await page.locator('[data-class="emergency"]').boundingBox();
    if (from === null || top === null) throw new Error("no rows drawn");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 10, top.y + 2, { steps: 12 });
    await page.mouse.up();
    const now = await order(page);
    expect(now.slice(0, 2)).toEqual(["emergency", "ticker"]);
    expect(await page.inputValue("[data-order-input]")).toBe(sent(now));
  });

  it("drags a class with a finger on a phone", async () => {
    // Tall enough that both rows are in view: a touch lands only on what is drawn.
    const page = await open(390, 1600);
    const from = await handle(page, "reactions").boundingBox();
    const to = await page.locator('[data-class="announcement"]').boundingBox();
    if (from === null || to === null) throw new Error("no rows drawn");
    const cdp = await page.context().newCDPSession(page);
    const at = (y: number) => [{ x: from.x + from.width / 2, y }];
    const start = from.y + from.height / 2;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(start) });
    for (let y = start; y > to.y + 2; y -= 20)
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(y) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(to.y + 2) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const now = await order(page);
    expect(now.indexOf("reactions")).toBe(1);
    expect(now.indexOf("announcement")).toBe(2);
  });

  it("edits each class's stale time on its row, sent with the Airtime form (D13)", async () => {
    const page = await open(390);
    const named = (name: string) =>
      page.evaluate(
        (n) =>
          (document.getElementById("moments-airtime") as HTMLFormElement).elements.namedItem(n) !==
          null,
        name,
      );
    expect(await page.inputValue('[data-class="tournament"] input[name="stale_tournament"]')).toBe(
      "30",
    );
    expect(await page.locator('[data-class="emergency"] input').count()).toBe(0);
    for (const n of ["min_on_air_seconds", "gap_seconds", "stale_tournament", "stale_ticker"])
      expect(await named(n), n).toBe(true);
    expect(await named("order")).toBe(false);
    // On a phone the field sits under the name, never over it.
    for (const c of ["announcement", "tournament"]) {
      const name = await page.locator(`[data-class="${c}"] .moments-order__name`).boundingBox();
      const field = await page.locator(`[data-class="${c}"] .moments-order__stale`).boundingBox();
      if (name === null || field === null) throw new Error(`no ${c} row drawn`);
      expect(field.y, c).toBeGreaterThanOrEqual(name.y + name.height - 1);
    }
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(wide).toBeLessThanOrEqual(390);
  });

  it("keeps each row's Drop after box clear of the dividers and the next box on a PC (#1705)", async () => {
    const page = await open(1280);
    const boxes = await page.$$eval(".moments-order__row", (rows) =>
      rows.flatMap((row) => {
        const box = row.querySelector(".moments-order__minutes");
        if (box === null) return [];
        const r = row.getBoundingClientRect();
        const b = box.getBoundingClientRect();
        return [{ top: b.top - r.top, bottom: r.bottom - b.bottom, at: b.top, end: b.bottom }];
      }),
    );
    expect(boxes.length).toBeGreaterThan(3);
    for (const [i, b] of boxes.entries()) {
      expect(b.top, `row ${String(i)}`).toBeGreaterThanOrEqual(4);
      expect(b.bottom, `row ${String(i)}`).toBeGreaterThanOrEqual(4);
      if (i > 0) expect(b.at - (boxes[i - 1]?.end ?? 0)).toBeGreaterThanOrEqual(8);
    }
  });

  it("names the built-in rules with a capital and the hero as the main spot (#1705)", async () => {
    const page = await open(1280);
    const rule = await page.locator(".moments-rule__name label").textContent();
    expect(rule?.trim()).toBe("Standings");
    const regions = await page.locator(".moments-rule__regions").textContent();
    expect(regions).toContain("Main spot");
    expect(regions).not.toContain("Hero");
    expect(await page.locator("#moments-airtime").textContent()).not.toMatch(/\bhero\b/);
  });

  it("says a rule's seconds in words as its slider moves, and fits a phone", async () => {
    const page = await open(390);
    await page.locator('input[name="ttl_seconds"]').fill("90");
    expect(await page.textContent("[data-seconds-out]")).toBe("1 min 30 s");
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(wide).toBeLessThanOrEqual(390);
  });
});
