/// <reference lib="dom" />
/**
 * A box redrawn in place ends as a fresh draw of the same data (#1148): every after-draw pass
 * marks the box it fitted (rows fit and its "Other games" count, rows grow, the cascade's key and
 * page, the header chips and the centre line), and a mark kept from the last data held the box
 * in the last data's fit (#1136: rows grow, PR #1008; the header's centre line, PR #1112). In
 * Chromium, where the passes measure: one page draws the first data and then the second over it,
 * in place; another draws the second at once. Every box, its marks, classes and styles and those
 * of all it holds, must be the same on both.
 */
import { readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, plainCss, screenPage, tick } from "./player-browser.js";

type Json = Record<string, unknown>;
interface State extends Json {
  time: string;
  regions: { id: string; order: number[]; widgets: Json[] }[];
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

const entry = (widget: string, view: Json): Json => ({
  widget,
  template: null,
  embed: null,
  dwell_seconds: 45,
  stale_after_seconds: null,
  view: { qr: null, stale: false, empty: false, ...view },
});

const NAMES = ["Nova", "Kestrel", "Juno", "Pike", "Vega", "Orion", "Lyra", "Talon", "Ember"];

/** `n` games now played, `others` playing the rest: the rows fit folds what its box cannot hold. */
const playing = (n: number, prefix: string, others: number): Json =>
  entry("now_playing", {
    available: true,
    games: Array.from({ length: n }, (_, i) => ({
      game_id: `g_${String(i)}`,
      name: `${prefix} ${String(i + 1)}`,
      players: 30 - i,
    })),
    others: { players: others },
  });

/** Top games of `names`: one or two grow into their box, while their names stay whole. */
const top = (names: string[]): Json =>
  entry("top_games", {
    window_hours: 96,
    games: names.map((name, i) => ({
      game_id: `g_${String(i)}`,
      name,
      rank: i + 1,
      hours: 100 - i * 5,
      level: 10 - i,
      move: "flat",
    })),
  });

/** A leaderboard the cascade pages: `n` players, named from `shift` on. */
const board = (n: number, shift: number): Json =>
  entry("leaderboard", {
    title: "Cup standings",
    rows: Array.from({ length: n }, (_, i) => ({
      rank: String(i + 1),
      name: `${NAMES[(i + shift) % NAMES.length] ?? "Nova"}${String(i + shift)}`,
      points: String(100 - i),
    })),
  });

const chip = (look: number): Json => ({
  kind: "food",
  label: "Food",
  text: "Order closes",
  time: "20:00",
  detail: null,
  at: `2026-03-14T20:00:0${String(look)}Z`,
});

/** The Pulse with a box for each pass that marks one: `look` picks the first or second data. */
function pulse(look: 1 | 2): State {
  const state = structuredClone(PULSE);
  // No motion: a sweep queued on new data is a passing effect, not the box's fit.
  state.display = { ...(state.display as Json), motion: "none", motion_level: "calm" };
  const set = (id: string, widget: Json) => {
    const region = state.regions.find((r) => r.id === id);
    if (region === undefined) throw new Error(`the fixture has no ${id}`);
    region.order = [0];
    region.widgets = [widget];
  };
  // A name too long to grow first, short ones then: the rows grow only if the last fit is gone.
  const LONG = "An Exceptionally Long Demo Game Name That Takes Far More Than Two Lines".repeat(3);
  set("hero", look === 1 ? top([LONG, `${LONG} II`]) : top(["Demo Game 1", "Demo Game 2"]));
  set("rail", look === 1 ? playing(12, "Demo Game", 40) : playing(12, "Another Game", 7));
  set("venue_rail", board(60, look === 1 ? 0 : 5));
  for (const r of state.regions)
    for (const w of r.widgets as { widget: string; view: Json }[]) {
      // The logo draws the same in both: only data it does not show is new (the centre line).
      if (w.widget === "logo") w.view = { ...w.view, zone_name: "Main hall", seq: look };
      // The chips draw the same too: the header's items lose their places on the centre line.
      if (w.widget === "clock") w.view = { ...w.view, chips: [chip(look)] };
    }
  return state;
}

/** Every box's widget and all it holds: tag, classes, marks and styles, in document order. */
function boxes(page: Page): Promise<Record<string, string[]>> {
  return page.evaluate(() => {
    const out: Record<string, string[]> = {};
    for (const w of document.querySelectorAll<HTMLElement>(".canccu-region > .canccu-widget")) {
      const id = [...(w.parentElement?.classList ?? [])].find((c) => c.startsWith("canccu-region--")); // prettier-ignore
      const els = [w, ...w.querySelectorAll("*")];
      out[id ?? "?"] = els.map((el) => {
        const attrs = [...el.attributes]
          .map((a) => `${a.name}=${a.value}`)
          .sort()
          .join(" ");
        return `${el.tagName.toLowerCase()} ${attrs}`;
      });
    }
    return out;
  });
}

/** Lets the fades and entrances end and a tick fit what they leave, as a live screen's next second does. */
async function settle(page: Page): Promise<void> {
  await page.waitForTimeout(600);
  await page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished),
    ),
  );
  await tick(page, 0);
}

describe.skipIf(browser === undefined)("a redraw in place", { timeout: 60_000 }, () => {
  it("ends every box as a fresh draw of the same data", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const css = await plainCss();
    const now = Date.parse(PULSE.time);
    const redrawn = await screenPage(browser, code, [1920, 1080], now, css);
    const fresh = await screenPage(browser, code, [1920, 1080], now, css);
    try {
      await draw(redrawn, pulse(1));
      await settle(redrawn);
      const first = await boxes(redrawn);
      await draw(redrawn, pulse(2));
      await settle(redrawn);
      await draw(fresh, pulse(2));
      await settle(fresh);
      const want = await boxes(fresh);
      // Each pass marked its box in the first data, so a mark kept from it would show here.
      const marks = Object.values(first).flat().join(" ");
      for (const mark of [
        "data-rows-fit",
        "data-others",
        "data-rows-grow",
        "data-fit-key",
        "data-chips-key",
        "data-line-fit",
      ])
        // prettier-ignore
        expect(marks, mark).toContain(`${mark}=`);
      expect(await boxes(redrawn)).toEqual(want);
    } finally {
      await redrawn.close();
      await fresh.close();
    }
  });
});
