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
import { layoutProblems, screenStill } from "@lanstage/ui/layout-guard.js";
import type { LayoutProblem } from "@lanstage/ui/layout-guard.js";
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
const HOT = ".lanstage-region--hero > .lanstage-widget--hot_game";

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
      const { Screen } = w.lanstagePlayer as { Screen: new (host: unknown) => unknown };
      w.lanstageScreen = new Screen({ serverNow: () => w.lanstageNow as number, reducedMotion: () => true }); // prettier-ignore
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
          expect(await page.$$eval(`${HOT} .lanstage-widget__hot-title`, (t) => t.length)).toBe(1);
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
      expect(await moving(lively)).toContain("lanstage-hot-drift");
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
    const ART = `${HOT} > .lanstage-widget__art`;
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
      page.$eval(`${HOT} .lanstage-widget__game-icon`, (el) => {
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

// The frames' drawing details the product owner held the shots against (PR #1299, needs work).
describe.skipIf(browser === undefined)(
  "the hot game as frames r6-01 and r6-02 draw it",
  { timeout: 120_000 },
  () => {
    it("draws its generated ground for the hero's own shape, its stars small and sharp", async () => {
      const page = await open(SMALL, [1920, 1080]);
      try {
        const got = await page.$eval(`${HOT} > .lanstage-widget__art`, (el) => {
          const svg = atob(
            /base64,([^"')]+)/.exec(getComputedStyle(el).backgroundImage)?.[1] ?? "",
          );
          const [, , w = 0, h = 0] = (/viewBox="([^"]+)"/.exec(svg)?.[1] ?? "")
            .split(" ")
            .map(Number);
          const box = el.getBoundingClientRect();
          // `slice`: the picture takes the larger of the two scales.
          const scale = Math.max(box.width / w, box.height / h);
          const radii = [...svg.matchAll(/<circle[^>]* r="([\d.]+)"/g)].map((m) => Number(m[1]));
          return { scale, star: Math.max(...radii) * scale, stars: radii.length };
        });
        expect(got.stars, JSON.stringify(got)).toBeGreaterThan(10);
        expect(got.star, JSON.stringify(got)).toBeLessThanOrEqual(3);
      } finally {
        await page.close();
      }
    });

    it("sparkles in gold around the count and the title, still, in both frames", async () => {
      for (const view of [LARGE, SMALL]) {
        const page = await open(view, [1920, 1080], { motion: "none" });
        try {
          const layer = await page.$eval(`${HOT} > .lanstage-widget__art`, (el) => {
            const s = getComputedStyle(el, "::before");
            return { image: s.backgroundImage, z: s.zIndex };
          });
          expect(layer.image.match(/url\(/g)?.length ?? 0, view).toBeGreaterThanOrEqual(8);
          // Over the scrim, under the text: the art's own stacking.
          expect(layer.z).toBe("1");
        } finally {
          await page.close();
        }
      }
    });

    // The product owner's note on the r6 shots: a sparkle sat on "at" in "up from 3 at 20:40".
    it("keeps every sparkle off the words, the count and the faces, in both frames", async () => {
      for (const view of [LARGE, SMALL]) {
        for (const size of [
          [1920, 1080],
          [2560, 1440],
        ] as [number, number][]) {
          const page = await open(view, size, { motion: "none" });
          try {
            const hits = await page.$eval(HOT, (box) => {
              const art = box.querySelector(":scope > .lanstage-widget__art") as HTMLElement;
              const a = art.getBoundingClientRect();
              const s = getComputedStyle(art, "::before");
              const sizes = s.backgroundSize.split(",").map((v) => parseFloat(v));
              const xs = s.backgroundPositionX.split(",").map((v) => parseFloat(v) / 100);
              const ys = s.backgroundPositionY.split(",").map((v) => parseFloat(v) / 100);
              // A sparkle's star is the middle of its square: its points reach the edges' middles.
              const sparks = sizes.map((d, i) => {
                const left = a.left + (a.width - d) * (xs[i] ?? 0);
                const top = a.top + (a.height - d) * (ys[i] ?? 0);
                return { i, left: left + d / 4, top: top + d / 4, right: left + (3 * d) / 4, bottom: top + (3 * d) / 4 }; // prettier-ignore
              });
              const words: { what: string; r: DOMRect }[] = [];
              const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
              for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
                if ((n.textContent ?? "").trim() === "") continue;
                const range = document.createRange();
                range.selectNodeContents(n);
                for (const r of range.getClientRects())
                  words.push({ what: n.textContent ?? "", r });
              }
              for (const el of box.querySelectorAll(
                ".lanstage-widget__avatar, .lanstage-widget__hot-players, img",
              )) {
                if (el.closest(".lanstage-widget__art") !== null) continue;
                words.push({ what: el.className || el.tagName, r: el.getBoundingClientRect() });
              }
              return sparks.flatMap((k) =>
                words
                  .filter(
                    ({ r }) =>
                      r.width > 0 &&
                      k.left < r.right &&
                      k.right > r.left &&
                      k.top < r.bottom &&
                      k.bottom > r.top,
                  ) // prettier-ignore
                  .map((w) => `spark ${k.i} on ${JSON.stringify(w.what)}`),
              );
            });
            expect(hits, `${view} ${size.join("x")}`).toEqual([]);
          } finally {
            await page.close();
          }
        }
      }
    });

    it("draws the frames' flame, a pointed drop, on the chip and on Playing now's hot row", async () => {
      const page = await open(SMALL, [1920, 1080]);
      try {
        const flames = await page.evaluate(() =>
          [
            document.querySelector(".lanstage-widget--hot_game .lanstage-widget__hot-chip"),
            document.querySelector(".lanstage-widget--now_playing .lanstage-widget__row:has(> .lanstage-widget__hot-flame) .lanstage-widget__name"), // prettier-ignore
          ].map((el) => {
            if (el === null) return null;
            const s = getComputedStyle(el, "::before");
            return { mask: s.maskImage, radius: s.borderRadius, width: parseFloat(s.width), height: parseFloat(s.height) }; // prettier-ignore
          }),
        );
        for (const f of flames) {
          expect(f?.mask, JSON.stringify(f)).toContain("M12 2c1 4");
          expect(f?.radius).toBe("0px");
          // The frame's drop at 1920 (12.5 × 20 px): taller than wide, never a round dot.
          expect(f?.width).toBeGreaterThan(10);
          expect((f?.height ?? 0) / (f?.width ?? 1)).toBeGreaterThan(1.4);
        }
      } finally {
        await page.close();
      }
    });

    it("shows the hot row's rise beside its count, as the frames' 9 ▲6", async () => {
      const page = await open(SMALL, [1920, 1080]);
      try {
        const got = await page.$eval(
          ".lanstage-widget--now_playing .lanstage-widget__row:has(> .lanstage-widget__hot-flame)",
          (row) => {
            const by = row.querySelector(".lanstage-widget__rise-by");
            const arrow = row.querySelector(".lanstage-widget__trend--up");
            return {
              text: by?.textContent,
              width: by?.getBoundingClientRect().width ?? 0,
              after: (by?.getBoundingClientRect().left ?? 0) - (arrow?.getBoundingClientRect().right ?? Infinity), // prettier-ignore
            };
          },
        );
        expect(got.text).toBe("6");
        expect(got.width).toBeGreaterThan(0);
        expect(got.after).toBeGreaterThanOrEqual(-1);
      } finally {
        await page.close();
      }
    });

    it('leaves the frames\' clear gap between "up from" and the faces', async () => {
      const page = await open(SMALL, [1920, 1080]);
      try {
        const got = await page.$eval(HOT, (box) => {
          const u = parseFloat(getComputedStyle(box).getPropertyValue("--lanstage-u"));
          const from = box.querySelector(".lanstage-widget__rise-from")?.getBoundingClientRect();
          const who = box.querySelector(".lanstage-widget__hot-who")?.getBoundingClientRect();
          return { u, gap: (who?.top ?? 0) - (from?.bottom ?? 0) };
        });
        expect(got.gap, JSON.stringify(got)).toBeGreaterThanOrEqual(2.6 * got.u);
      } finally {
        await page.close();
      }
    });
  },
);
