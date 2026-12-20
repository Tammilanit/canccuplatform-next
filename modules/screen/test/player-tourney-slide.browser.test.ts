/// <reference lib="dom" />
/**
 * The standings frame's rows slide from the old order to the new (#1090, r3-08s4), in Chromium,
 * where the rows have real places: as the frame comes on, each moved row starts on its row in the
 * old order and comes to rest on its own (a move across the columns: player-tourney-reveal.test.ts);
 * at the `none` motion level the rows sit in the new order. The frame is the CI shot's own
 * (pvb-reveal.mjs) on the Pulse.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { bundle, draw, launch, screenPage, synthwaveCss } from "./player-browser.js";
import { PVB_REVEAL } from "./stack/pvb-reveal.mjs";

interface State {
  time: string;
  display: Record<string, unknown>;
  regions: unknown[];
}
const PULSE = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    landscape: State;
  }
).landscape;
const HAND = PVB_REVEAL["pvb-tourney-r3-08s4-reveal-standings"]?.[1] ?? ((s: State) => s);

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

async function open(level: string): Promise<Page> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = HAND({ ...structuredClone(PULSE), time: new Date().toISOString() });
  state.display = { ...state.display, motion_level: level };
  const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), await synthwaveCss()); // prettier-ignore
  await draw(page, state);
  return page;
}

/** Each standings row's place: where its animations start, where they end, and its old row. */
const places = (page: Page) =>
  page.$$eval(".lanstage-is-on .lanstage-widget__tr-board .lanstage-widget__tr-row", (rows) => {
    const at = (r: Element) => {
      const b = r.getBoundingClientRect();
      return { x: Math.round(b.left), y: Math.round(b.top) };
    };
    const slides = (r: Element) => r.getAnimations().filter((a) => (a as CSSAnimation).animationName === "lanstage-tr-slide"); // prettier-ignore
    // The page's entrances over (a region's, the frame's), then the rows' own at their start.
    const ended = document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity); // prettier-ignore
    for (const a of ended) a.finish();
    const end = rows.map(at);
    for (const a of rows.flatMap((r) => r.getAnimations())) {
      a.pause();
      a.currentTime = 0;
    }
    const start = rows.map(at);
    const from = rows.map(
      (r) => /tr-row--from-(\d+|below)/.exec(r.getAttribute("class") ?? "")?.[1] ?? null,
    );
    return rows.map((r, i) => ({ start: start[i], end: end[i], from: from[i], slides: slides(r).length })); // prettier-ignore
  });

describe.skipIf(browser === undefined)("the standings frame's slide", () => {
  it("starts each moved row on its row in the old order", async () => {
    const page = await open("lively");
    try {
      const rows = await places(page);
      const moved = rows.flatMap((r) => (r.from === null || r.from === "below" ? [] : [r]));
      // r3-08s4: Nova and Player Five swap, Pike and Juno too, and four rows in the second column.
      expect(moved.length).toBe(8);
      for (const r of moved) {
        expect(r.slides).toBe(1);
        const old = rows[Number(r.from)]?.end;
        expect(Math.abs((r.start?.x ?? 0) - (old?.x ?? 0)), JSON.stringify(r)).toBeLessThanOrEqual(1); // prettier-ignore
        expect(Math.abs((r.start?.y ?? 0) - (old?.y ?? 0)), JSON.stringify(r)).toBeLessThanOrEqual(1); // prettier-ignore
      }
      // The rows that keep theirs do not slide.
      expect(rows.filter((r) => r.from === null).every((r) => r.slides === 0)).toBe(true);
    } finally {
      await page.close();
    }
  });

  it("sits the rows in the new order at the `none` level", async () => {
    const page = await open("none");
    try {
      const rows = await places(page);
      expect(rows.length).toBe(16);
      expect(rows.every((r) => r.slides === 0 && r.start?.x === r.end?.x && r.start?.y === r.end?.y)).toBe(true); // prettier-ignore
    } finally {
      await page.close();
    }
  });
});
