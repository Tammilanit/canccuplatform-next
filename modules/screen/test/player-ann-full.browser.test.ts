/// <reference lib="dom" />
/**
 * The full-screen important announcement (#1183, clip 13), in Chromium: no "3 min left" line (the
 * product owner read it as misinformation: it counted the card's own time on screen), and the
 * boxes in its nearby column take the theme's inner padding and corner radius, as every other box
 * of the screen does. "Pizza is here" full screen on the Pulse, the CI's own hand (ann-full-enter).
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, screenPage, synthwaveCss } from "./player-browser.js";
import { ANNOUNCE_VIEWS } from "./stack/announce-levels.mjs";

interface State {
  time: string;
  display: Record<string, unknown>;
}
const PULSE = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    landscape: State;
  }
).landscape;

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

describe.skipIf(browser === undefined)("the full-screen important announcement", () => {
  it("names no time left, and pads and rounds its nearby boxes as the screen's", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const view = ANNOUNCE_VIEWS.find((v) => v.view === "ann-full-enter");
    if (view === undefined) throw new Error("no ann-full-enter");
    const now = Date.now();
    const state = view.make(now)<State>({ ...structuredClone(PULSE), time: new Date(now).toISOString() }); // prettier-ignore
    state.display = { ...state.display, motion_level: "party" };
    const page = await screenPage(browser, code, [1920, 1080], now, await synthwaveCss());
    try {
      await draw(page, state);
      const got = await page.$eval(
        ".canccu-region--_full > .canccu-widget--announcement",
        (card) => {
          const shown = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden"; // prettier-ignore
          // The screen's own box radius, as a region's box resolves it.
          const probe = document.createElement("div");
          probe.style.borderRadius = "var(--canccu-card-radius)";
          card.append(probe);
          const radius = getComputedStyle(probe).borderTopLeftRadius;
          probe.remove();
          const boxes = [...card.querySelectorAll(".canccu-widget__aside > .canccu-widget")].map(
            (b) => {
              const s = getComputedStyle(b);
              return { radius: s.borderTopLeftRadius, pad: [s.paddingTop, s.paddingLeft].map(parseFloat) }; // prettier-ignore
            },
          );
          const left = [...card.querySelectorAll(".canccu-widget__left, .canccu-widget__timebar")].filter(shown); // prettier-ignore
          return { text: card.textContent, left: left.length, radius, boxes };
        },
      );
      expect(got.left).toBe(0);
      expect(got.text).not.toMatch(/\bleft\b|Ending/);
      expect(got.boxes.length).toBeGreaterThan(0);
      for (const b of got.boxes) {
        expect(b.radius, JSON.stringify(got)).toBe(got.radius);
        // At least the screen's box padding at 1080p (2.4 and 2.8 units of 10.8 px).
        expect(b.pad[0], JSON.stringify(got)).toBeGreaterThan(20);
        expect(b.pad[1], JSON.stringify(got)).toBeGreaterThan(24);
      }
    } finally {
      await page.close();
    }
  });
});
