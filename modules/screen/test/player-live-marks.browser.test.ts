/// <reference lib="dom" />
/**
 * The marks on the live numbers (#1497, L6 B; mockup 08) in Chromium: BUSY on its voice room's
 * row and "+12 in 10 min" under Right now's online count, in place of its peak, in words (never
 * colour alone), readable across a hall (at least 2.5 % of the screen's short side, the
 * readability rule), inside their box and at most one mark in a box, in the rail and in the hero.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, entrancesDone, launch, screenPage, tick } from "./player-browser.js";

const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as {
  landscape: State;
  portrait: State;
};
type State = { time: string; regions: { id: string; area: unknown; order: number[]; widgets: unknown[] }[] }; // prettier-ignore
/** The 9:16 Six boxes' Right now (layouts-living.ts, dashboard_portrait): half the width, 3 rows of 16. */
const SIX_RIGHT_NOW = { column: 4, row: 10, columns: 3, rows: 3 };

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const rush = { by: 12, minutes: 10, text: "+12 in 10 min" };
const STATS = { online: 243, in_voice: 66, online_peak: { count: 248, at: "x", time_text: "18:40" }, rush }; // prettier-ignore
const VOICE = { rooms: [{ name: "Squad 2", member_count: 9, busy: true }, { name: "Lounge", member_count: 7 }, { name: "Racing", member_count: 6 }] }; // prettier-ignore

/** Each box as its type, view, the region that draws it, the mark's words and what it marks. */
const CASES: [string, Record<string, unknown>, string, string, string][] = [
  ["stats", STATS, "rail", "+12 in 10 min", ".lanstage-widget__stat"],
  ["stats", STATS, "hero", "+12 in 10 min", ".lanstage-widget__stat"],
  ["voice_rooms", VOICE, "rail", "BUSY", ".lanstage-widget__row"],
  ["voice_rooms", VOICE, "hero", "BUSY", ".lanstage-widget__row"],
];

async function measure(
  type: string,
  view: Record<string, unknown>,
  region: string,
  holder: string,
  portrait = false,
) {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(portrait ? STATES.portrait : STATES.landscape);
  const box = state.regions.find((r) => r.id === region);
  if (box === undefined) throw new Error(`the fixture has no ${region}`);
  if (portrait) box.area = SIX_RIGHT_NOW;
  box.order = [0];
  box.widgets = [{ widget: type, template: null, embed: null, dwell_seconds: 45, view: { qr: null, empty: false, ...view } }]; // prettier-ignore
  const size: [number, number] = portrait ? [1080, 1920] : [1920, 1080];
  const page = await screenPage(browser, code, size, Date.parse(state.time), "");
  try {
    await draw(page, state);
    await tick(page, 0);
    await entrancesDone(page);
    return await page.$eval(
      `.lanstage-region--${region} .lanstage-widget--${type}`,
      (el, holder) => {
        const marks = [...el.querySelectorAll(".lanstage-widget__live-mark")];
        const mark = marks[0];
        const peak = el.querySelector(`${holder} .lanstage-widget__peak`);
        const peakShown = peak !== null && peak.getBoundingClientRect().height > 0;
        if (mark === undefined) return { count: 0, peakShown };
        const b = el.getBoundingClientRect();
        const a = mark.getBoundingClientRect();
        const style = getComputedStyle(mark);
        return {
          count: marks.length,
          text: mark.textContent.trim(),
          size: parseFloat(style.fontSize),
          shown: style.display !== "none" && style.visibility !== "hidden" && a.width > 0,
          inside: a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom,
          lines: Math.round(a.height / parseFloat(style.lineHeight)),
          // The row or stat it marks: the first one, the busiest room, the online count.
          first: mark.closest(holder) === el.querySelector(holder),
          peakShown,
        };
      },
      holder,
    );
  } finally {
    await page.close();
  }
}

describe.skipIf(browser === undefined)("the live marks in Chromium", () => {
  for (const [type, view, region, words, holder] of CASES) {
    it(`draws ${type}'s mark in the ${region}: its words, readable, inside the box, once`, async () => {
      const m = await measure(type, view, region, holder);
      expect(m).toMatchObject({ count: 1, text: words, shown: true, inside: true, first: true });
      expect(m.size).toBeGreaterThanOrEqual(27);
    });
  }

  // The rush takes the peak's line: a fourth line under the online count ran out of Portrait's
  // boxes (the guard's 1080 × 1920 shapes), whose numbers were already at their floor.
  for (const region of ["rail", "hero"])
    it(`draws the rush in place of the online peak in the ${region}, the peak back without it`, async () => {
      const holder = ".lanstage-widget__stat";
      expect(await measure("stats", STATS, region, holder)).toMatchObject({ peakShown: false });
      const calm = { ...STATS, rush: undefined };
      expect(await measure("stats", calm, region, holder)).toMatchObject({ peakShown: true });
    });

  // In English the rush keeps one line and its column widens to it: wrapped, it grew a line and
  // pushed "checked in" out of the guard's 9:16 Six boxes (#1606). Only Finnish wraps it (live-marks.css).
  it("keeps the English rush on one line in the 9:16 Six boxes' Right now", async () => {
    // The guard's numbers (handed.mjs, withShapeStats): a peak under in voice and the checked-in count.
    const six = { ...STATS, online: 218, online_trend: "up", in_voice_peak: { count: 64, at: "x", time_text: "23:00" }, checked_in: 164 }; // prettier-ignore
    const m = await measure("stats", six, "right_now", ".lanstage-widget__stat", true);
    expect(m).toMatchObject({ lines: 1, inside: true });
  });

  it("draws no mark without one", async () => {
    const calm = { ...STATS, rush: undefined };
    expect((await measure("stats", calm, "rail", ".lanstage-widget__stat")).count).toBe(0);
    const quiet = { rooms: [{ name: "Lounge", member_count: 3 }] };
    expect((await measure("voice_rooms", quiet, "rail", ".lanstage-widget__row")).count).toBe(0);
  });
});
