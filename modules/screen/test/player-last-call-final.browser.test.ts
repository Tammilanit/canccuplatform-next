/// <reference lib="dom" />
/**
 * The last call's final stretch as frame r5-09c draws it (#1585), in Chromium: full bleed, edge to
 * edge without a box's border or outline; "Already in" right under the countdown's bar, not pushed
 * to the foot; and the QR at the frame's size (36 units with its card at 1080), in the middle of its
 * column beside the countdown, not small at the top. The stack's own hand (handed-tourney.mjs).
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, plainCss, screenPage, synthwaveCss } from "./player-browser.js";
import { withTourney } from "./stack/handed-tourney.mjs";

interface State {
  time: string;
  regions: {
    id: string;
    role: string | null;
    area: { column: number; row: number; columns: number; rows: number };
    claim: unknown;
    widgets: { widget: string; view?: unknown }[];
  }[];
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

const THEMES: [string, () => Promise<string>][] = [
  ["synthwave", () => synthwaveCss()],
  ["default", () => plainCss()],
];

describe.skipIf(browser === undefined)("the last call's final stretch", { timeout: 60_000 }, () => {
  for (const [theme, css] of THEMES)
    it(`is full bleed, its names under the bar and its QR the frame's, in ${theme}`, async () => {
      if (browser === undefined || code === undefined) throw new Error("no browser");
      const state = withTourney("tourney-last-call-final")({ ...structuredClone(PULSE), time: new Date().toISOString() }); // prettier-ignore
      const page = await screenPage(
        browser,
        code,
        [1920, 1080],
        Date.parse(state.time),
        await css(),
      );
      try {
        await draw(page, state);
        // The stage's entrance over (tourney-motion.ts): its boxes at rest.
        await page.waitForTimeout(2500);
        const got = await page.$eval(
          ".lanstage-region--_full > .lanstage-widget--tournament",
          (w) => {
            const rect = (s: string) => {
              const el = w.querySelector(s);
              if (el === null) throw new Error(`no ${s}`);
              return el.getBoundingClientRect();
            };
            const box = w.getBoundingClientRect();
            const style = getComputedStyle(w);
            const u = parseFloat(style.getPropertyValue("--lanstage-u"));
            const time = rect(".lanstage-widget__tw-when .lanstage-widget__tw-in > time");
            const bar = rect(".lanstage-widget__tw-main > .lanstage-widget__drain");
            const head = rect(".lanstage-widget__tw-everyone-head");
            const card = rect(".lanstage-widget__tw-qr-card");
            return {
              u,
              box: [box.left, box.top, box.right, box.bottom],
              border: parseFloat(style.borderTopWidth),
              gapUnderBar: (head.top - bar.bottom) / u,
              card: card.width / u,
              cardMiddle: (card.top + card.bottom) / 2,
              timeTop: time.top,
              headTop: head.top,
            };
          },
        );
        // The countdown's spotlight (motion.ts; its outline is all it draws at none and calm) and the
        // changed glow (change-glow.ts) each draw an outline on a box: the stage has no edge line.
        const outline = await page.$eval(
          ".lanstage-region--_full > .lanstage-widget--tournament",
          (w) => {
            w.classList.add(
              "lanstage-spotlight",
              "lanstage-spotlight--outline",
              "lanstage-changed",
            );
            w.style.setProperty("--lanstage-changed", "1");
            return getComputedStyle(w).outlineStyle;
          },
        );
        expect(outline).toBe("none");
        for (const [i, edge] of [0, 0, 1920, 1080].entries())
          expect(got.box[i]).toBeCloseTo(edge, 0);
        expect(got.border).toBe(0);
        // The frame's bar to "Already in": 5 units; never the foot's leftover height.
        expect(got.gapUnderBar).toBeLessThan(7);
        expect(got.card).toBeGreaterThan(33);
        expect(got.cardMiddle).toBeGreaterThan(got.timeTop);
        expect(got.cardMiddle).toBeLessThan(got.headTop);
      } finally {
        await page.close();
      }
    });
});
