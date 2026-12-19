/// <reference lib="dom" />
/**
 * The count over a cover-less game's generated art (game-art.ts) keeps 3:1 (#1088, the review's
 * non-blocking finding on Daylight). The art is a night sky, dark in every theme: in a light theme
 * the dark count stood over it under the veil's thin end. readability.mjs judges CSS layers, not
 * images, so this reads the pixels under the count, its own text hidden.
 */
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { inBox, poolEntry, start, stop } from "./box-fill-kit.js";
import { presetCss, synthwaveCss } from "./player-browser.js";

const browser = await start();
afterAll(stop);

/** A WCAG 2.2 relative luminance of 8-bit sRGB. */
const lum = (r: number, g: number, b: number): number => {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
};
const ratio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

const COUNT = ".lanstage-widget--now_playing .lanstage-widget__row:has(> .lanstage-widget__cover) > .lanstage-widget__meta"; // prettier-ignore

/** Each shown count's text and the worst 5 % of the ground under it, as contrast ratios. */
async function counts(page: Page): Promise<{ text: string; worst: number }[]> {
  const metas = await page.$$(COUNT);
  const out: { text: string; worst: number }[] = [];
  for (const meta of metas) {
    if ((await meta.boundingBox()) === null) continue;
    const { text, colour } = await meta.evaluate((m) => {
      const c = getComputedStyle(m).color;
      m.style.setProperty("color", "transparent", "important");
      m.style.setProperty("text-shadow", "none", "important");
      return { text: m.textContent.trim(), colour: c };
    });
    const png = (await meta.screenshot()).toString("base64");
    const pixels = await page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (ctx === null) throw new Error("no canvas");
      ctx.drawImage(img, 0, 0);
      return [...ctx.getImageData(0, 0, img.width, img.height).data];
    }, png);
    const [r = 0, g = 0, b = 0] = colour.match(/[\d.]+/g)?.map(Number) ?? [];
    const fg = lum(r, g, b);
    const ratios: number[] = [];
    for (let i = 0; i < pixels.length; i += 4)
      ratios.push(ratio(fg, lum(pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0)));
    ratios.sort((x, y) => x - y);
    out.push({ text, worst: ratios[Math.floor(ratios.length * 0.05)] ?? 0 });
  }
  return out;
}

const THEMES: [string, () => Promise<string>][] = [
  ["daylight", () => presetCss("daylight")],
  ["default", () => presetCss("default")],
  ["synthwave", () => synthwaveCss()],
];

describe.skipIf(browser === undefined)("the count over a game's generated art", () => {
  it.each(THEMES)("%s: every count keeps 3:1 over its art", async (_theme, css) => {
    const seen = await inBox("Pulse hero", { entry: poolEntry("now_playing", 5) }, counts, await css()); // prettier-ignore
    expect(seen.length, "banners with generated art").toBeGreaterThan(0);
    for (const c of seen) expect(c.worst, `the count "${c.text}"`).toBeGreaterThanOrEqual(3);
  });
});
