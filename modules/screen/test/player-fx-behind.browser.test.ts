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
interface View {
  name: string;
  make: (now: number) => Make;
  texts: string[];
  boxes: string[];
  /** Where the view is drawn, and its effects' layer: the full screen's canvas by default. */
  scope?: string;
  layer?: string;
  /** Regions the takeover keeps drawn beside it (keep_ticker): their text stays above the layer. */
  kept?: string[];
}
const FULL = ".lanstage-region--_full";
const FX = ".lanstage-widget__fx";
const VIEWS: View[] = [
  {
    name: "the milestone's full screen",
    make: () => withPops("milestone-full"),
    texts: ["big", "label", "reached", "tiles > li"],
    boxes: ["tiles > li"],
    kept: ['.lanstage-region[data-role="ticker"] .lanstage-widget__line'],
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
  {
    // The rings rippling out from behind the milestone's number (r5-03) stay behind its words.
    name: "the milestone (rings)",
    make: () => withPops("milestone-full"),
    texts: ["big", "label", "reached"],
    boxes: [],
    layer: ".lanstage-widget__rings",
  },
  {
    // The photo pop's sparkle ring (r5-05) plays behind its print and caption too.
    name: "a new photo",
    make: () => withPops("photo-pop-over-hero"),
    texts: ["pop-print", "caption", "pop-by"],
    boxes: [],
    scope: ".lanstage-region--hero",
    layer: ".lanstage-widget__pop-sparkles",
  },
];

/** Per part: whether the effects' canvas lies above it at its centre, and its ground's alpha. */
async function stacked({ make, texts, boxes, scope = FULL, layer = FX, kept = [] }: View) {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const now = Date.now();
  const state = make(now)({ ...structuredClone(ZONES.landscape), time: new Date(now).toISOString() }); // prettier-ignore
  state.display = { ...state.display, motion_level: "party" };
  const tokens = ":root{--lanstage-box-opacity:0.8}";
  const page = await screenPage(browser, code, [1920, 1080], now, await synthwaveCss(tokens));
  try {
    await draw(page, state);
    // The effects' canvas comes with the screen's frame loop.
    await page.evaluate(() => {
      (window as unknown as { lanstageScreen: { start(): void } }).lanstageScreen.start();
    });
    const drawn = `${scope} ${layer}${layer === FX ? " canvas" : ""}`;
    await page.waitForSelector(drawn, { state: "attached" });
    // The entrances done (the photo's caption types in), the loops left running.
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => Number.isFinite(a.effect?.getTiming().iterations))
          .map((a) => a.finished),
      ),
    );
    return await page.evaluate(
      ([parts, grounds, where, fx, beside]) => {
        const full = document.querySelector(where);
        if (full === null) throw new Error(`no ${where}`);
        const one = (part: string) => {
          const el = full.querySelector(`.lanstage-widget__${part}`);
          if (el === null) throw new Error(`no ${part}`);
          return el;
        };
        // The layer takes no pointer, which hit-testing skips: let it take one for the probe.
        for (const el of full.querySelectorAll<HTMLElement>(`${fx}, ${fx} > canvas`))
          el.style.pointerEvents = "auto";
        const covered = Object.fromEntries(
          parts.map((part) => {
            const r = one(part).getBoundingClientRect();
            const under = document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            const canvas = under.findIndex((e) => e.closest(fx) !== null);
            const own = under.findIndex((e) => one(part).contains(e));
            return [part, own === -1 || (canvas !== -1 && canvas < own)];
          }),
        );
        // A kept region's line, probed along its length: the layer under it wherever the two meet.
        for (const sel of beside) {
          const el = document.querySelector(sel);
          if (el === null) throw new Error(`no ${sel}`);
          const r = el.getBoundingClientRect();
          const hits = Array.from({ length: 9 }, (_, i) => {
            const under = document.elementsFromPoint(r.x + ((i + 0.5) * r.width) / 9, r.y + r.height / 2); // prettier-ignore
            const canvas = under.findIndex((e) => e.closest(fx) !== null);
            const own = under.findIndex((e) => el.contains(e));
            return { canvas, own };
          });
          if (!hits.some((h) => h.canvas !== -1)) throw new Error(`the layer misses ${sel}`);
          covered[sel] = hits.some((h) => h.own === -1 || (h.canvas !== -1 && h.canvas < h.own));
        }
        const alpha = Object.fromEntries(
          grounds.map((part) => {
            const bg = getComputedStyle(one(part)).backgroundColor;
            const m = /^rgba\(.*,\s*([0-9.]+)\)$|\/\s*([0-9.]+)\)$/.exec(bg);
            return [part, Number(m?.[1] ?? m?.[2] ?? 1)];
          }),
        );
        return { covered, alpha };
      },
      [texts, boxes, scope, layer, kept] as const,
    );
  } finally {
    await page.close();
  }
}

describe.skipIf(browser === undefined)("the celebration effects", { timeout: 60_000 }, () => {
  for (const v of VIEWS)
    it(`play behind ${v.name}'s text, boxes and pictures, which they show through`, async () => {
      const got = await stacked(v);
      for (const [part, covered] of Object.entries(got.covered))
        expect(covered, `${part}: ${JSON.stringify(got)}`).toBe(false);
      // A box's ground follows the theme's box transparency (0.8 here): 70 % of it.
      for (const [part, alpha] of Object.entries(got.alpha))
        expect(alpha, `${part}: ${JSON.stringify(got)}`).toBeCloseTo(0.56, 2);
    });
});
