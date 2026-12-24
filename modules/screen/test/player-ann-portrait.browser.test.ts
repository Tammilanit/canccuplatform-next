/// <reference lib="dom" />
/**
 * Announcements and the showcase on a portrait screen (#1551), in Chromium with each demo theme:
 * the weekly book's checks (stack/announce-levels.mjs measureCards, stack/clear.mjs) on the views
 * it hands the page, ann-info-rail, ann-important-hero and portrait-showcase at 1080 × 1920.
 * A portrait screen is the same panel turned, so its letters measure against its short side.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, entrancesDone, launch, presetCss, screenPage } from "./player-browser.js";
import { ANNOUNCE_VIEWS, measureCards } from "./stack/announce-levels.mjs";
import { CLEAR_CHECKS } from "./stack/clear.mjs";
import { withHeroShowcase } from "./stack/handed.mjs";

interface State {
  time: string;
  [key: string]: unknown;
}
const ZONES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as { portrait: State };

/** The demo presets and the CSS files each serves (events/demo/themes/<theme>/css). */
const THEMES: [string, string[]][] = [
  ["default", []],
  ["level-up", ["base.css", "cards.css", "widgets.css"]],
  ["synthwave", ["synthwave.css"]],
  ["arcade", ["arcade.css"]],
  ["esports", ["esports.css"]],
  ["terminal", ["theme.css"]],
  ["cozy-lan", []],
  ["daylight", []],
];

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** The portrait zone with `change` applied, drawn in `theme` and settled; the page to measure. */
async function drawn(theme: [string, string[]], change: (s: State) => State, now: number) {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = change({ ...structuredClone(ZONES.portrait), time: new Date(now).toISOString() });
  const page = await screenPage(browser, code, [1080, 1920], now, await presetCss(...theme));
  await draw(page, state);
  await entrancesDone(page);
  return page;
}

describe.skipIf(browser === undefined)("announcements on a portrait screen", () => {
  for (const view of ["ann-info-rail", "ann-important-hero"]) {
    it.each(THEMES)(`${view} reads across the hall in %s`, async (...theme) => {
      const v = ANNOUNCE_VIEWS.find((a) => a.view === view);
      if (v === undefined) throw new Error(`no ${view}`);
      const now = Date.now();
      const page = await drawn(theme, v.make(now), now);
      try {
        expect(await page.evaluate(measureCards)).toEqual([]);
      } finally {
        await page.close();
      }
    });
  }

  it.each(THEMES)(
    "the showcase in the portrait hero takes its title step in %s",
    async (...theme) => {
      const check = CLEAR_CHECKS["portrait-showcase"];
      if (check === undefined) throw new Error("no portrait-showcase check");
      const page = await drawn(theme, withHeroShowcase as (s: State) => State, Date.now());
      try {
        await check(page);
      } finally {
        await page.close();
      }
    },
  );
});
