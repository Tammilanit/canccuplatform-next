/// <reference lib="dom" />
/**
 * A milestone's full screen as frames r5-03 and r5-03b draw it, in Chromium, which runs the
 * screen's whole cascade.
 *
 * Its head (#1240): "Milestone" beside the "New record" chip on one row, and the date and the
 * clock top right, as the header it covers would draw them. Synthwave's number is its cyan (the
 * theme's accent) under a pink chip, as its frame; Daylight keeps its blue number and crimson
 * chip. The CI's own hand (milestone-full).
 *
 * Its sizes and glow (#1247): "hours played together" 96 px and the line under it 44 px at 1080p,
 * the number's glow the frame's two layers (70 px at 80 %, 18 px at 60 %) in the number's colour
 * on a dark theme, and Daylight's dark blue keeping its softer glow (r5-03b, 32 px at 70 %).
 * Measured in the region's unit, the frame's pixels over 10.8 (celebrate.css): this fixture's
 * full region is shorter than the stack's 1080 px. The glow stays at motion "none" and under
 * reduced motion, and the layout guard finds nothing cut at 720p and 4K. The CI's own hand
 * (`pvb-r5-03-milestone-full`, the frame's data).
 */
import { readFile } from "node:fs/promises";
import { layoutProblems, screenStill } from "@lanstage/ui/layout-guard.js";
import type { LayoutProblem } from "@lanstage/ui/layout-guard.js";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import {
  bundle,
  draw,
  launch,
  presetCss,
  screenPage,
  synthwaveCss,
  tick,
} from "./player-browser.js";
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
const FULL = ".lanstage-region--_full > .lanstage-widget--milestone";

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
      const { Screen } = w.lanstagePlayer as { Screen: new (host: unknown) => unknown };
      w.lanstageScreen = new Screen({ serverNow: () => w.lanstageNow as number, reducedMotion: () => true }); // prettier-ignore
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
    probe.style.cssText = "position:absolute;width:calc(100 * var(--lanstage-u))";
    box.append(probe);
    const u = probe.getBoundingClientRect().width / 100;
    probe.remove();
    const units = (px: number) => Math.round((px / u) * 10) / 10;
    // "oklch(0.72 0.25 341 / 0.8) 0px 0px 70px, …" (or rgba, color(srgb …)): each layer's alpha and blur.
    const layers = style(".lanstage-widget__big")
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
      label: units(parseFloat(style(".lanstage-widget__label").fontSize)),
      reached: units(parseFloat(style(".lanstage-widget__reached").fontSize)),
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
        const moving = await page.$eval(`${FULL} .lanstage-widget__big`, (el) =>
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

/** Each theme with the colours its frame gives the number and the chip. */
const COLOURS: [string, () => Promise<string>, { big: number[]; chip: number[] }][] = [
  ["default", () => presetCss("default"), { big: [61, 220, 255], chip: [185, 140, 255] }],
  ["synthwave", () => synthwaveCss(), { big: [34, 228, 255], chip: [255, 79, 216] }],
  ["daylight", () => presetCss("daylight"), { big: [11, 99, 206], chip: [180, 35, 90] }],
];

const rgb = (c: string): number[] => {
  const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(c);
  if (srgb !== null) return srgb.slice(1, 4).map((v) => Math.round(Number(v) * 255));
  return (c.match(/\d+/g) ?? []).slice(0, 3).map(Number);
};

describe.skipIf(browser === undefined)(
  "a milestone's full screen head",
  { timeout: 60_000 },
  () => {
    for (const [theme, css, colours] of COLOURS)
      it(`sets Milestone beside its chip, the clock top right and the frame's colours in ${theme}`, async () => {
        if (browser === undefined || code === undefined) throw new Error("no browser");
        const now = Date.now();
        const state = withPops("milestone-full")({ ...structuredClone(ZONES.landscape), time: new Date(now).toISOString() }); // prettier-ignore
        const page = await screenPage(browser, code, [1920, 1080], now, await css());
        try {
          await draw(page, state);
          const got = await page.$eval(
            ".lanstage-region--_full > .lanstage-widget--milestone",
            (box) => {
              const part = (s: string) => {
                const el = box.querySelector(s);
                if (el === null) throw new Error(`no ${s}`);
                return { el, r: el.getBoundingClientRect() };
              };
              const kicker = part(".lanstage-widget__kicker");
              const chip = part(".lanstage-widget__chip");
              const clock = part(".lanstage-widget__milestone-clock");
              const big = part(".lanstage-widget__big");
              return {
                kicker: {
                  shown: kicker.r.height > 0,
                  text: kicker.el.textContent,
                  bottom: kicker.r.bottom,
                },
                chip: { right: chip.r.right, mid: (chip.r.top + chip.r.bottom) / 2, bg: getComputedStyle(chip.el).backgroundColor }, // prettier-ignore
                word: (() => {
                  // The word itself: a range over the kicker's own text, after the chip.
                  const text = [...kicker.el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE);
                  if (text === undefined) return null;
                  const range = document.createRange();
                  range.selectNodeContents(text);
                  const r = range.getBoundingClientRect();
                  return { left: r.left, mid: (r.top + r.bottom) / 2 };
                })(),
                clock: { text: clock.el.textContent, right: clock.r.right, top: clock.r.top, height: clock.r.height }, // prettier-ignore
                big: { color: getComputedStyle(big.el).color, top: big.r.top },
              };
            },
          );
          const info = JSON.stringify(got);
          expect(got.kicker.shown, info).toBe(true);
          expect(got.word, info).not.toBeNull();
          // The word right of the chip, on the chip's row, and both above the number.
          expect(got.word?.left ?? 0, info).toBeGreaterThan(got.chip.right);
          expect(Math.abs((got.word?.mid ?? 0) - got.chip.mid), info).toBeLessThan(12);
          expect(got.kicker.bottom, info).toBeLessThan(got.big.top + 40);
          // The date and the clock at the top right corner, as r5-03 sets them.
          expect(got.clock.text, info).toMatch(/^\w{3} \d{1,2} \w{3}\d{2}:\d{2}$/);
          expect(got.clock.right, info).toBeGreaterThan(1920 * 0.9);
          expect(got.clock.top, info).toBeLessThan(1080 * 0.1);
          expect(got.clock.height, info).toBeGreaterThan(30);
          expect(rgb(got.big.color), info).toEqual(colours.big);
          expect(rgb(got.chip.bg), info).toEqual(colours.chip);
        } finally {
          await page.close();
        }
      });

    // The claim's view takes the device's clock (widget.ts, liveView), so it changes each minute:
    // a redraw must change only the clock's text, never draw the box anew, which would roll the
    // number in again and start the rings over mid-hold (the review of PR #1244).
    it("keeps its number and rings when the clock's minute turns", async () => {
      if (browser === undefined || code === undefined) throw new Error("no browser");
      const now = Math.floor(Date.now() / 60_000) * 60_000 + 50_000;
      const state = withPops("milestone-full")({ ...structuredClone(ZONES.landscape), time: new Date(now).toISOString() }); // prettier-ignore
      const page = await screenPage(browser, code, [1920, 1080], now, await presetCss("default"));
      const box = ".lanstage-region--_full > .lanstage-widget--milestone";
      try {
        await draw(page, state);
        // The nodes themselves, held on the page: a patch keeps a node but gives it the fresh attributes.
        const before = await page.$eval(box, (el) => {
          const w = window as unknown as Record<string, unknown>;
          w.testBig = el.querySelector(".lanstage-widget__big");
          w.testRings = el.querySelector(".lanstage-widget__rings");
          return el.querySelector(".lanstage-widget__milestone-clock")?.textContent;
        });
        await tick(page, 15_000);
        const after = await page.$eval(box, (el) => {
          const w = window as unknown as Record<string, unknown>;
          const big = el.querySelector(".lanstage-widget__big");
          return {
            clock: el.querySelector(".lanstage-widget__milestone-clock")?.textContent,
            big: big !== null && big === w.testBig,
            rings:
              el.querySelector(".lanstage-widget__rings") === w.testRings && w.testRings !== null,
          };
        });
        const info = JSON.stringify({ before, after });
        expect(after.clock, info).not.toBe(before);
        expect(after.big, info).toBe(true);
        expect(after.rings, info).toBe(true);
      } finally {
        await page.close();
      }
    });
  },
);
