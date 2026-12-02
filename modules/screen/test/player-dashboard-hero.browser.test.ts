/// <reference lib="dom" />
/**
 * The Dashboard's hero keeps its content above its turn bar (#918), now for every countdown the
 * zone's pool gives it (#923): tonight's highlight, which only the Pulse's hero played before, and
 * the next item's; and the boxes beside it, which never played one, draw it whole. In Chromium,
 * where the heights are real; the state is the demo stack's Dashboard, trimmed to the hero and the
 * rail whose run of show adds the place and the delay.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, screenPage, tick } from "./player-browser.js";

const STATE = JSON.parse(
  await readFile(new URL("fixtures/dashboard-state.json", import.meta.url), "utf8"),
) as {
  time: string;
  regions: { id: string; order: number[]; widgets: { view: Record<string, unknown> }[] }[];
};

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** What of the hero's card runs past its turn bar, with the hero on entry `index` two turns running. */
async function pastTheBar(index: number): Promise<string[]> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(STATE);
  const hero = state.regions.find((r) => r.id === "hero");
  if (hero === undefined) throw new Error("the fixture has no hero");
  // Two turns, so the turn bar is drawn.
  hero.order = [index, index];
  const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time));
  await draw(page, state);
  await page.waitForTimeout(500);
  await tick(page, 0);
  const out = await page.evaluate(() => {
    const region = document.querySelector(".canccu-region--hero");
    const card = region?.querySelector(":scope > .canccu-widget.canccu-is-active");
    const bar = region?.querySelector(":scope > .canccu-rotation");
    if (!card || !bar) return ["no card or no bar"];
    const top = bar.getBoundingClientRect().top;
    return [...card.children]
      .filter((el) => el.getBoundingClientRect().height > 0)
      .filter((el) => el.getBoundingClientRect().bottom > top + 1)
      .map((el) => el.className);
  });
  await page.close();
  return out;
}

describe.skipIf(browser === undefined)("the Dashboard's countdowns", { timeout: 60_000 }, () => {
  it("draws the next item's countdown above its turn bar", async () => {
    expect(STATE.regions.find((r) => r.id === "hero")?.widgets[0]?.view.highlight).toBeUndefined();
    expect(await pastTheBar(0)).toEqual([]);
  });

  it("draws tonight's highlight above its turn bar", async () => {
    expect(STATE.regions.find((r) => r.id === "hero")?.widgets[1]?.view.highlight).toBe(true);
    expect(await pastTheBar(1)).toEqual([]);
  });

  it("draws tonight's highlight whole in the rail and in a box of no role", async () => {
    expect(await outOfABox("rail")).toEqual([]);
    expect(await outOfABox(null)).toEqual([]);
  });
});

/**
 * What of tonight's highlight leaves its box, drawn in the rail's box (the hero's size) with the
 * rail's role or with none, as Right now has.
 */
async function outOfABox(role: string | null): Promise<string[]> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(STATE);
  const hero = state.regions.find((r) => r.id === "hero");
  const rail = state.regions.find((r) => r.id === "rail");
  const highlight = hero?.widgets[1];
  if (rail === undefined || highlight === undefined) throw new Error("the fixture has no rail");
  // The hero on the run of show: the screen shows one countdown at a time (D11).
  const agenda = rail.widgets[0];
  if (hero === undefined || agenda === undefined) throw new Error("the fixture has no run of show");
  hero.widgets = [agenda];
  hero.order = [0];
  rail.widgets = [highlight];
  rail.order = [0];
  (rail as { role?: string | null }).role = role;
  const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time));
  await draw(page, state);
  await page.waitForTimeout(500);
  await tick(page, 0);
  const out = await page.evaluate(() => {
    const card = document.querySelector(".canccu-region--rail > .canccu-widget--countdown");
    if (!card) return ["no card"];
    const box = card.getBoundingClientRect();
    return [...card.children]
      .map((el) => [el.className, el.getBoundingClientRect()] as const)
      .filter(([, r]) => r.height > 0 && (r.top < box.top - 1 || r.bottom > box.bottom + 1))
      .map(([name]) => name);
  });
  await page.close();
  return out;
}
