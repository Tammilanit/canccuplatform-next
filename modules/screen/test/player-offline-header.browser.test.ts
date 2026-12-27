/// <reference lib="dom" />
/**
 * Offline, the header's clock stays clear of packages/ui's marker (sheet 9; #1644): the marker
 * holds the screen's top right corner and its text sets its width, which the Finnish "ei yhteyttä
 * klo 14.33 alkaen" makes wider than the 40 % of the short side the clock's box kept free, so the
 * marker covered half the time (theming-default-screen-offline-fi-1920x1080 of #1636). In Chromium,
 * on the Pulse and the Dashboard, at 1920 × 1080 and 2560 × 1440: the time is whole and left of
 * the marker.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import {
  bundle,
  draw,
  launch,
  plainCss,
  screenPage,
  synthwaveCss,
  tick,
} from "./player-browser.js";

interface State {
  time: string;
  regions: unknown[];
}
const read = async (file: string) =>
  JSON.parse(await readFile(new URL(`fixtures/${file}`, import.meta.url), "utf8")) as unknown;
const PULSE = ((await read("pulse-states.json")) as { landscape: State }).landscape;
const DASHBOARD = (await read("dashboard-state.json")) as State;

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const MARKS = ["offline since 14:30", "ei yhteyttä klo 14.33 alkaen"];
const LOOKS = { default: () => plainCss(), synthwave: () => synthwaveCss() };
const cases = (["default", "synthwave"] as const).flatMap((look) =>
  ([[1920, 1080], [2560, 1440]] as [number, number][]).flatMap((size) =>
    (["pulse", "dashboard"] as const).flatMap((layout) =>
      MARKS.map((mark) => [`${look} ${size.join("×")} ${layout} "${mark}"`, look, size, layout, mark] as const),
    ),
  ),
); // prettier-ignore

/** The header clock's time and the marker, as drawn. */
const measure = () => {
  const big = document.querySelector('.lanstage-region[data-role="header"] .lanstage-widget--clock .lanstage-widget__big'); // prettier-ignore
  const mark = document.querySelector(".lanstage-offline-marker");
  if (big === null || mark === null) throw new Error("no clock or no marker");
  const range = document.createRange();
  range.selectNodeContents(big);
  const text = range.getBoundingClientRect();
  const box = (big.closest(".lanstage-widget") as Element).getBoundingClientRect();
  return {
    textRight: text.right,
    textLeft: text.left,
    boxLeft: box.left,
    boxRight: box.right,
    markLeft: mark.getBoundingClientRect().left,
  };
};

describe.skipIf(browser === undefined)("the header's clock offline", { timeout: 120_000 }, () => {
  it.each(cases)("stays whole, left of the marker: %s", async (_, look, size, layout, text) => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const state = layout === "pulse" ? PULSE : DASHBOARD;
    const page = await screenPage(browser, code, size, Date.parse(state.time), await LOOKS[look]());
    try {
      await draw(page, state);
      // As live.ts marks the page offline: the class and the marker on `<body>`.
      await page.evaluate((words) => {
        document.body.classList.add("lanstage-is-offline");
        const mark = document.createElement("div");
        mark.className = "lanstage-offline-marker";
        mark.textContent = words;
        document.body.append(mark);
      }, text);
      await tick(page, 1000);
      await page.waitForTimeout(100);
      const got = await page.evaluate(measure);
      expect(got.textRight).toBeLessThanOrEqual(got.markLeft);
      // Whole: the time is not cut by its box.
      expect(got.textLeft).toBeGreaterThanOrEqual(got.boxLeft - 0.5);
      expect(got.textRight).toBeLessThanOrEqual(got.boxRight + 0.5);
    } finally {
      await page.close();
    }
  });
});
