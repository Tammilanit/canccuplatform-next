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
import { layoutProblems, screenStill } from "@canccu/ui/layout-guard.js";
import type { LayoutProblem } from "@canccu/ui/layout-guard.js";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, presetCss, screenPage, synthwaveCss } from "./player-browser.js";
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
const BOX = ".canccu-region--rail > .canccu-widget--milestone";

const rgb = (c: string): number[] => {
  const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(c);
  if (srgb !== null) return srgb.slice(1, 4).map((v) => Math.round(Number(v) * 255));
  return (c.match(/\d+/g) ?? []).slice(0, 3).map(Number);
};

/** The Pulse with the milestone in its rail box at 1920 × 1080, `value_text` as given. */
async function open(css: () => Promise<string>, value = "1,000"): Promise<[Page, string]> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const now = Date.now();
  const state = withPops("milestone-party")<State>({ ...structuredClone(ZONES.landscape), time: new Date(now).toISOString() }); // prettier-ignore
  const rail = state.regions.find((r) => r.role === "rail");
  const box = rail?.widgets.find((w) => w.widget === "milestone");
  if (rail === undefined || box?.view === undefined) throw new Error("no milestone box");
  box.view = { ...box.view, value_text: value };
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
        const u = parseFloat(getComputedStyle(box).getPropertyValue("--canccu-u"));
        const style = (part: string) => {
          const el = box.querySelector(`.canccu-widget__${part}`);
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
        const u = parseFloat(getComputedStyle(box).getPropertyValue("--canccu-u"));
        const big = box.querySelector(".canccu-widget__big");
        return big === null ? 0 : parseFloat(getComputedStyle(big).fontSize) / u;
      });
      expect(Math.round(got * 100) / 100).toBe(8);
      expect((await page.evaluate(inPage)).filter((p) => p.box === rail)).toEqual([]);
    } finally {
      await page.close();
    }
  });
});
