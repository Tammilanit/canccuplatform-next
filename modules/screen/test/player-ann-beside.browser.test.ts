/// <reference lib="dom" />
/**
 * An announcement beside the tournament's story is the frame's card (r2-01a, #1098), in Chromium
 * where the type scale's rules apply: its title reads larger than its body, the body larger than
 * who sent it, and an empty band stays above that foot. The type scale's meta rule once drew the
 * whole card at one size. The takeover's hand is the CI shot's own (pvb-tourney.mjs), on the Pulse,
 * in every demo theme with CSS of its own and none, at 1080p and 2K.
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
import { PVB_TOURNEY } from "./stack/pvb-tourney.mjs";

interface State {
  time: string;
  regions: unknown[];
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
  ["level-up", async () => (await plainCss()) + (await themeCss("level-up", ["base.css", "cards.css", "widgets.css"]))], // prettier-ignore
];
const SIZES: [number, number][] = [
  [1920, 1080],
  [2560, 1440],
];

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const takeover = PVB_TOURNEY["pvb-tourney-r2-01a-takeover"]?.[1];

async function open(size: [number, number], css: string): Promise<Page> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  if (takeover === undefined) throw new Error("no takeover shot");
  // The hand dates the lobby and the card from now: the page's clock is now too.
  const state = takeover({ ...structuredClone(PULSE), time: new Date().toISOString() });
  const page = await screenPage(browser, code, size, Date.parse(state.time), css);
  await draw(page, state);
  await page.waitForTimeout(800);
  await tick(page, 0);
  return page;
}

const CARD = ".lanstage-widget__ann-card";

describe.skipIf(browser === undefined)(
  "an announcement beside the story, as the frame's card",
  () => {
    for (const [theme, css] of THEMES)
      for (const size of SIZES)
        it(`in ${theme} at ${size.join("×")}`, async () => {
          const page = await open(size, await css());
          try {
            await page.waitForSelector(CARD);
            const part = (name: string) =>
              page.$eval(`${CARD}-${name}`, (e) => {
                const r = e.getBoundingClientRect();
                const text = document.createRange();
                text.selectNodeContents(e);
                const ink = text.getBoundingClientRect();
                return { size: parseFloat(getComputedStyle(e).fontSize), top: ink.top, bottom: r.bottom }; // prettier-ignore
              });
            const [title, body, from] = [
              await part("title"),
              await part("body"),
              await part("from"),
            ];
            // The frame's steps: the title well over the body, the body over the foot (4.6, 3.8, 3.5).
            expect(title.size / body.size).toBeGreaterThan(1.15);
            expect(body.size / from.size).toBeGreaterThan(1.05);
            // An empty band above "from the crew · 22:55": at least twice the foot's own size.
            expect(from.top - body.bottom).toBeGreaterThanOrEqual(2 * from.size);
          } finally {
            await page.close();
          }
        });
  },
);
