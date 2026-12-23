/// <reference lib="dom" />
/**
 * A sample box's "Sample" (#1498, O3) in Chromium: where a late box's "as of" stands, on the
 * heading's line at the box's right, clear of the heading and inside the box, readable across a
 * hall (at least 2.5 % of the short side) in the theme's primary colour, and never dimmed.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { graphOf } from "../src/compose/graph.js";
import { bundle, draw, entrancesDone, launch, screenPage, tick } from "./player-browser.js";

const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as {
  landscape: { time: string; regions: { id: string; order: number[]; widgets: unknown[] }[] };
};

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const HOURS = Array.from({ length: 24 }, (_, i) => ({ time_text: `${String((10 + i) % 24).padStart(2, "0")}:00`, value: 110 + 4 * i })); // prettier-ignore
const sample = { qr: null, stale: false, empty: false, sample: true };
const CASES: [string, Record<string, unknown>, string][] = [
  ["stats", { online: 231, in_voice: 64, checked_in: 164 }, "rail"],
  ["voice_rooms", { rooms: [{ name: "Lobby", member_count: 14 }] }, "rail"],
  ["now_playing", { available: true, games: [{ game_id: "s0", name: "Demo Quest", players: 14 }] }, "hero"], // prettier-ignore
  ["top_games", { window_hours: 24, games: [{ game_id: "s0", name: "Demo Quest", rank: 1, hours: 412, level: 10 }] }, "rail"], // prettier-ignore
  ["activity_graph", { metric: "online", type: "bars", shape: "bars", label: "Online", ...graphOf(HOURS, (8 / 12) * (1600 / 9)) }, "hero"], // prettier-ignore
];

describe.skipIf(browser === undefined)("a sample box in Chromium", () => {
  for (const [type, view, region] of CASES) {
    it(`says Sample on ${type}'s heading line in the ${region}, readable and undimmed`, async () => {
      if (browser === undefined || code === undefined) throw new Error("no browser");
      const state = structuredClone(STATES.landscape);
      const box = state.regions.find((r) => r.id === region);
      if (box === undefined) throw new Error(`the fixture has no ${region}`);
      box.order = [0];
      box.widgets = [{ widget: type, template: null, embed: null, dwell_seconds: 45, stale_after_seconds: 120, view: { ...view, ...sample } }]; // prettier-ignore
      const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), "");
      try {
        await draw(page, state);
        await tick(page, 0);
        await entrancesDone(page);
        const m = await page.$eval(
          `.lanstage-region--${region} .lanstage-widget--${type}`,
          (el) => {
            const mark = el.querySelector(".lanstage-widget__sample");
            const title = el.querySelector(".lanstage-widget__title");
            if (mark === null || title === null) return null;
            const b = el.getBoundingClientRect();
            const a = mark.getBoundingClientRect();
            const t = title.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(title);
            const words = range.getBoundingClientRect();
            const probe = document.createElement("span");
            probe.style.color = "var(--lanstage-color-primary)";
            el.append(probe);
            const primary = getComputedStyle(probe).color;
            probe.remove();
            return {
              text: mark.textContent,
              size: parseFloat(getComputedStyle(mark).fontSize),
              inside:
                a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom,
              sameLine: a.top < t.bottom && a.bottom > t.top,
              clear: a.left >= words.right,
              dimmed: el.classList.contains("lanstage-is-stale"),
              color: getComputedStyle(mark).color,
              primary,
            };
          },
        );
        expect(m).toMatchObject({ text: "Sample", inside: true, sameLine: true, clear: true, dimmed: false }); // prettier-ignore
        expect(m?.color).toBe(m?.primary);
        expect(m?.size).toBeGreaterThanOrEqual(0.025 * 1080);
      } finally {
        await page.close();
      }
    });
  }
});
