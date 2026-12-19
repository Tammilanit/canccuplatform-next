/// <reference lib="dom" />
/**
 * The milestone in its box as frame r5-04 (#1248), in Chromium: a celebration box, not a stat box.
 * Its number at the display step (the type scale's named exception, type-scale.css) with the
 * frame's glow, "hours played" at title and bold, the reached line at meta, "New record" muted
 * and still, and the bar a thin line. In a box too small for the display step the number steps
 * down before anything is cut, and the box fits in every theme (the layout guard, packages/ui).
 * The CI's own hand (handed-pops.mjs, milestone-party).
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
  regions: { id: string; role?: string | null; claim: unknown; widgets: { widget: string; view?: Record<string, unknown> }[] }[]; // prettier-ignore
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

const THEMES: [string, () => Promise<string>][] = [
  ["synthwave", () => synthwaveCss()],
  ["default", () => presetCss("default")],
  ["daylight", () => presetCss("daylight")],
];
const BOX = ".lanstage-region--rail > .lanstage-widget--milestone";

/** The box's number in `u`. */
const bigU = (page: Page) =>
  page.$eval(BOX, (box) => {
    const u = parseFloat(getComputedStyle(box).getPropertyValue("--lanstage-u"));
    const big = box.querySelector(".lanstage-widget__big");
    return big === null
      ? 0
      : Math.round((parseFloat(getComputedStyle(big).fontSize) / u) * 100) / 100;
  });

/** Measures every fit again, as a font that loads does (fit.ts, measureEpoch), and ticks. */
async function refit(page: Page): Promise<void> {
  const before = await page.$eval(BOX, (box) => (box as HTMLElement).dataset.fit);
  await page.evaluate(() => document.fonts.dispatchEvent(new Event("loadingdone")));
  await tick(page, 0);
  expect(await page.$eval(BOX, (box) => (box as HTMLElement).dataset.fit)).not.toBe(before);
}

const rgb = (c: string): number[] => {
  const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(c);
  if (srgb !== null) return srgb.slice(1, 4).map((v) => Math.round(Number(v) * 255));
  return (c.match(/\d+/g) ?? []).slice(0, 3).map(Number);
};

/**
 * The Pulse with the milestone in its rail box at 1920 × 1080, `value_text` as given; `bar: false`
 * as milestoneBox sends it before the box's hold starts (`drain: null`).
 */
async function open(
  css: () => Promise<string>,
  value = "1,000",
  bar = true,
): Promise<[Page, string]> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const now = Date.now();
  const state = withPops("milestone-party")<State>({ ...structuredClone(ZONES.landscape), time: new Date(now).toISOString() }); // prettier-ignore
  const rail = state.regions.find((r) => r.role === "rail");
  const box = rail?.widgets.find((w) => w.widget === "milestone");
  if (rail === undefined || box?.view === undefined) throw new Error("no milestone box");
  box.view = { ...box.view, value_text: value, ...(bar ? {} : { drain: null }) };
  const page = await screenPage(browser, code, [1920, 1080], now, await css());
  await draw(page, state);
  await page.waitForFunction(still, undefined, { timeout: 20_000, polling: 250 });
  return [page, rail.id];
}

describe.skipIf(browser === undefined)("a milestone's box as r5-04", { timeout: 60_000 }, () => {
  it("draws the number at the display step with the frame's glow, and the frame's lines and bar in Synthwave", async () => {
    const [page] = await open(() => synthwaveCss());
    try {
      const got = await page.$eval(BOX, (box) => {
        const u = parseFloat(getComputedStyle(box).getPropertyValue("--lanstage-u"));
        const style = (part: string) => {
          const el = box.querySelector(`.lanstage-widget__${part}`);
          if (el === null) throw new Error(`no ${part}`);
          return getComputedStyle(el);
        };
        const big = style("big");
        const note = style("kicker-note");
        const glow = /\/ ([\d.]+)\) 0px 0px ([\d.]+)px$/.exec(big.textShadow);
        return {
          big: parseFloat(big.fontSize) / u,
          glow: glow === null ? null : [Number(glow[2]) / u, Number(glow[1])],
          glowColour: big.textShadow.split(" / ")[0] ?? "",
          colour: big.color,
          label: [parseFloat(style("label").fontSize) / u, style("label").fontWeight],
          reached: parseFloat(style("reached").fontSize) / u,
          note: [note.color, note.textShadow],
          bar: parseFloat(style("bar").height) / u,
        };
      });
      const r = (n: number) => Math.round(n * 100) / 100;
      expect(r(got.big), JSON.stringify(got)).toBe(16);
      expect(got.glow?.map(r), JSON.stringify(got)).toEqual([3.7, 0.7]);
      // In the number's own colour: the theme's cyan here.
      expect(rgb(got.glowColour), JSON.stringify(got)).toEqual(rgb(got.colour));
      expect(r(got.label[0] as number), JSON.stringify(got)).toBe(5.5);
      expect(got.label[1], JSON.stringify(got)).toBe("700");
      expect(r(got.reached), JSON.stringify(got)).toBe(3.4);
      // Synthwave's muted lilac (#c9b3e6), no glow.
      expect(got.note, JSON.stringify(got)).toEqual(["rgb(201, 179, 230)", "none"]);
      expect(r(got.bar), JSON.stringify(got)).toBe(0.6);
    } finally {
      await page.close();
    }
  });

  for (const [theme, css] of THEMES)
    it(`fits its box at 1920 × 1080 in ${theme}`, async () => {
      const [page, rail] = await open(css);
      try {
        expect((await page.evaluate(inPage)).filter((p) => p.box === rail)).toEqual([]);
      } finally {
        await page.close();
      }
    });

  it("steps a number too wide for the display step down to the number step, cutting nothing", async () => {
    const [page, rail] = await open(() => synthwaveCss(), "1,000,000");
    try {
      const got = await page.$eval(BOX, (box) => {
        const u = parseFloat(getComputedStyle(box).getPropertyValue("--lanstage-u"));
        const big = box.querySelector(".lanstage-widget__big");
        return big === null ? 0 : parseFloat(getComputedStyle(big).fontSize) / u;
      });
      expect(Math.round(got * 100) / 100).toBe(8);
      expect((await page.evaluate(inPage)).filter((p) => p.box === rail)).toEqual([]);
    } finally {
      await page.close();
    }
  });

  // The party's sweep and ring burst end where they keep their last frame (pops.css, `both`): far
  // past the box, which a box's scroll size counts. A refit then (a font, a theme, the heads' step)
  // must not take them for the number's overflow (#1248).
  it("keeps the number at the display step when it fits again after the party's sweep and burst", async () => {
    const [page] = await open(() => synthwaveCss());
    try {
      await page.waitForFunction(
        (sel) => {
          const fx = (document.querySelector(sel)?.getAnimations({ subtree: true }) ?? []).filter(
            (a) => a instanceof CSSAnimation && /sweep|burst/.test(a.animationName),
          );
          return fx.length === 2 && fx.every((a) => a.playState === "finished");
        },
        BOX,
        { timeout: 10_000, polling: 100 },
      );
      await refit(page);
      expect(await bigU(page)).toBe(16);
    } finally {
      await page.close();
    }
  });

  it("does not step the number down for a head that runs past the box's width", async () => {
    const [page] = await open(() => synthwaveCss());
    try {
      await page.$eval(BOX, (box) => {
        (box.querySelector(".lanstage-widget__kicker") as HTMLElement).style.letterSpacing = "4em";
      });
      await refit(page);
      expect(await bigU(page)).toBe(16);
    } finally {
      await page.close();
    }
  });

  // Before its hold starts the box has no bar (milestoneBox: `drain: null`); its head stays at the
  // top and the number straight under it, as with the bar, not the group in the box's middle.
  it("keeps the head at the top and the number under it in a box without a bar", async () => {
    const [page, rail] = await open(() => synthwaveCss(), "1,000", false);
    try {
      const got = await page.$eval(BOX, (box) => {
        const s = getComputedStyle(box);
        const u = parseFloat(s.getPropertyValue("--lanstage-u"));
        const top = box.getBoundingClientRect().top + parseFloat(s.borderTopWidth) + parseFloat(s.paddingTop); // prettier-ignore
        const rect = (part: string) => box.querySelector(`.lanstage-widget__${part}`)?.getBoundingClientRect(); // prettier-ignore
        return {
          bar: rect("drain")?.height ?? 0,
          head: ((rect("kicker")?.top ?? NaN) - top) / u,
          gap: ((rect("big")?.top ?? NaN) - (rect("kicker")?.bottom ?? NaN)) / u,
        };
      });
      expect(got.bar, JSON.stringify(got)).toBe(0);
      expect(Math.abs(got.head), JSON.stringify(got)).toBeLessThan(0.1);
      expect(got.gap, JSON.stringify(got)).toBeLessThan(1.5);
      expect(await bigU(page)).toBe(16);
      expect((await page.evaluate(inPage)).filter((p) => p.box === rail)).toEqual([]);
    } finally {
      await page.close();
    }
  });
});
