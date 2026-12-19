/// <reference lib="dom" />
/**
 * The tournament's phase sits in the header's and the ticker's side gutter (#1069), in Chromium,
 * where the boxes have real sizes: the full-screen claim ran from the screen's left edge to its
 * right one, past the gutter both bands keep. The phases are the stack's own (handed-tourney.mjs,
 * the same hands the CI shots take) on the Pulse, between the header and the ticker as compose
 * keeps both; every demo theme with CSS of its own, and none, at 1080p and 2K.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import {
  bundle,
  draw,
  launch,
  plainCss,
  screenPage,
  synthwaveCss,
  themeCss,
  tick,
} from "./player-browser.js";
import { noCutText, withTourney } from "./stack/handed-tourney.mjs";

interface Region {
  id: string;
  role: string | null;
  area: { column: number; row: number; columns: number; rows: number };
  claim: unknown;
  widgets: { widget: string; view?: unknown }[];
}
interface State {
  time: string;
  regions: Region[];
}

const PULSE = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    landscape: State;
  }
).landscape;

/** A theme's lengths as theming serves them (level-up's theme.yaml): the gutters are these. */
const GEOMETRY =
  ":root{--lanstage-radius:14px;--lanstage-border-width:2px;--lanstage-gap:1rem;--lanstage-safe-inset:48px}";

/**
 * Each demo theme with CSS of its own, and the plain look of the presets without, and whether the
 * phase keeps its own ground there: esports, terminal and level-up draw every box's ground with the
 * `background` shorthand, the phase's too (their layer wins), clip and all.
 */
const THEMES: [string, () => Promise<string>, boolean][] = [
  ["plain", () => plainCss(GEOMETRY), true],
  ["synthwave", async () => GEOMETRY + (await synthwaveCss()), true],
  ["arcade", async () => (await plainCss(GEOMETRY)) + (await themeCss("arcade", ["arcade.css"])), true],
  ["esports", async () => (await plainCss(GEOMETRY)) + (await themeCss("esports", ["esports.css"])), false],
  ["terminal", async () => (await plainCss(GEOMETRY)) + (await themeCss("terminal", ["theme.css"])), false],
  ["level-up", async () => (await plainCss(GEOMETRY)) + (await themeCss("level-up", ["base.css", "cards.css", "widgets.css"])), false],
]; // prettier-ignore
const SIZES: [number, number][] = [
  [1920, 1080],
  [2560, 1440],
];
// The teams' and the called matches' cards too: four teams of five fit their cards (#1098).
const PHASES = ["tourney-lobby", "tourney-live", "tourney-teams", "tourney-called"];

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** The Pulse with the phase on the whole stage, between the header and the ticker. */
function phase(view: string): State {
  // The stack's hands date the phase from now: the page's clock is now too.
  return withTourney(view)({ ...structuredClone(PULSE), time: new Date().toISOString() });
}

async function open(size: [number, number], css: string, state: State): Promise<Page> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const page = await screenPage(browser, code, size, Date.parse(state.time), css);
  await draw(page, state);
  // The slots' fade (600 ms), then the fits a tick makes.
  await page.waitForTimeout(800);
  await tick(page, 0);
  return page;
}

const CLAIM = ".lanstage-region--_full > .lanstage-widget--tournament.lanstage-is-claim";
const HEADER = ".lanstage-region--header > .lanstage-widget";
const HEADER_END = ".lanstage-region--header-2 > .lanstage-widget";
const TICKER = ".lanstage-region--ticker > .lanstage-widget";
/** A plain box of the layout (the logo's has no frame of its own), hidden under the phase. */
const BOX = ".lanstage-region--hero > .lanstage-widget";

const edges = (page: Page, selector: string) =>
  page.$eval(selector, (e) => {
    const r = e.getBoundingClientRect();
    return { left: r.left, right: r.right };
  });

/** What the frame of a box is drawn with. */
const frame = (page: Page, selector: string) =>
  page.$eval(selector, (e) => {
    const s = getComputedStyle(e);
    return {
      border: `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`,
      radius: s.borderTopLeftRadius,
      shadow: s.boxShadow,
    };
  });

describe.skipIf(browser === undefined)("the tournament's phase in the bands' gutter", () => {
  for (const [theme, css, ownGround] of THEMES)
    for (const size of SIZES)
      for (const view of PHASES)
        it(`${view} in ${theme} at ${size.join("×")}`, async () => {
          const page = await open(size, await css(), phase(view));
          try {
            await page.waitForSelector(`${CLAIM} .lanstage-widget__${view.replace("-", "--")}`);
            const claim = await edges(page, CLAIM);
            const start = await edges(page, HEADER);
            const end = await edges(page, HEADER_END);
            const ticker = await edges(page, TICKER);
            // The bands keep the screen's gutter: the phase lines up with both, to a pixel.
            expect(start.left).toBeGreaterThan(1);
            expect(Math.abs(claim.left - start.left)).toBeLessThanOrEqual(1);
            expect(Math.abs(claim.right - end.right)).toBeLessThanOrEqual(1);
            expect(Math.abs(claim.left - ticker.left)).toBeLessThanOrEqual(1);
            expect(Math.abs(claim.right - ticker.right)).toBeLessThanOrEqual(1);
            // Framed as the layout's boxes are, the phase's own ground inside that frame.
            expect(await frame(page, CLAIM)).toEqual(await frame(page, BOX));
            if (ownGround) {
              const clip = await page.$eval(CLAIM, (e) => getComputedStyle(e).backgroundClip);
              expect(clip.split(", ").every((c) => c === "padding-box")).toBe(true);
            }
            // Narrower, it still cuts no name and no line.
            await noCutText(page);
          } finally {
            await page.close();
          }
        });
});
