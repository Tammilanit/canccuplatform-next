/// <reference lib="dom" />
/**
 * A chart in the Pulse's turning hero keeps its time axis readable (#1102, the PO's finding of
 * #1082, every theme at 2560 × 1440): the rotation's foot (its progress bar and page dots) takes a
 * row of its own under the chart, as the run of show's "NEXT" row does, and no two axis labels
 * touch. In Chromium, in the default look and in Synthwave with its fonts, at 1920 × 1080 and
 * 2560 × 1440; the layout guard's foot and axis checks find nothing there either.
 */
import { readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { layoutProblems, screenStill } from "@canccu/ui/layout-guard.js";
import type { LayoutProblem } from "@canccu/ui/layout-guard.js";
import { axisProblems } from "@canccu/ui/layout-guard-lines.js";
import { graphOf } from "../src/compose/graph.js";
import { bundle, draw, launch, plainCss, screenPage, synthwaveCss } from "./player-browser.js";

const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as {
  landscape: { time: string; regions: { id: string; order: number[]; widgets: unknown[] }[] };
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

/** The Pulse with the chart as the hero's turn, and a countdown after it, so the foot shows. */
function pulse(label: string, metric: string) {
  const state = structuredClone(STATES.landscape);
  const hero = state.regions.find((r) => r.id === "hero");
  if (hero === undefined) throw new Error("the fixture has no hero");
  hero.widgets = [
    widget("activity_graph", { metric, type: "bars", shape: "bars", label, meta: "peak 213 · 01:00", ...GRAPH }), // prettier-ignore
    widget("countdown", { label: "Doors open", target_at: new Date(Date.parse(state.time) + 3600_000).toISOString(), ends_text: null, kind: "other", description: null, game: null, chip: null }), // prettier-ignore
  ];
  hero.order = [0, 1];
  return state;
}

type Look = "default" | "synthwave";
const SIZES: [number, number][] = [
  [1920, 1080],
  [2560, 1440],
];
const CHARTS: [string, string][] = [
  ["Online · 24 h", "online"],
  ["Chat · 24 h", "messages"],
  ["In voice · 24 h", "in_voice"],
];

async function drawn(look: Look, size: [number, number], chart: [string, string]): Promise<Page> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const css = look === "synthwave" ? await synthwaveCss() : await plainCss();
  const state = pulse(...chart);
  const page = await screenPage(browser, code, size, Date.parse(state.time), css);
  await draw(page, state);
  await page.waitForTimeout(300);
  await draw(page, state);
  // Judged once the turn's entrance, which rises the widget into place, has ended (guard.mjs).
  await page.waitForFunction(screenStill, undefined, { timeout: 20_000, polling: 250 });
  return page;
}

const cases = (["default", "synthwave"] as Look[]).flatMap((look) => SIZES.flatMap((size) => CHARTS.map((chart) => [look, size, chart] as const))); // prettier-ignore

describe.skipIf(browser === undefined)("a chart in the turning hero", { timeout: 120_000 }, () => {
  it.each(cases.map((c) => [`${c[0]} ${c[1].join("×")} ${c[2][1]}`, c] as const))(
    "keeps its axis clear of the foot and its labels apart: %s",
    async (_, [look, size, chart]) => {
      const page = await drawn(look, size, chart);
      try {
        const found = await page.evaluate(() => {
          const hero = document.querySelector(".canccu-region--hero");
          const foot = hero?.querySelector(":scope > .canccu-rotation")?.getBoundingClientRect();
          const labels = [...(hero?.querySelectorAll(".canccu-widget__hour") ?? [])]
            .filter((l) => l.textContent.trim() !== "" && l.getClientRects().length > 0)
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
        const problems = [...(await page.evaluate(boxes)), ...(await page.evaluate(lines))].filter(
          (p) => p.box === "hero",
        );
        expect(problems).toEqual([]);
      } finally {
        await page.close();
      }
    },
  );
});
