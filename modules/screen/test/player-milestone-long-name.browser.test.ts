/// <reference lib="dom" />
/**
 * A milestone's full screen with a 40-character game name (#1585), in Chromium: as the top game's
 * tile the name takes a smaller step, two lines at most, never cut; as one game's milestone, "of us
 * in …" too. Either way the tiles stay over the ticker the full screen keeps. The CI's own hand
 * (milestone-full-long-name).
 */
import { readFile } from "node:fs/promises";
import { layoutProblems, screenStill } from "@lanstage/ui/layout-guard.js";
import type { LayoutProblem } from "@lanstage/ui/layout-guard.js";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, presetCss, screenPage, synthwaveCss } from "./player-browser.js";
import { LONG_GAME_NAME, withPops } from "./stack/handed-pops.mjs";

interface State {
  time: string;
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

const THEMES: [string, () => Promise<string>][] = [
  ["synthwave", () => synthwaveCss()],
  ["default", () => presetCss("default")],
  ["daylight", () => presetCss("daylight")],
];
const FULL = ".lanstage-region--_full > .lanstage-widget--milestone";

/** The hand of `view`, with one game's milestone named by the long name (#1497's label). */
function stateOf(view: string, now: number): State {
  const state = withPops(view)<State>({ ...structuredClone(ZONES.landscape), time: new Date(now).toISOString() }); // prettier-ignore
  if (view !== "milestone-full-game") return state;
  const label = `of us in ${LONG_GAME_NAME}`;
  const json = JSON.stringify(state).replaceAll("of us in Demo Racer", label);
  if (!json.includes(label)) throw new Error("no game milestone to rename");
  return JSON.parse(json) as State;
}

/** The part `sel` of the full screen: its text's lines and width, its box's, and the ticker's top. */
const partOf = (box: Element, sel: string) => {
  const part = box.querySelector(sel);
  const ticker = document.querySelector(".lanstage-region--ticker");
  const tiles = box.querySelector(".lanstage-widget__tiles");
  if (part === null || ticker === null || tiles === null) throw new Error(`no ${sel}`);
  const range = document.createRange();
  range.selectNodeContents(part);
  return {
    text: part.textContent,
    lines: new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size,
    textWidth: range.getBoundingClientRect().width,
    width: part.getBoundingClientRect().width,
    tilesFoot: Math.max(...[...tiles.children].map((li) => li.getBoundingClientRect().bottom)),
    tickerTop: ticker.getBoundingClientRect().top,
  };
};

/** Each hand, the part that names the game, and the most lines it may take. */
const HANDS: [string, string, string][] = [
  ["milestone-full-long-name", ".lanstage-widget__tiles > li:first-child > strong", LONG_GAME_NAME],
  ["milestone-full-game", ".lanstage-widget__label", `of us in ${LONG_GAME_NAME}`],
];

describe.skipIf(browser === undefined)(
  "a milestone's full screen with a long game name",
  { timeout: 60_000 },
  () => {
    for (const [view, sel, text] of HANDS)
      for (const size of [
        [1920, 1080],
        [1280, 720],
      ] as [number, number][])
        for (const [theme, css] of THEMES)
          it(`${view}: the name on two lines at most, whole, over the ticker, at ${size.join(" × ")} in ${theme}`, async () => {
            if (browser === undefined || code === undefined) throw new Error("no browser");
            const now = Date.now();
            const page = await screenPage(browser, code, size, now, await css());
            try {
              await draw(page, stateOf(view, now));
              await page.waitForFunction(still, undefined, { timeout: 20_000, polling: 250 });
              const got = await page.$eval(FULL, partOf, sel);
              expect(got.text).toBe(text);
              expect(got.lines).toBeLessThanOrEqual(2);
              expect(got.textWidth).toBeLessThanOrEqual(got.width + 0.5);
              expect(got.tilesFoot).toBeLessThanOrEqual(got.tickerTop);
              const problems = (await page.evaluate(inPage)).filter((p) => p.box === "_full");
              expect(problems).toEqual([]);
            } finally {
              await page.close();
            }
          });
  },
);
