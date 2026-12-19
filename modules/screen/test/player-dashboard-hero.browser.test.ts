/// <reference lib="dom" />
/**
 * The Dashboard's countdowns (#923): the zone's pool gives every box of the Dashboard tonight's
 * highlight and the next item's countdown, where before only the hero and the rail played the
 * next item's. Both fit any of its boxes, all the hero's size: inside the box and above its turn
 * bar. Tonight's "Tonight on stage" line put the hero's count under its bar, and a box of no role
 * (Right now, Online, Voice, Top games) drew a countdown at a card's full size, out of the box at
 * both ends. In Chromium, where the heights are real, with a demo theme's fonts, so the font the
 * browser happens to have does not decide. The state is the demo stack's Dashboard, trimmed to the
 * hero and the rail, whose run of show adds the place and the delay.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, fontFace, launch, screenPage, tick } from "./player-browser.js";

interface Region {
  id: string;
  role?: string | null;
  order: number[];
  widgets: { view: Record<string, unknown> }[];
}

const STATE = JSON.parse(
  await readFile(new URL("fixtures/dashboard-state.json", import.meta.url), "utf8"),
) as { time: string; regions: Region[] };

const FONTS = Promise.all([
  fontFace("level-up", "exo-2-500.woff2", "t-body"),
  fontFace("level-up", "chakra-petch-700.woff2", "t-display"),
]).then(
  (faces) =>
    faces.join("") +
    ':root{--lanstage-font-body:"t-body";--lanstage-font-heading:"t-display";--lanstage-font-display:"t-display"}',
);

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const NEXT = 0;
const HIGHLIGHT = 1;

/**
 * The parts of countdown `index` of the fixture's hero that leave its box or reach under its turn
 * bar, drawn in the hero or in the rail's box with role `role`. The other box shows the run of
 * show: a screen shows one countdown at a time (D11). Two turns, as a pool box has.
 */
async function outOf(index: number, box: "hero" | "rail", role?: string | null): Promise<string[]> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(STATE);
  const hero = state.regions.find((r) => r.id === "hero");
  const rail = state.regions.find((r) => r.id === "rail");
  const countdown = hero?.widgets.at(index);
  const agenda = rail?.widgets.at(0);
  if (!hero || !rail || !countdown || !agenda) throw new Error("the fixture has no hero or rail");
  const [shows, other] = box === "hero" ? [hero, rail] : [rail, hero];
  shows.widgets = [countdown];
  shows.order = [0, 0];
  other.widgets = [agenda];
  other.order = [0];
  if (role !== undefined) shows.role = role;
  const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), await FONTS);
  await draw(page, state);
  await page.waitForTimeout(500);
  await tick(page, 0);
  const out = await page.$eval(`.lanstage-region--${box}`, (region) => {
    const card = region.querySelector(":scope > .lanstage-widget--countdown");
    if (card === null) return ["no countdown"];
    const r = card.getBoundingClientRect();
    const bar = region.querySelector(":scope > .lanstage-rotation")?.getBoundingClientRect().top;
    const bottom = Math.min(r.bottom, bar ?? Infinity) + 1;
    return [...card.children]
      .map((el) => [el.className, el.getBoundingClientRect()] as const)
      .filter(([, p]) => p.height > 0 && (p.top < r.top - 1 || p.bottom > bottom))
      .map(([name]) => name);
  });
  await page.close();
  return out;
}

describe.skipIf(browser === undefined)("the Dashboard's countdowns", { timeout: 60_000 }, () => {
  it("draws tonight's highlight and the next item's whole in the hero", async () => {
    expect(STATE.regions.find((r) => r.id === "hero")?.widgets.at(HIGHLIGHT)?.view.highlight).toBe(
      true,
    );
    expect(await outOf(NEXT, "hero")).toEqual([]);
    expect(await outOf(HIGHLIGHT, "hero")).toEqual([]);
  });

  it("draws them whole in the rail and in a box of no role", async () => {
    for (const role of ["rail", null]) {
      expect(await outOf(NEXT, "rail", role)).toEqual([]);
      expect(await outOf(HIGHLIGHT, "rail", role)).toEqual([]);
    }
  });

  // The review of #1088: the card of the rail's Next is the day's first row once the hero counts
  // down to the next item, and past midnight it carries the weekday. The card's grid had no `day`
  // area, so the weekday drew in a column of its own past the card's title.
  it("draws the weekday inside the card above its time when the card is past midnight", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const state = structuredClone(STATE);
    const hero = state.regions.find((r) => r.id === "hero");
    const rail = state.regions.find((r) => r.id === "rail");
    const agenda = rail?.widgets.at(0)?.view;
    const countdown = hero?.widgets.at(NEXT);
    if (!hero || !rail || !agenda || !countdown) throw new Error("the fixture has no hero or rail");
    hero.widgets = [countdown];
    hero.order = [0];
    const items = (agenda.items as Record<string, unknown>[]).filter((i) => i.state !== "now");
    const later = (agenda.later as Record<string, unknown>[]).map((r, i) => ({
      ...r,
      starts_at: `2026-12-02T2${String(2 + i)}:30:00Z`, // 00:30 and 01:30 on Thursday in Helsinki
    }));
    const hours = { items: [], empty: false, page: "Hours", pages: [{ state: "off" }, { state: "on" }] }; // prettier-ignore
    rail.widgets = [{ ...rail.widgets[0], view: { ...agenda, items, later, heading: "Run of show", page: "Next", pages: [{ state: "on" }, { state: "off" }], hours } }]; // prettier-ignore
    const now = Date.parse(state.time);
    const page = await screenPage(browser, code, [1920, 1080], now, await FONTS);
    await draw(page, state);
    await tick(page, ((22_000 - (now % 22_000)) % 22_000) + 500); // the Next page (run-of-show.ts)
    const got = await page.$eval(".lanstage-region--rail", (region) => {
      const day = region.querySelector<HTMLElement>(".lanstage-widget__day");
      const card = day?.parentElement;
      const starts = card?.querySelector(":scope > .lanstage-widget__starts");
      if (!day || !card || !starts) return null;
      const [d, c, s] = [day, card, starts].map((el) => el.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect]; // prettier-ignore
      return {
        text: day.textContent,
        first: card === card.parentElement?.firstElementChild,
        inside: d.left >= c.left - 1 && d.right <= c.right + 1 && d.top >= c.top - 1,
        above: d.bottom <= s.top + 1,
      };
    });
    await page.close();
    expect(got).toEqual({ text: "Thursday", first: true, inside: true, above: true });
  });
});
