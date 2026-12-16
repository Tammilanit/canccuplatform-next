/// <reference lib="dom" />
/**
 * The celebration effects play behind the content (#1230, the product owner on 2026-12-16): the
 * confetti, fireworks, streamers and sparkles never cover a celebration's text, boxes or pictures,
 * and its boxes let them show through at the theme's box transparency. In Chromium, which stacks
 * and hit-tests as a screen does; the CI's own hands (milestone-full, ann-food-poster).
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, screenPage, synthwaveCss } from "./player-browser.js";
import { ANNOUNCE_VIEWS } from "./stack/announce-levels.mjs";
import { withPops } from "./stack/handed-pops.mjs";
import { withTourney } from "./stack/handed-tourney.mjs";

interface State {
  time: string;
  display: Record<string, unknown>;
  regions: {
    role?: string | null;
    area: { column: number; row: number; columns: number; rows: number };
    claim: unknown;
    widgets: { widget: string; view?: unknown }[];
  }[];
}
const ZONES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as { landscape: State };

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

type Make = (s: State) => State;
const poster = ANNOUNCE_VIEWS.find((v) => v.view === "ann-food-poster");
const VIEWS: { name: string; make: (now: number) => Make; texts: string[]; boxes: string[] }[] = [
  {
    name: "the milestone's full screen",
    make: () => withPops("milestone-full"),
    texts: ["big", "label", "reached", "tiles > li"],
    boxes: ["tiles > li"],
  },
  {
    name: "Pizza is here",
    make: (now) => (s) => {
      if (poster === undefined) throw new Error("no ann-food-poster");
      return poster.make(now)(s);
    },
    texts: ["poster-title", "poster-counts", "poster-pickup-place", "poster-names > li", "poster-qr img"], // prettier-ignore
    boxes: ["poster-pickup", "poster-names > li"],
  },
  {
    name: "the champion",
    make: () => withTourney("tourney-champion"),
    texts: ["tourney-champ-title", "tourney-champ-name", "tourney-champ-won", "tourney-portrait"],
    boxes: [],
  },
];

/** Per part: whether the effects' canvas lies above it at its centre, and its ground's alpha. */
async function stacked(make: (now: number) => Make, texts: string[], boxes: string[]) {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const now = Date.now();
  const state = make(now)({ ...structuredClone(ZONES.landscape), time: new Date(now).toISOString() }); // prettier-ignore
  state.display = { ...state.display, motion_level: "party" };
  const tokens = ":root{--canccu-box-opacity:0.8}";
  const page = await screenPage(browser, code, [1920, 1080], now, await synthwaveCss(tokens));
  try {
    await draw(page, state);
    // The effects' canvas comes with the screen's frame loop.
    await page.evaluate(() => {
      (window as unknown as { canccuScreen: { start(): void } }).canccuScreen.start();
    });
    await page.waitForSelector(".canccu-region--_full .canccu-widget__fx canvas", { state: "attached" }); // prettier-ignore
    return await page.evaluate(
      ([parts, grounds]) => {
        const full = document.querySelector(".canccu-region--_full");
        if (full === null) throw new Error("no full screen");
        const one = (part: string) => {
          const el = full.querySelector(`.canccu-widget__${part}`);
          if (el === null) throw new Error(`no ${part}`);
          return el;
        };
        // The layer takes no pointer, which hit-testing skips: let it take one for the probe.
        for (const fx of full.querySelectorAll<HTMLElement>(
          ".canccu-widget__fx, .canccu-widget__fx > canvas",
        ))
          // prettier-ignore
          fx.style.pointerEvents = "auto";
        const covered = Object.fromEntries(
          parts.map((part) => {
            const r = one(part).getBoundingClientRect();
            const under = document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            const canvas = under.findIndex((e) => e.closest(".canccu-widget__fx") !== null);
            const own = under.findIndex((e) => one(part).contains(e));
            return [part, own === -1 || (canvas !== -1 && canvas < own)];
          }),
        );
        const alpha = Object.fromEntries(
          grounds.map((part) => {
            const bg = getComputedStyle(one(part)).backgroundColor;
            const m = /^rgba\(.*,\s*([0-9.]+)\)$|\/\s*([0-9.]+)\)$/.exec(bg);
            return [part, Number(m?.[1] ?? m?.[2] ?? 1)];
          }),
        );
        return { covered, alpha };
      },
      [texts, boxes] as const,
    );
  } finally {
    await page.close();
  }
}

describe.skipIf(browser === undefined)("the celebration effects", { timeout: 60_000 }, () => {
  for (const v of VIEWS)
    it(`play behind ${v.name}'s text, boxes and pictures, which they show through`, async () => {
      const got = await stacked(v.make, v.texts, v.boxes);
      for (const [part, covered] of Object.entries(got.covered))
        expect(covered, `${part}: ${JSON.stringify(got)}`).toBe(false);
      // A box's ground follows the theme's box transparency (0.8 here): 70 % of it.
      for (const [part, alpha] of Object.entries(got.alpha))
        expect(alpha, `${part}: ${JSON.stringify(got)}`).toBeCloseTo(0.56, 2);
    });
});
