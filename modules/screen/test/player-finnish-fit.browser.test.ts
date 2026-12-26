/// <reference lib="dom" />
/**
 * Long Finnish words obey the never-cut rule (#1606; E14 A of docs/briefs/step-14-hardening.md):
 * the widgets that carry the most of the platform's own words, said in Finnish (the player's
 * template words by the state's `tenant.language`, the server's texts from the catalog), in every
 * box they land in and in all eight presets, judged by the screen shots' checks: nothing cut,
 * small or faint, and nothing out of its box.
 */
import { afterAll, describe, expect, it } from "vitest";
import { BOXES, VIEWS, entry, inBox, measure, start, stop } from "./box-fill-kit.js";
import type { Box, Holds, State } from "./box-fill-kit.js";
import { presetCss } from "./player-browser.js";
import { collectSamples, judgePage } from "./stack/readability.mjs";
import { words } from "../src/compose/words.js";

const browser = await start();
afterAll(stop);

const fi = words("fi");
const THEMES = ["default", "daylight", "cozy-lan", "esports", "level-up", "synthwave", "arcade", "terminal"]; // prettier-ignore
const BOX_LIST: Box[] = ["Pulse hero", "Pulse rail", "Dashboard hero", "Dashboard box"];

/** The food box as compose says it in Finnish (src/compose/food.ts). */
const food = (): Holds => ({
  entry: entry("food_status", {
    ...(VIEWS.food() as { view: Record<string, unknown> }).view,
    title: fi("food.title"),
    big_label: fi("food.lead.closes"),
    big_text: "18.11",
    countdown_label: fi("food.lead.closes_in"),
    orders: [
      {
        state: "open",
        seq: 1,
        pizzeria_name: "Demo Pizzeria",
        status_text: fi("food.status.open", { time: "18.11", n: 9 }),
        detail_text: fi("food.pizzas", { n: 9 }),
      },
    ],
    join: { url: "https://demo.example/pizza/orders/o1", label: fi("food.join"), image_url: null },
  }),
});

const VIEWS_FI: Record<string, () => Holds> = {
  countdown: () => ({ entry: VIEWS.countdown() }),
  food,
  stats: () => ({ entry: VIEWS.stats() }),
  hot_game: () => ({ entry: VIEWS.hot_game() }),
};

const inFinnish = (state: State): void => {
  (state as { tenant?: Record<string, unknown> }).tenant = {
    ...((state as { tenant?: Record<string, unknown> }).tenant ?? {}),
    language: "fi",
  };
};

describe.skipIf(browser === undefined)("the screens in Finnish", { timeout: 300_000 }, () => {
  it.each(THEMES)("never cut a Finnish word in %s", async (theme) => {
    const css = await presetCss(theme);
    const found: string[] = [];
    for (const [name, holds] of Object.entries(VIEWS_FI))
      for (const box of BOX_LIST) {
        const f = await inBox(
          box,
          holds(),
          async (page) => ({
            lang: await page.evaluate(() => document.documentElement.lang),
            ...(await measure(page, BOXES[box].id)),
            problems: judgePage(await page.evaluate(collectSamples)),
          }),
          css,
          inFinnish,
        );
        expect(f.lang, "the player speaks the state's language").toBe("fi");
        if (!f.whole) found.push(`${name} in ${box}: runs out of its box`);
        for (const p of f.problems) found.push(`${name} in ${box}: ${p}`);
      }
    expect(found).toEqual([]);
  });
});
