/// <reference lib="dom" />
/**
 * An Info on the Hero layout (#1587): with the hero held, it lands in the rail, a one-row strip
 * with no ticker beside it, and the fit gave its body away for the ticker's line that is not there
 * (fit-text.ts), so the body showed nowhere. In the strip it is drawn as the ticker draws a card:
 * one line of its label, its title and its body, the body ending in "…" where the line runs out.
 */
import { afterAll, describe, expect, it } from "vitest";
import { POOL_NOW } from "./pool-facts.js";
import { claim, inBox, start, stop } from "./box-fill-kit.js";
import type { State } from "./box-fill-kit.js";
import { synthwaveCss } from "./player-browser.js";
import { collectSamples, judgePage } from "./stack/readability.mjs";

const browser = await start();
afterAll(stop);

const sent = new Date(POOL_NOW.getTime() - 60_000).toISOString();
const INFO = {
  title: "Dinner is served",
  body: "Café on the ground floor, until 19:00: soup, pasta and the vegan curry, while it lasts",
  level: "info",
  starts_at: sent,
};

/** The Hero layout (compose/layouts.ts): its hero over twelve columns, held, and the rail's band. */
function heroLayout(state: State): void {
  state.layout = { ...(state.layout as Record<string, unknown>), id: "hero", name: "Hero" };
  state.regions = state.regions.filter((r) => !["venue_rail", "venue_rail-2", "ticker"].includes(r.id)); // prettier-ignore
  const hero = state.regions.find((r) => r.id === "hero");
  const rail = state.regions.find((r) => r.id === "rail");
  if (hero === undefined || rail === undefined) throw new Error("the Pulse state has no hero or rail"); // prettier-ignore
  hero.area = { column: 1, row: 2, columns: 12, rows: 10 };
  hero.claim = claim("hero", "announcement", { title: "Doors close at 23", body: "Take your things", level: "important", starts_at: sent }); // prettier-ignore
  rail.area = { column: 1, row: 12, columns: 12, rows: 1 };
}

const THEMES: [string, () => Promise<string>][] = [
  ["the default theme", () => Promise.resolve("")],
  ["Synthwave", () => synthwaveCss()],
];

async function strip(css: string) {
  return inBox(
    "Pulse rail",
    { claim: claim("rail", "announcement", INFO) },
    async (page) => {
      await page.waitForTimeout(2500);
      const parts = await page.evaluate(() => {
        const band = document.querySelector(".lanstage-region--rail");
        const card = band?.querySelector(":scope > .lanstage-widget--announcement");
        if (!band || !card) return null;
        const r = band.getBoundingClientRect();
        const part = (name: string) => {
          const el = card.querySelector<HTMLElement>(`.lanstage-widget__${name}`);
          const p = el?.getBoundingClientRect();
          return el === null || p === undefined
            ? null
            : {
                shown: el.checkVisibility() && p.width > 0 && el.dataset.clamp !== "gone",
                middle: (p.top + p.bottom) / 2,
                inBand: p.top >= r.top - 1 && p.bottom <= r.bottom + 1 && p.right <= r.right + 1,
                left: p.left,
                whole: el.scrollWidth <= el.clientWidth + 1,
                // A cut line ends in "…" only as a block's own line, never a flex box's text.
                ellipsis:
                  getComputedStyle(el).textOverflow === "ellipsis" &&
                  getComputedStyle(el).display !== "flex",
              };
        };
        return { kicker: part("kicker"), title: part("title"), body: part("body") };
      });
      const problems = judgePage(await page.evaluate(collectSamples)).filter((p) =>
        p.includes("lanstage-region--rail"),
      );
      return { parts, problems };
    },
    css,
    heroLayout,
  );
}

describe.skipIf(browser === undefined)("an Info in the Hero layout's one-row rail", () => {
  for (const [theme, css] of THEMES)
    it(`draws its label, title and body on one line, in ${theme}`, async () => {
      const { parts, problems } = await strip(await css());
      expect(parts, "the card in the band").not.toBeNull();
      const { kicker, title, body } = parts as NonNullable<typeof parts>;
      for (const [name, p] of Object.entries({ kicker, title, body })) {
        expect(p?.shown, `the ${name} shown`).toBe(true);
        expect(p?.inBand, `the ${name} inside the band`).toBe(true);
      }
      // One line: the three share the band's middle, in reading order.
      const middles = [kicker, title, body].map((p) => p?.middle ?? 0);
      expect(Math.max(...middles) - Math.min(...middles), "their middles apart, px").toBeLessThan(6); // prettier-ignore
      expect(kicker?.left ?? 0).toBeLessThan(title?.left ?? 0);
      expect(title?.left ?? 0).toBeLessThan(body?.left ?? 0);
      expect(title?.whole, "the title whole").toBe(true);
      if (body?.whole === false) expect(body.ellipsis, "the cut body ends in …").toBe(true);
      expect(body?.whole, "the long body cut where the line runs out").toBe(false);
      expect(problems, "the band's text, as the screen shots judge it").toEqual([]);
    });
});
