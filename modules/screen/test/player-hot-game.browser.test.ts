/// <reference lib="dom" />
/**
 * The hot game in the hero and Playing now in the rail as frames r6-01 and r6-02 draw them, in
 * Chromium, which runs the screen's whole cascade (#1265). The CI's own hands
 * (`pvb-r6-01-hot-game-large`, `pvb-r6-02-hot-game-small-icon`, the frames' data).
 *
 * The layout guard finds nothing cut in either box at 720p and 4K; the large picture drifts only
 * while motion is on and the device allows it; and the player draws a picture only where it is
 * stretched to 1.5 × its own width at most, the generated art otherwise.
 */
import { readFile } from "node:fs/promises";
import { layoutProblems, screenStill } from "@canccu/ui/layout-guard.js";
import type { LayoutProblem } from "@canccu/ui/layout-guard.js";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, screenPage, synthwaveCss, tick } from "./player-browser.js";
import { PVB_HOT } from "./stack/pvb-hot-game.mjs";

interface State {
  time: string;
  display: Record<string, unknown>;
  regions: { id: string; widgets: { widget: string; view: Record<string, unknown> }[] }[];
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

const LARGE = "pvb-r6-01-hot-game-large";
const SMALL = "pvb-r6-02-hot-game-small-icon";
const HOT = ".canccu-region--hero > .canccu-widget--hot_game";

interface Opts {
  motion?: string;
  reduce?: boolean;
  /** The picture's own width in pixels, in place of the frame's. */
  own?: number;
}

/** A frame's hand at `size`. */
async function open(view: string, size: [number, number], o: Opts = {}): Promise<Page> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const now = Date.now();
  const held = PVB_HOT[view];
  if (held === undefined) throw new Error(`no hand ${view}`);
  const [, hand] = held;
  const state = hand<State>({ ...structuredClone(ZONES.landscape), time: new Date(now).toISOString() }); // prettier-ignore
  state.display = { ...state.display, motion_level: o.motion ?? "lively" };
  if (o.own !== undefined) {
    const hot = state.regions.find((r) => r.id === "hero")?.widgets[0]?.view;
    if (hot === undefined) throw new Error("no hot game in the hero");
    hot.card_art = { ...(hot.card_art as object), width: o.own };
  }
  const page = await screenPage(browser, code, size, now, await synthwaveCss());
  if (o.reduce === true) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    // The device's reduced motion, as main.ts hands it to the screen.
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      const { Screen } = w.canccuPlayer as { Screen: new (host: unknown) => unknown };
      w.canccuScreen = new Screen({ serverNow: () => w.canccuNow as number, reducedMotion: () => true }); // prettier-ignore
    });
  }
  await draw(page, state);
  await page.waitForFunction(still, undefined, { timeout: 20_000, polling: 250 });
  return page;
}

const moving = (page: Page) =>
  page.$eval(HOT, (box) =>
    box.getAnimations({ subtree: true }).map((a) => (a as CSSAnimation).animationName),
  );

describe.skipIf(browser === undefined)("the hot game", { timeout: 120_000 }, () => {
  for (const size of [
    [1280, 720],
    [3840, 2160],
  ] as [number, number][])
    for (const view of [LARGE, SMALL])
      it(`cuts nothing in the hot game or Playing now at ${size.join(" × ")} (${view})`, async () => {
        const page = await open(view, size);
        try {
          expect(await page.$$eval(`${HOT} .canccu-widget__hot-title`, (t) => t.length)).toBe(1);
          const problems = (await page.evaluate(inPage)).filter((p) =>
            ["hero", "rail"].includes(p.box),
          );
          expect(problems).toEqual([]);
        } finally {
          await page.close();
        }
      });

  it("drifts its picture while motion is on, and holds it still at none and under reduced motion", async () => {
    const lively = await open(LARGE, [1920, 1080]);
    const none = await open(LARGE, [1920, 1080], { motion: "none" });
    const reduced = await open(LARGE, [1920, 1080], { reduce: true });
    try {
      expect(await moving(lively)).toContain("canccu-hot-drift");
      expect(await moving(none)).toEqual([]);
      expect(await moving(reduced)).toEqual([]);
    } finally {
      await Promise.all([lively, none, reduced].map((p) => p.close()));
    }
  });

  it("draws the picture up to 1.5 × its own width, the generated art past it", async () => {
    // The hero is about 2 560 px wide at 4K: a 3 840 px picture fits, a 1 600 px one would be
    // stretched 1.6 ×.
    const sharp = await open(LARGE, [3840, 2160]);
    const stretched = await open(LARGE, [3840, 2160], { own: 1600 });
    const art = (page: Page) => page.$eval(HOT, (box) => (box as HTMLElement).dataset.art);
    try {
      expect(await art(sharp)).toBe("picture");
      expect(await art(stretched)).toBe("generated");
      // The same picture fits the 720p hero (about 850 px).
      const small = await open(LARGE, [1280, 720], { own: 1600 });
      expect(await art(small)).toBe("picture");
      await small.close();
    } finally {
      await Promise.all([sharp, stretched].map((p) => p.close()));
    }
  });

  it("keeps its picture once the drift has grown it past 1.5 × its own width", async () => {
    // The drift scales the ground up to 1.06 ×; the choice is the box's size at rest, so a
    // picture that just fits stays, never flipping with the generated art at each redraw.
    const ART = `${HOT} > .canccu-widget__art`;
    const probe = await open(LARGE, [1920, 1080]);
    const rest = await probe.$eval(ART, (el) => (el as HTMLElement).offsetWidth * devicePixelRatio);
    await probe.close();
    const page = await open(LARGE, [1920, 1080], { own: Math.ceil((rest / 1.5) * 1.02) });
    const art = () => page.$eval(HOT, (box) => (box as HTMLElement).dataset.art);
    try {
      expect(await art()).toBe("picture");
      await page.$eval(ART, (el) => {
        for (const a of el.getAnimations()) a.finish();
      });
      const grown = await page.$eval(ART, (el) => el.getBoundingClientRect().width * devicePixelRatio); // prettier-ignore
      expect(grown).toBeGreaterThan(rest * 1.03);
      await tick(page, 1_000);
      expect(await art()).toBe("picture");
    } finally {
      await page.close();
    }
  });

  it("shows the small icon beside the name only when the art is generated, never upscaled", async () => {
    const large = await open(LARGE, [1920, 1080]);
    const small = await open(SMALL, [1920, 1080]);
    const icon = (page: Page) =>
      page.$eval(`${HOT} .canccu-widget__game-icon`, (el) => {
        const img = el as HTMLImageElement;
        const max = parseFloat(getComputedStyle(img).maxWidth);
        return { display: getComputedStyle(img).display, width: img.getBoundingClientRect().width, own: img.naturalWidth, max }; // prettier-ignore
      });
    try {
      expect((await icon(large)).display).toBe("none");
      const got = await icon(small);
      expect(got.display).not.toBe("none");
      // Its real size, or the box's largest if that is smaller: never stretched past its own.
      expect(got.width, JSON.stringify(got)).toBeCloseTo(Math.min(got.own, got.max), 0);
    } finally {
      await Promise.all([large, small].map((p) => p.close()));
    }
  });
});
