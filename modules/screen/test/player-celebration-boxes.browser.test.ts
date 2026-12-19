/// <reference lib="dom" />
/**
 * The celebrations' boxes (#1230), in Chromium, which runs the screen's whole cascade. The food
 * box's quiet "arrived" card as frame r5-02 draws it: the warm frame, the order's other lines
 * hidden (no pizzeria line under the card), and its words set from the box's start edge, not
 * centred. A milestone's box as r5-04: "Milestone" and "New record" at the box's two edges, the
 * number just under them, its lines under it and the bar at the box's foot. The CI's own hands
 * (food-arrived, milestone-party).
 */
import { readFile } from "node:fs/promises";
import { screenStill } from "@lanstage/ui/layout-guard.js";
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

const still: () => boolean = screenStill;
const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const THEMES: [string, () => Promise<string>][] = [
  ["default", () => presetCss("default")],
  ["synthwave", () => synthwaveCss()],
  ["daylight", () => presetCss("daylight")],
];

describe.skipIf(browser === undefined)("the food box's arrived card", { timeout: 60_000 }, () => {
  for (const [theme, css] of THEMES)
    it(`draws the warm frame, no other line and its words from the start edge in ${theme}`, async () => {
      if (browser === undefined || code === undefined) throw new Error("no browser");
      const now = Date.now();
      const state = withPops("food-arrived")({ ...structuredClone(ZONES.landscape), time: new Date(now).toISOString() }); // prettier-ignore
      const page = await screenPage(browser, code, [1920, 1080], now, await css());
      try {
        await draw(page, state);
        const got = await page.$eval(
          ".lanstage-widget--food_status:has(> .lanstage-widget__arrived)",
          (box) => {
            const style = getComputedStyle(box);
            const warm = getComputedStyle(box).getPropertyValue("--lanstage-food-warm").trim();
            const probe = document.createElement("i");
            probe.style.color = warm;
            box.append(probe);
            const gold = getComputedStyle(probe).color;
            probe.remove();
            const shown = [...box.children].filter((c) => c.getClientRects().length > 0).map((c) => c.className); // prettier-ignore
            const title = box.querySelector(".lanstage-widget__arrived-title");
            const head = box.querySelector(".lanstage-widget__title");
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
        expect(got.shown, JSON.stringify(got)).toEqual(["lanstage-widget__title", "lanstage-widget__arrived"]); // prettier-ignore
        // "Food" and "Pizza is here" start at the box's padding, as the frame sets them.
        expect(got.headLeft, JSON.stringify(got)).toBeLessThan(0.1 * got.width);
        expect(got.titleLeft, JSON.stringify(got)).toBeLessThan(0.1 * got.width);
      } finally {
        await page.close();
      }
    });
});

describe.skipIf(browser === undefined)("a milestone's box", { timeout: 60_000 }, () => {
  for (const [theme, css] of THEMES)
    it(`splits its head across the box, sets the number under it and its lines above the bar as r5-04 in ${theme}`, async () => {
      if (browser === undefined || code === undefined) throw new Error("no browser");
      const now = Date.now();
      const state = withPops("milestone-party")({ ...structuredClone(ZONES.landscape), time: new Date(now).toISOString() }); // prettier-ignore
      const page = await screenPage(browser, code, [1920, 1080], now, await css());
      try {
        await draw(page, state);
        // The number rises to its place as the card arrives (pops.css): measure where it settles.
        await page.waitForFunction(still, undefined, { timeout: 20_000, polling: 250 });
        const got = await page.$eval(
          ".lanstage-region--rail > .lanstage-widget--milestone",
          (box) => {
            const rect = (s: string) => {
              const el = box.querySelector(s);
              if (el === null) throw new Error(`no ${s}`);
              return el.getBoundingClientRect();
            };
            const b = box.getBoundingClientRect();
            const head = rect(".lanstage-widget__kicker");
            const big = rect(".lanstage-widget__big");
            const reached = rect(".lanstage-widget__reached");
            const bar = rect(".lanstage-widget__drain");
            const note = box.querySelector(".lanstage-widget__kicker-note");
            const noteFont = note === null ? 0 : parseFloat(getComputedStyle(note).fontSize);
            return { left: b.left, right: b.right, height: b.height, head: head.right - head.left, note: rect(".lanstage-widget__kicker-note").right, noteHeight: rect(".lanstage-widget__kicker-note").height, noteFont, above: big.top - head.bottom, below: bar.top - reached.bottom }; // prettier-ignore
          },
        );
        const width = got.right - got.left;
        expect(got.head, JSON.stringify(got)).toBeGreaterThan(0.8 * width);
        expect(got.right - got.note, JSON.stringify(got)).toBeLessThan(0.1 * width);
        // "New record" on one line (#1240, r5-04): two lines would stand two font sizes tall.
        expect(got.noteHeight, JSON.stringify(got)).toBeLessThan(1.6 * got.noteFont);
        expect(got.note, JSON.stringify(got)).toBeLessThanOrEqual(got.right);
        // r5-04's rhythm, as shares of the box's height (the frame's box is 601 × 481): the
        // number 10 px under the head (2 %), and 81 px (17 %) from the reached line to the bar.
        // Each within a twentieth of the box, so a number centred between head and bar fails.
        expect(Math.abs(got.above / got.height - 0.02), JSON.stringify(got)).toBeLessThan(0.05);
        expect(Math.abs(got.below / got.height - 0.17), JSON.stringify(got)).toBeLessThan(0.05);
      } finally {
        await page.close();
      }
    });
});
