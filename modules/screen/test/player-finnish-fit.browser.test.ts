/// <reference lib="dom" />
/**
 * Long Finnish words obey the never-cut rule (#1606; E14 A of docs/briefs/step-14-hardening.md):
 * the widgets that carry the most of the platform's own words, said in Finnish (the player's
 * template words by the state's `tenant.language`, the server's texts from the catalog), in every
 * box they land in and in all eight presets, judged by the screen shots' checks: nothing cut,
 * small or faint, and nothing out of its box.
 */
import { readdir } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import {
  BOXES,
  VIEWS,
  claim,
  entry,
  inBox,
  measure,
  poolEntry,
  start,
  stop,
} from "./box-fill-kit.js";
import type { Box, Holds, State } from "./box-fill-kit.js";
import { presetCss, synthwaveCss } from "./player-browser.js";
import { collectSamples, judgePage } from "./stack/readability.mjs";
import { words } from "../src/compose/words.js";

const browser = await start();
afterAll(stop);

const fi = words("fi");
const THEMES = ["default", "daylight", "cozy-lan", "esports", "level-up", "synthwave", "arcade", "terminal"]; // prettier-ignore
const BOX_LIST: Box[] = ["Pulse hero", "Pulse rail", "Dashboard hero", "Dashboard box"];

/** A preset as a screen gets it: its colours and its own CSS; Synthwave with its display face too. */
async function lookOf(theme: string): Promise<string> {
  if (theme === "synthwave") return synthwaveCss();
  // The default look's own face, the browser's system-ui, as the stack's shots draw it: wider than
  // the face the other presets are pinned to.
  if (theme === "default")
    return (await presetCss(theme)) + ":root{--lanstage-font-body:system-ui,sans-serif;--lanstage-font-heading:system-ui,sans-serif;--lanstage-font-display:system-ui,sans-serif}"; // prettier-ignore
  const dir = new URL(`../../../events/demo/themes/${theme}/css/`, import.meta.url);
  const files = await readdir(dir).catch(() => [] as string[]);
  return presetCss(theme, files.filter((f) => f.endsWith(".css")).sort());
}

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
  // Right now as the Dashboard's sample hands it (test/stack/handed.mjs): a rush under the online
  // count, and the peaks' times as a Finnish event says them.
  stats_rush: () => {
    const { view } = VIEWS.stats() as { view: Record<string, Record<string, unknown>> };
    return {
      entry: entry("stats", {
        ...view,
        rush: { by: 12, minutes: 10, text: fi("stats.rush", { by: 12, minutes: 10 }) },
        online_peak: { ...view.online_peak, time_text: "01.30" },
        in_voice_peak: { ...view.in_voice_peak, time_text: "23.00" },
      }),
    };
  },
  top_games: () => ({ entry: poolEntry("top_games", 5) }),
  hot_game: () => ({ entry: VIEWS.hot_game() }),
};

/** Whether a heading's words and the text beside it on its line (top games' window) overlap. */
function headingCrowded(): boolean {
  const ink = (selector: string) => {
    const el = document.querySelector(selector);
    if (el === null) return null;
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect();
  };
  const a = ink(".lanstage-widget__title");
  const b = ink(".lanstage-widget__subtitle");
  if (a === null || b === null || a.width === 0 || b.width === 0) return false;
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

const inFinnish = (state: State): void => {
  (state as { tenant?: Record<string, unknown> }).tenant = {
    ...((state as { tenant?: Record<string, unknown> }).tenant ?? {}),
    language: "fi",
  };
};

describe.skipIf(browser === undefined)("the screens in Finnish", { timeout: 300_000 }, () => {
  it.each(THEMES)("never cut a Finnish word in %s", async (theme) => {
    const css = await lookOf(theme);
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
            crowded: await page.evaluate(headingCrowded),
          }),
          css,
          inFinnish,
        );
        expect(f.lang, "the player speaks the state's language").toBe("fi");
        if (f.crowded) found.push(`${name} in ${box}: its heading runs into the text beside it`);
        if (!f.whole) found.push(`${name} in ${box}: runs out of its box`);
        for (const p of f.problems) found.push(`${name} in ${box}: ${p}`);
      }
    expect(found).toEqual([]);
  });

  // A face wider than the one pinned here (CI's system-ui, a hall PC's): the heading's letters
  // spaced out stand in for it, so "Suosituimmat pelit" leaves no room for "viimeiset 96 h" on its line.
  it("drops Top games' window under its heading when the heading leaves it no room", async () => {
    const css = await lookOf("default");
    const wide = `${css}.lanstage-widget--top_games>.lanstage-widget__title{letter-spacing:0.9em}`;
    // The Pulse hero has room beside its heading in any face; a rail with the wide heading has none.
    for (const [box, look, under] of [
      ["Pulse hero", css, false],
      ["Pulse rail", wide, true],
    ] as const) {
      const f = await inBox(
        box,
        { entry: poolEntry("top_games", 5) },
        async (page) => ({
          crowded: await page.evaluate(headingCrowded),
          under: await page.evaluate(() => document.querySelector<HTMLElement>(".lanstage-widget--top_games")?.dataset.windowLine !== undefined), // prettier-ignore
          problems: judgePage(await page.evaluate(collectSamples)),
        }),
        look,
        inFinnish,
      );
      expect(f, under ? "a wide heading in a rail" : "the hero").toEqual({ crowded: false, under, problems: [] }); // prettier-ignore
    }
  });

  // The hot game's chip, "Suosittu juuri nyt", in a face wider than the one pinned here (CI's
  // system-ui cut it in Pulse's rail and Dashboard's box): its letters spaced out stand in for it.
  it.each(THEMES)(
    "wraps the hot game's chip, never cuts it, in a wide face in %s",
    async (theme) => {
      const wide = `${await lookOf(theme)}.lanstage-widget__hot-chip{letter-spacing:0.6em}`;
      const found: string[] = [];
      for (const size of [
        [1920, 1080],
        [2560, 1440],
      ] as [number, number][])
        for (const box of ["Pulse rail", "Dashboard box"] as Box[]) {
          const f = await inBox(
            box,
            { entry: VIEWS.hot_game() },
            async (page) => ({
              ...(await measure(page, BOXES[box].id)),
              problems: judgePage(await page.evaluate(collectSamples)),
            }),
            wide,
            inFinnish,
            size,
          );
          const at = `${box} at ${size.join(" × ")}`;
          if (!f.whole) found.push(`${at}: runs out of its box`);
          for (const p of f.problems) found.push(`${at}: ${p}`);
        }
      expect(found).toEqual([]);
    },
  );

  // One long compound word, as Finnish writes them (the demo event's crew message in Finnish,
  // scripts/demo-screenshots-finnish-event.mjs): wider than a rail card in a wide display font.
  it.each(THEMES)("steps a long Finnish word down inside a rail card in %s", async (theme) => {
    const css = await lookOf(theme);
    const card = claim("rail", "announcement", { title: "Palkintoarvonta lavalla", body: "Ota arpasi mukaan", level: "info" }); // prettier-ignore
    const found: string[] = [];
    for (const box of ["Pulse rail", "Dashboard box"] as Box[]) {
      const f = await inBox(
        box,
        { claim: card },
        async (page) => ({
          ...(await measure(page, BOXES[box].id)),
          problems: judgePage(await page.evaluate(collectSamples)),
        }),
        css,
        inFinnish,
      );
      if (!f.whole) found.push(`${box}: runs out of its box`);
      for (const p of f.problems) found.push(`${box}: ${p}`);
    }
    expect(found).toEqual([]);
  });
});
