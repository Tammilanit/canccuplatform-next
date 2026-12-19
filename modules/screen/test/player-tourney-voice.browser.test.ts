/// <reference lib="dom" />
/**
 * "Not in voice" reads across the hall (#1109), in Chromium: wherever the tournament window marks
 * a person not in voice (the teams' cards, the called matches' people, the legend), the disc is a
 * solid red one with a slashed headset, not "in"'s ring with a whole one, so colour is not the only
 * cue; the person's row is tinted red, and the nick stays readable on that tint. The phases are
 * the stack's own (Pike and Juno are not in voice), on the Pulse, in every demo theme with CSS of
 * its own and none, at 1080p and 2K.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { bundle, draw, launch, plainCss, screenPage, synthwaveCss, themeCss, tick } from "./player-browser.js"; // prettier-ignore
import { withTourney } from "./stack/handed-tourney.mjs";

interface State {
  time: string;
  regions: { area: { column: number; row: number; columns: number; rows: number }; claim: unknown; widgets: { widget: string }[] }[]; // prettier-ignore
}
const PULSE = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    landscape: State;
  }
).landscape;

const THEMES: [string, () => Promise<string>][] = [
  ["plain", () => plainCss()],
  ["synthwave", () => synthwaveCss()],
  ["arcade", async () => (await plainCss()) + (await themeCss("arcade", ["arcade.css"]))],
  ["esports", async () => (await plainCss()) + (await themeCss("esports", ["esports.css"]))],
  ["terminal", async () => (await plainCss()) + (await themeCss("terminal", ["theme.css"]))],
  ["level-up", async () => (await plainCss()) + (await themeCss("level-up", ["base.css", "cards.css", "widgets.css"]))],
]; // prettier-ignore
const SIZES: [number, number][] = [
  [1920, 1080],
  [2560, 1440],
];
const PHASES = ["tourney-teams", "tourney-called"];

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

async function open(size: [number, number], css: string, view: string): Promise<Page> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  // The stack's hands date the phase from now: the page's clock is now too.
  const time = new Date().toISOString();
  const state = withTourney(view)({ ...structuredClone(PULSE), time });
  const page = await screenPage(browser, code, size, Date.parse(time), css);
  await draw(page, state);
  await page.waitForTimeout(800);
  await tick(page, 0);
  return page;
}

interface Mark {
  where: string;
  disc: [number, number, number, number];
  icon: string;
  inIcon: string;
  row: [number, number, number, number] | null;
  contrast: number | null;
}

/** Every out disc on the stage, with what draws it and, for a person's, their row. */
const marks = (page: Page): Promise<Mark[]> =>
  page.evaluate(() => {
    // Chromium writes a mixed colour as color(srgb …) in 0–1, a plain one as rgb() in 0–255.
    const rgba = (c: string): [number, number, number, number] => {
      const n = (c.match(/[\d.]+/g) ?? []).map(Number);
      const [r = 0, g = 0, b = 0] = n;
      const a = c.includes("/") || c.startsWith("rgba") ? (n[3] ?? 1) : 1;
      return c.startsWith("color(") ? [r * 255, g * 255, b * 255, a] : [r, g, b, a];
    };
    const over = (top: number[], under: number[]) =>
      [0, 1, 2].map((i) => (top[i] ?? 0) * (top[3] ?? 1) + (under[i] ?? 0) * (1 - (top[3] ?? 1)));
    const lum = (c: number[]) => {
      const [r = 0, g = 0, b = 0] = c.map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const inDisc = document.querySelector(".lanstage-widget__tw-voice--in");
    const inIcon = inDisc === null ? "" : getComputedStyle(inDisc, "::before").maskImage;
    // The stage's own dark ground under the cards (tourney-window.css), where a theme lets it show.
    const stage = [10, 6, 24, 1];
    return [...document.querySelectorAll(".lanstage-widget__tw-voice--out")].map((d) => {
      const s = getComputedStyle(d);
      const row = d.closest(".lanstage-widget__tw-member");
      let contrast: number | null = null;
      let tint: [number, number, number, number] | null = null;
      if (row !== null) {
        tint = rgba(getComputedStyle(row).backgroundColor);
        const card = row.closest(".lanstage-widget__tw-team, .lanstage-widget__tw-match");
        const ground = over(rgba(card === null ? "rgb(0 0 0 / 0)" : getComputedStyle(card).backgroundColor), stage); // prettier-ignore
        const back = over(tint, [...ground, 1]);
        const text = row.querySelector(".lanstage-widget__tw-nick") ?? row;
        const ink = over(rgba(getComputedStyle(text).color), [...back, 1]);
        const [hi, lo] = [lum(ink), lum(back)].sort((a, b) => b - a);
        contrast = ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
      }
      const where = d.closest(".lanstage-widget__tw-legend") ? "legend" : d.closest(".lanstage-widget__tw-people") ? "called" : "card"; // prettier-ignore
      return { where, disc: rgba(s.backgroundColor), icon: getComputedStyle(d, "::before").maskImage, inIcon, row: tint, contrast }; // prettier-ignore
    });
  });

describe.skipIf(browser === undefined)("not in voice from across the hall", () => {
  for (const [theme, css] of THEMES)
    for (const size of SIZES)
      for (const view of PHASES)
        it(`${view} in ${theme} at ${size.join("×")}`, async () => {
          const page = await open(size, await css(), view);
          try {
            const found = await marks(page);
            const wanted = view === "tourney-teams" ? ["card", "legend"] : ["called"];
            expect([...new Set(found.map((m) => m.where))].sort()).toEqual(wanted.sort());
            for (const m of found) {
              const [r, g, b, a] = m.disc;
              // A solid red disc, not a pale ring.
              expect(a, m.where).toBe(1);
              expect(r - Math.max(g, b), m.where).toBeGreaterThan(120);
              // Its own icon: the headset slashed.
              expect(m.icon, m.where).not.toBe(m.inIcon);
              expect(m.icon, m.where).not.toBe("none");
              if (m.where === "legend") continue;
              // The person's row tinted red, the nick readable on it.
              expect(m.row?.[3] ?? 0, m.where).toBeGreaterThan(0.15);
              expect(m.contrast ?? 0, m.where).toBeGreaterThanOrEqual(4.5);
            }
          } finally {
            await page.close();
          }
        });
});
