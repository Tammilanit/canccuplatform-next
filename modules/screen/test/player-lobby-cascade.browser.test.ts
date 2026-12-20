/// <reference lib="dom" />
/**
 * The cascade in the tournament lobby's "Still missing" panel (#1088, the review's finding 1; the
 * lead's frame r2-01-rules-b): with 60 and 90 names, in Synthwave at 1920 × 1080 as the pvb shots
 * draw it, no name is cut on any page but the 32-character nick, which alone ends in "…". The
 * columns once came out so narrow that every name read "N…".
 */
import { afterAll, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { bundle, draw, launch, screenPage, synthwaveCss, tick } from "./player-browser.js";
import { LOBBY_NICKS, lobbyMissing, withTourney } from "./stack/handed-tourney.mjs";

interface State {
  time: string;
  regions: {
    role?: string | null;
    area: { column: number; row: number; columns: number; rows: number };
    claim: unknown;
    widgets: { widget: string; view?: unknown }[];
  }[];
}

const PULSE = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    landscape: State;
  }
).landscape;
const LONG = LOBBY_NICKS.at(-1) ?? "";
const PANEL = ".lanstage-region--_full .lanstage-widget__tourney-panel";

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** The panel's shown page: its names drawn shorter than their text, and the pages in all. */
const shown = (page: Page) =>
  page.$eval(PANEL, (panel) => ({
    pages: Number((panel as HTMLElement).dataset.fitPages ?? 0),
    names: [...panel.querySelectorAll<HTMLElement>(".lanstage-widget__name")].filter(
      (n) => n.getClientRects().length > 0,
    ).length,
    cut: [...panel.querySelectorAll<HTMLElement>(".lanstage-widget__name")]
      .filter((n) => n.getClientRects().length > 0 && n.scrollWidth > n.clientWidth + 1)
      .map((n) => n.textContent),
  }));

describe.skipIf(browser === undefined)("the lobby's Still missing panel", () => {
  it.each([60, 90])("%i names: none cut on any page but the 32-character nick", async (n) => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    // The stack's hands date the phase from now: the page's clock is now too.
    const state = withTourney(
      "tourney-lobby",
      lobbyMissing(n),
      "lobby",
    )({
      ...structuredClone(PULSE),
      time: new Date().toISOString(),
    });
    const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), await synthwaveCss()); // prettier-ignore
    try {
      await draw(page, state);
      await page.waitForTimeout(800);
      await tick(page, 0);
      await page.waitForSelector(`${PANEL}[data-fit-stage]:not([data-fit-stage="measure"])`);
      const first = await shown(page);
      const cut = [...first.cut];
      for (let p = 1; p < first.pages; p++) {
        await tick(page, 8000);
        cut.push(...(await shown(page)).cut);
      }
      expect(first.names, "names on the first page").toBeGreaterThan(0);
      // The nick is the 25th name: on the first page or the next.
      expect(cut).toEqual([LONG]);
    } finally {
      await page.close();
    }
  });
});
