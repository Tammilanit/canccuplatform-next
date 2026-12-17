/// <reference lib="dom" />
/**
 * The milestone's full screen at frame r5-03's sizes and glow (#1247), in Chromium, which runs the
 * screen's whole cascade: "hours played together" 96 px and the line under it 44 px at 1080p, the
 * number's glow the frame's two layers (70 px at 80 %, 18 px at 60 %) in the number's colour on a
 * dark theme, and Daylight's dark blue keeping its softer glow (r5-03b, 32 px at 70 %). Measured in
 * the region's unit, the frame's pixels over 10.8 (celebrate.css): this fixture's full region is
 * shorter than the stack's 1080 px. The glow stays at motion
 * "none" and under reduced motion, and the layout guard finds nothing cut at 720p and 4K. The CI's
 * own hand (`pvb-r5-03-milestone-full`, the frame's data).
 */
import { readFile } from "node:fs/promises";
import { layoutProblems, screenStill } from "@canccu/ui/layout-guard.js";
import type { LayoutProblem } from "@canccu/ui/layout-guard.js";
import type { Page } from "playwright-core";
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

const inPage: () => LayoutProblem[] = layoutProblems;
const still: () => boolean = screenStill;
const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const SYNTHWAVE = () => synthwaveCss();
const DAYLIGHT = () => presetCss("daylight");
const THEMES: [string, () => Promise<string>][] = [
  ["synthwave", SYNTHWAVE],
  ["daylight", DAYLIGHT],
];
const FULL = ".canccu-region--_full > .canccu-widget--milestone";

/** The frame's milestone full screen at `size`, at the motion level `motion`. */
async function open(
  theme: () => Promise<string>,
  size: [number, number],
  motion = "lively",
  reduce = false,
): Promise<Page> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const now = Date.now();
  const state = withPops("pvb-r5-03-milestone-full")<State>({ ...structuredClone(ZONES.landscape), time: new Date(now).toISOString() }); // prettier-ignore
  state.display = { ...state.display, motion_level: motion };
  const page = await screenPage(browser, code, size, now, await theme());
  if (reduce) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    // The device's reduced motion, as main.ts hands it to the screen.
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      const { Screen } = w.canccuPlayer as { Screen: new (host: unknown) => unknown };
      w.canccuScreen = new Screen({ serverNow: () => w.canccuNow as number, reducedMotion: () => true }); // prettier-ignore
    });
  }
  await draw(page, state);
  return page;
}

/** The number's glow layers, each [blur, alpha], and the label's and the line's sizes, in units. */
const measure = (page: Page) =>
  page.$eval(FULL, (box) => {
    const style = (s: string) => {
      const el = box.querySelector(s);
      if (el === null) throw new Error(`no ${s}`);
      return getComputedStyle(el);
    };
    const probe = document.createElement("i");
    probe.style.cssText = "position:absolute;width:calc(100 * var(--canccu-u))";
    box.append(probe);
    const u = probe.getBoundingClientRect().width / 100;
    probe.remove();
    const units = (px: number) => Math.round((px / u) * 10) / 10;
    // "oklch(0.72 0.25 341 / 0.8) 0px 0px 70px, …" (or rgba, color(srgb …)): each layer's alpha and blur.
    const layers = style(".canccu-widget__big")
      .textShadow.split(/,(?![^(]*\))/)
      .map((l) => {
        const [, fn = "", colour = ""] = /([a-z]+)\(([^)]*)\)/.exec(l) ?? [];
        const alpha = colour.includes("/")
          ? Number(colour.split("/")[1])
          : fn === "rgba" ? Number(colour.split(",").at(-1)) : 1; // prettier-ignore
        const px = [...l.replace(/\([^)]*\)/, "").matchAll(/(-?[\d.]+)px/g)].map((m) =>
          Number(m[1]),
        );
        return [units(px[2] ?? 0), Math.round(alpha * 100) / 100] as [number, number];
      })
      .filter(([, alpha]) => alpha > 0.01);
    return {
      layers,
      label: units(parseFloat(style(".canccu-widget__label").fontSize)),
      reached: units(parseFloat(style(".canccu-widget__reached").fontSize)),
    };
  });

describe.skipIf(browser === undefined)("the milestone's full screen", { timeout: 120_000 }, () => {
  it("sets the label at 96 px, its line at 44 px and the frame's two glows in Synthwave", async () => {
    const page = await open(SYNTHWAVE, [1920, 1080]);
    try {
      const got = await measure(page);
      expect(got.label, JSON.stringify(got)).toBe(8.9);
      expect(got.reached, JSON.stringify(got)).toBe(4.1);
      // 70 px and 18 px at 1080p.
      expect(got.layers, JSON.stringify(got)).toEqual([
        [6.5, 0.8],
        [1.7, 0.6],
      ]);
    } finally {
      await page.close();
    }
  });

  it("keeps Daylight's dark blue number in its softer glow (r5-03b)", async () => {
    const page = await open(DAYLIGHT, [1920, 1080]);
    try {
      const got = await measure(page);
      expect(got.label, JSON.stringify(got)).toBe(8.9);
      expect(got.reached, JSON.stringify(got)).toBe(4.1);
      expect(got.layers, JSON.stringify(got)).toEqual([[3, 0.7]]);
    } finally {
      await page.close();
    }
  });

  it("keeps the glow, still, at motion none and under reduced motion", async () => {
    const lively = await open(SYNTHWAVE, [1920, 1080]);
    const none = await open(SYNTHWAVE, [1920, 1080], "none");
    const reduced = await open(SYNTHWAVE, [1920, 1080], "lively", true);
    try {
      const want = (await measure(lively)).layers;
      for (const page of [none, reduced]) {
        expect((await measure(page)).layers).toEqual(want);
        const moving = await page.$eval(`${FULL} .canccu-widget__big`, (el) =>
          el.getAnimations().map((a) => (a as CSSAnimation).animationName),
        );
        expect(moving).toEqual([]);
      }
    } finally {
      await Promise.all([lively, none, reduced].map((p) => p.close()));
    }
  });

  for (const size of [
    [1280, 720],
    [3840, 2160],
  ] as [number, number][])
    for (const [theme, css] of THEMES)
      it(`cuts nothing at ${size.join(" × ")} in ${theme}`, async () => {
        const page = await open(css, size);
        try {
          await page.waitForFunction(still, undefined, { timeout: 20_000, polling: 250 });
          const problems = (await page.evaluate(inPage)).filter((p) => p.box === "_full");
          expect(problems).toEqual([]);
        } finally {
          await page.close();
        }
      });
});
