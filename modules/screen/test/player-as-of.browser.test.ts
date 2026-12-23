/// <reference lib="dom" />
/**
 * A late box's "as of 19:40" (#1493, E1; mockup 11, panel 1) in Chromium: on the heading's line at
 * the box's right, clear of the heading, in place of the box's subtitle, readable across a hall
 * (at least 2.5 % of the screen's short side, the readability rule) and inside its box; the box's
 * values dimmed, the mark alone not, in the theme's warning colour (the PO, mockup 11).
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

/** A day of online counts, as the activity graph draws them in a box `units` wide. */
const HOURS = Array.from({ length: 24 }, (_, i) => ({ time_text: `${String((10 + i) % 24).padStart(2, "0")}:00`, value: 110 + 4 * i })); // prettier-ignore
const graph = (units: number) => ({ metric: "online", type: "bars", shape: "bars", label: "Online", meta: "peak 213 · 01:00", ...graphOf(HOURS, units) }); // prettier-ignore

const late = { qr: null, stale: true, empty: false, as_of: "2026-03-14T17:40:00Z", as_of_text: "as of 19:40" }; // prettier-ignore
/** Each box as its type, view and the region that draws it: the rail narrow, the hero wide. */
const CASES: [string, Record<string, unknown>, string][] = [
  // Right now's check-ins are Notify's: kept undimmed beside the bot's late numbers.
  ["stats", { online: 231, in_voice: 64, online_peak: { count: 248, at: "x", time_text: "18:40" }, checked_in: 164 }, "rail"], // prettier-ignore
  ["voice_rooms", { rooms: [{ name: "Lobby", member_count: 14 }, { name: "Chill corner", member_count: 6 }] }, "rail"], // prettier-ignore
  ["top_games", { window_hours: 96, games: [{ game_id: "g_1", name: "Demo Racer", rank: 1, hours: 41, level: 10 }] }, "rail"], // prettier-ignore
  ["activity_graph", graph((4 / 12) * (1600 / 9)), "rail"],
  ["activity_graph", graph((8 / 12) * (1600 / 9)), "hero"],
];

describe.skipIf(browser === undefined)("a late box in Chromium", () => {
  for (const [type, view, region] of CASES) {
    it(`draws ${type}'s as of on its heading's line in the ${region}, readable and inside the box`, async () => {
      if (browser === undefined || code === undefined) throw new Error("no browser");
      const state = structuredClone(STATES.landscape);
      const box = state.regions.find((r) => r.id === region);
      if (box === undefined) throw new Error(`the fixture has no ${region}`);
      box.order = [0];
      box.widgets = [{ widget: type, template: null, embed: null, dwell_seconds: 45, stale_after_seconds: 120, view: { ...view, ...late } }]; // prettier-ignore
      const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), "");
      try {
        await draw(page, state);
        await tick(page, 0);
        await entrancesDone(page);
        const m = await page.$eval(
          `.lanstage-region--${region} .lanstage-widget--${type}`,
          (box) => {
            const opacityIn = (el: Element, top: Element): number => {
              let o = 1;
              for (let n: Element | null = el; n !== null; n = n.parentElement) {
                o *= parseFloat(getComputedStyle(n).opacity);
                if (n === top) break;
              }
              return o;
            };
            const mark = box.querySelector(".lanstage-widget__as-of");
            const title = box.querySelector(".lanstage-widget__title");
            if (mark === null || title === null) return null;
            const b = box.getBoundingClientRect();
            const a = mark.getBoundingClientRect();
            const t = title.getBoundingClientRect();
            // The heading's own text, not its block, which spans the box.
            const range = document.createRange();
            range.selectNodeContents(title);
            const words = range.getBoundingClientRect();
            return {
              text: mark.textContent,
              size: parseFloat(getComputedStyle(mark).fontSize),
              inside:
                a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom,
              sameLine: a.top < t.bottom && a.bottom > t.top,
              clear: a.left >= words.right,
              subtitle: [...box.querySelectorAll(".lanstage-widget__subtitle")].every(
                (s) => getComputedStyle(s).visibility === "hidden",
              ),
              dimmed:
                box.closest(".lanstage-is-stale") !== null ||
                box.classList.contains("lanstage-is-stale"),
              // How see-through each is, from itself up to the box: the box's own fade aside.
              markOpacity: opacityIn(mark, box),
              titleOpacity: opacityIn(title, box),
              stats: [...box.querySelectorAll(".lanstage-widget__stat")].map((st) => ({
                text: st.textContent,
                opacity: opacityIn(st, box),
              })),
              color: getComputedStyle(mark).color,
              warning: (() => {
                const probe = document.createElement("span");
                probe.style.color = "var(--lanstage-color-status-degraded)";
                box.append(probe);
                const c = getComputedStyle(probe).color;
                probe.remove();
                return c;
              })(),
            };
          },
        );
        expect(m).toMatchObject({
          text: "as of 19:40",
          inside: true,
          sameLine: true,
          dimmed: true,
          markOpacity: 1,
        });
        expect(m?.titleOpacity).toBeLessThan(0.8);
        if (type === "stats") {
          const opacity = (word: string) => m?.stats.find((st) => st.text.includes(word))?.opacity; // prettier-ignore
          expect(opacity("checked in")).toBe(1);
          expect(opacity("online")).toBeLessThan(0.8);
        }
        expect(m?.color).toBe(m?.warning);
        expect(m?.size).toBeGreaterThanOrEqual(0.025 * 1080);
      } finally {
        await page.close();
      }
    });
  }
});
