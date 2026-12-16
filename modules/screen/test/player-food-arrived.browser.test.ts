/// <reference lib="dom" />
/**
 * The food box's quiet "arrived" card as frame r5-02 draws it (#1230), in Chromium, which runs the
 * screen's whole cascade: the warm frame, the order's other lines hidden (no pizzeria line under
 * the card), and its words set from the box's start edge, not centred. The CI's own hand
 * (food-arrived).
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, presetCss, screenPage, synthwaveCss } from "./player-browser.js";
import { withPops } from "./stack/handed-pops.mjs";

interface State {
  time: string;
  display: Record<string, unknown>;
  regions: { role?: string | null; claim: unknown; widgets: { widget: string; view?: unknown }[] }[]; // prettier-ignore
}
const ZONES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as { landscape: State };

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

describe.skipIf(browser === undefined)("the food box's arrived card", { timeout: 60_000 }, () => {
  const THEMES: [string, () => Promise<string>][] = [
    ["default", () => presetCss("default")],
    ["synthwave", () => synthwaveCss()],
    ["daylight", () => presetCss("daylight")],
  ];
  for (const [theme, css] of THEMES)
    it(`draws the warm frame, no other line and its words from the start edge in ${theme}`, async () => {
      if (browser === undefined || code === undefined) throw new Error("no browser");
      const now = Date.now();
      const state = withPops("food-arrived")({ ...structuredClone(ZONES.landscape), time: new Date(now).toISOString() }); // prettier-ignore
      const page = await screenPage(browser, code, [1920, 1080], now, await css());
      try {
        await draw(page, state);
        const got = await page.$eval(
          ".canccu-widget--food_status:has(> .canccu-widget__arrived)",
          (box) => {
            const style = getComputedStyle(box);
            const warm = getComputedStyle(box).getPropertyValue("--canccu-food-warm").trim();
            const probe = document.createElement("i");
            probe.style.color = warm;
            box.append(probe);
            const gold = getComputedStyle(probe).color;
            probe.remove();
            const shown = [...box.children].filter((c) => c.getClientRects().length > 0).map((c) => c.className); // prettier-ignore
            const title = box.querySelector(".canccu-widget__arrived-title");
            const head = box.querySelector(".canccu-widget__title");
            const left = (e: Element | null) => (e?.getBoundingClientRect().left ?? 0) - box.getBoundingClientRect().left; // prettier-ignore
            return { border: style.borderTopColor, gold, shown, titleLeft: left(title), headLeft: left(head), width: box.getBoundingClientRect().width }; // prettier-ignore
          },
        );
        // The warm colour, at the polish's 75 % (polish.css), whatever the theme's own edges.
        const rgb = (c: string): number[] => {
          const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(c);
          if (srgb !== null) return srgb.slice(1, 4).map((v) => Math.round(Number(v) * 255));
          return (c.match(/\d+/g) ?? []).slice(0, 3).map(Number);
        };
        expect(rgb(got.border), JSON.stringify(got)).toEqual([246, 196, 83]);
        expect(got.shown, JSON.stringify(got)).toEqual(["canccu-widget__title", "canccu-widget__arrived"]); // prettier-ignore
        // "Food" and "Pizza is here" start at the box's padding, as the frame sets them.
        expect(got.headLeft, JSON.stringify(got)).toBeLessThan(0.1 * got.width);
        expect(got.titleLeft, JSON.stringify(got)).toBeLessThan(0.1 * got.width);
      } finally {
        await page.close();
      }
    });
});
