/// <reference lib="dom" />
/**
 * A chart in the Pulse's turning hero keeps its time axis readable (#1102, the PO's finding of
 * #1082, every theme at 2560 × 1440): the rotation's foot (its progress bar and page dots) takes a
 * row of its own under the chart, as the run of show's "NEXT" row does, and no two axis labels
 * touch. In Chromium, in the default look, Synthwave with its fonts and the presets that set
 * their own card padding (Terminal, Level up; Cozy LAN beside them), at 1920 × 1080 and
 * 2560 × 1440; and the coming hours' ticks in the portrait hero at 1080 × 1920, which the foot
 * covered in Terminal, Synthwave and Cozy LAN. The layout guard's foot and axis checks find nothing
 * there either.
 */
import { readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { layoutProblems, screenStill } from "@canccu/ui/layout-guard.js";
import type { LayoutProblem } from "@canccu/ui/layout-guard.js";
import { axisProblems } from "@canccu/ui/layout-guard-lines.js";
import { graphOf } from "../src/compose/graph.js";
import {
  bundle,
  draw,
  launch,
  plainCss,
  presetCss,
  screenPage,
  synthwaveCss,
  themeCss,
} from "./player-browser.js";

const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as {
  landscape: { time: string; regions: { id: string; order: number[]; widgets: unknown[] }[] };
  portrait: { time: string; regions: { id: string; order: number[]; widgets: unknown[] }[] };
};

/** The guard's checks as the page runs them: on its own document. */
const boxes: () => LayoutProblem[] = layoutProblems;
const lines: () => LayoutProblem[] = axisProblems;

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** The last 24 hours, ending at 09:00 as the PO saw it: busy evenings, a quiet night. */
const HOURS = Array.from({ length: 24 }, (_, i) => {
  const hour = (10 + i) % 24;
  const value = hour >= 18 || hour < 2 ? 190 + i : hour < 9 ? 45 + i : 110 + i;
  return { time_text: `${String(hour).padStart(2, "0")}:00`, value };
});
// The hero's 8 of 12 columns, in the units graph.ts names its hours by (coming-hours.mjs).
const GRAPH = graphOf(HOURS, (8 / 12) * (1600 / 9));

const widget = (type: string, view: Record<string, unknown>) => ({
  widget: type, template: null, embed: null, dwell_seconds: 45, stale_after_seconds: null,
  view: { qr: null, stale: false, empty: false, ...view },
}); // prettier-ignore

/** The next four hours on the coming hours' line, one item on it. */
function comingHours(nowMs: number) {
  const iso = (ms: number) => new Date(ms).toISOString();
  const from = Math.floor(nowMs / 3_600_000) * 3_600_000;
  const ticks = Array.from({ length: 5 }, (_, h) => ({ text: `${String((22 + h) % 24).padStart(2, "0")}:00` })); // prettier-ignore
  const item = { name: "Pub quiz", kind: "other", starts_at: iso(from), ends_at: iso(from + 3_600_000), place: "Main stage", starts_text: "22:00", range_text: "22:00–23:00", col: 1, cols: 6, row: 1, label_col: 1, label_cols: 12, align: "start" }; // prettier-ignore
  return { title: "The coming hours", subtitle: "The next 4 hours", from: iso(from), to: iso(from + 4 * 3_600_000), now: iso(nowMs), from_text: "22:00", to_text: "02:00", hours: 4, span_seconds: 4 * 3600, ticks, items: [item], marks: [] }; // prettier-ignore
}

/** The Pulse with `shown` as the hero's turn, and a countdown after it, so the foot shows. */
function pulse(shown: "chart" | "timeline", chart: [string, string]) {
  const state = structuredClone(shown === "chart" ? STATES.landscape : STATES.portrait);
  const hero = state.regions.find((r) => r.id === "hero");
  if (hero === undefined) throw new Error("the fixture has no hero");
  const [label, metric] = chart;
  hero.widgets = [
    shown === "chart"
      ? widget("activity_graph", { metric, type: "bars", shape: "bars", label, meta: "peak 213 · 01:00", ...GRAPH }) // prettier-ignore
      : widget("agenda_timeline", comingHours(Date.parse(state.time))),
    widget("countdown", { label: "Doors open", target_at: new Date(Date.parse(state.time) + 3600_000).toISOString(), ends_text: null, kind: "other", description: null, game: null, chip: null }), // prettier-ignore
  ];
  hero.order = [0, 1];
  return state;
}

type Look = "default" | "synthwave" | "terminal" | "level-up" | "cozy-lan";
const LOOKS: Record<Look, () => Promise<string>> = {
  default: () => plainCss(),
  synthwave: () => synthwaveCss(),
  terminal: () => presetCss("terminal", ["theme.css"]),
  "level-up": async () => (await presetCss("level-up")) + (await themeCss("level-up", ["base.css", "cards.css", "widgets.css"])), // prettier-ignore
  "cozy-lan": () => presetCss("cozy-lan"),
};
const SIZES: [number, number][] = [
  [1920, 1080],
  [2560, 1440],
];
const CHARTS: [string, string][] = [
  ["Online · 24 h", "online"],
  ["Chat · 24 h", "messages"],
  ["In voice · 24 h", "in_voice"],
];

type Shown = "chart" | "timeline";

async function drawn(
  look: Look,
  size: [number, number],
  shown: Shown,
  chart: [string, string],
): Promise<Page> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const css = await LOOKS[look]();
  const state = pulse(shown, chart);
  const page = await screenPage(browser, code, size, Date.parse(state.time), css);
  await draw(page, state);
  await page.waitForTimeout(300);
  await draw(page, state);
  // Judged once the turn's entrance, which rises the widget into place, has ended (guard.mjs).
  await page.waitForFunction(screenStill, undefined, { timeout: 20_000, polling: 250 });
  return page;
}

const looks = Object.keys(LOOKS) as Look[];
const cases = [
  ...looks.flatMap((look) => SIZES.flatMap((size) => CHARTS.map((chart) => [look, size, "chart", chart] as const))), // prettier-ignore
  ...looks.map((look) => [look, [1080, 1920], "timeline", ["", ""] as [string, string]] as const),
];

describe.skipIf(browser === undefined)(
  "a time axis in the turning hero",
  { timeout: 120_000 },
  () => {
    it.each(cases.map((c) => [`${c[0]} ${c[1].join("×")} ${c[2]} ${c[3][1]}`, c] as const))(
      "keeps its axis clear of the foot and its labels apart: %s",
      async (_, [look, size, shown, chart]) => {
        const page = await drawn(look, size as [number, number], shown, chart);
        try {
          const found = await page.evaluate(() => {
            const hero = document.querySelector(".canccu-region--hero");
            const foot = hero?.querySelector(":scope > .canccu-rotation")?.getBoundingClientRect();
            const labels =
              [...(hero?.querySelectorAll(".canccu-widget__hour, .canccu-widget__tick") ?? [])] // prettier-ignore
                .filter(
                  (l) =>
                    l.textContent.trim() !== "" && l.checkVisibility({ visibilityProperty: true }),
                ) // prettier-ignore
                .map((l) => {
                  const r = document.createRange();
                  r.selectNodeContents(l);
                  const b = r.getBoundingClientRect();
                  return { text: l.textContent.trim(), left: b.left, right: b.right, top: b.top, bottom: b.bottom }; // prettier-ignore
                });
            return { foot: foot && { top: foot.top }, labels };
          });
          expect(found.foot).toBeDefined();
          expect(found.labels.length).toBeGreaterThan(1);
          // Every label stands above the foot's row.
          for (const l of found.labels) expect(l.bottom, l.text).toBeLessThanOrEqual((found.foot?.top ?? 0) + 1); // prettier-ignore
          // Neighbouring labels keep a gap of at least a third of their height.
          const sorted = [...found.labels].sort((a, b) => a.left - b.left);
          for (let i = 1; i < sorted.length; i++) {
            const [a, b] = [sorted[i - 1], sorted[i]];
            if (a === undefined || b === undefined) continue;
            expect(b.left - a.right, `${a.text} and ${b.text}`).toBeGreaterThanOrEqual((a.bottom - a.top) / 3); // prettier-ignore
          }
          const problems = [
            ...(await page.evaluate(boxes)),
            ...(await page.evaluate(lines)),
          ].filter((p) => p.box === "hero");
          expect(problems).toEqual([]);
        } finally {
          await page.close();
        }
      },
    );
  },
);
