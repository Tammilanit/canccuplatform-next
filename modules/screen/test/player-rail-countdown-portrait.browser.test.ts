/// <reference lib="dom" />
/**
 * A long countdown label in Portrait's rail (#1327): the rail is short, so the headline must fit
 * it without pushing the progress bar out of the card or cutting a line of its own text.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { collectSamples } from "./stack/readability.mjs";
import { bundle, draw, fontFace, launch, screenPage, tick } from "./player-browser.js";

interface Region {
  id: string;
  widgets: { widget: string; view: Record<string, unknown> }[];
  order: number[];
  rotation: string;
}
const STATE = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    portrait: { time: string; regions: Region[] };
  }
).portrait;
const FONT = fontFace("level-up", "exo-2-500.woff2", "t-body").then(
  (face) =>
    `${face}:root{--lanstage-font-body:"t-body";--lanstage-font-heading:"t-body";--lanstage-font-display:"t-body"}`,
);

const browser = await launch();
afterAll(async () => {
  await browser?.close();
});

describe.skipIf(browser === undefined)("Portrait's rail countdown", { timeout: 60_000 }, () => {
  it("keeps a long label and its bar inside the card", async () => {
    if (browser === undefined) return;
    const state = structuredClone(STATE);
    const rail = state.regions.find((r) => r.id === "rail") as Region;
    const hero = state.regions.find((r) => r.id === "hero") as Region;
    const countdown = rail.widgets.find((w) => w.widget === "countdown");
    if (countdown === undefined) throw new Error("no rail countdown in the fixture");
    countdown.view = {
      ...countdown.view,
      label:
        "Tournament check-in for the Demo Game Cup semis closes soon at the stage desk by the main entrance of the hall",
    };
    Object.assign(rail, { widgets: [countdown], order: [0], rotation: "sequence" });
    hero.widgets = hero.widgets.filter((w) => w.widget !== "countdown");
    hero.order = hero.widgets.map((_, i) => i);
    const page = await screenPage(
      browser,
      await bundle(),
      [1080, 1920],
      Date.parse(state.time),
      await FONT,
    );
    try {
      await draw(page, state);
      await page.waitForTimeout(800);
      await tick(page, 0);
      await tick(page, 0);
      const out = await page.$eval(".lanstage-region--rail > .lanstage-widget--countdown", (w) => {
        const card = w.getBoundingClientRect();
        const outside = [...w.querySelectorAll("*")]
          .filter((el) => el.checkVisibility() && el.getBoundingClientRect().height > 0)
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.top < card.top - 1 || r.bottom > card.bottom + 1;
          })
          .map((el) => el.className);
        return { outside };
      });
      const { samples } = await page.evaluate(collectSamples);
      expect(out.outside).toEqual([]);
      expect(samples.filter((s) => s.clipped).map((s) => s.text)).toEqual([]);
    } finally {
      await page.close();
    }
  });
});
