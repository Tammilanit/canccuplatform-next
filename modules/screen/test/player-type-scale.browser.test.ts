/// <reference lib="dom" />
/**
 * The screens' type scale in Chromium (#1030, docs/plans/issue-1030.md): every text in a box of
 * the Dashboard is a step of the scale times the screen's unit, at 1920 × 1080 and 2560 × 1440, in
 * the built-in look and in Synthwave, whose heading set a size of its own in `rem`. The layout
 * guard's `scale` check (packages/ui) holds the same rule on the demo stack's every theme.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import { ALL_LIVE, liveFacts, playing } from "./pool-facts.js";
import { bundle, draw, launch, plainCss, screenPage, synthwaveCss } from "./player-browser.js";

interface Region {
  id: string;
  role: string | null;
  area: Record<string, number>;
  order: number[];
  rotation: string;
  widgets: unknown[];
  claim?: unknown;
}

const STATE = JSON.parse(
  await readFile(new URL("fixtures/dashboard-state.json", import.meta.url), "utf8"),
) as { time: string; regions: Region[] };

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** Each pool widget's composed entry, as compose gives it, with 12 games playing. */
function entries(): Map<string, Record<string, unknown>> {
  const facts = { ...liveFacts(ALL_LIVE, 12), playing: playing(12) };
  const { regions } = buildRegions({
    zone: { key: "main", layoutId: "dashboard", regions: {} },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts,
  });
  const out = new Map<string, Record<string, unknown>>();
  for (const r of regions)
    for (const w of r.widgets) if (!out.has(w.widget)) out.set(w.widget, { ...w, dwell_seconds: 600 }); // prettier-ignore
  return out;
}

const at = (column: number, row: number) => ({ column, row, columns: 4, rows: 5 });
/** The Dashboard's six boxes (contracts/screen.md, Built-in layouts), each with one widget. */
const DASHBOARD: [string, string | null, Record<string, number>, string][] = [
  ["hero", "hero", at(1, 2), "countdown"],
  ["online", null, at(5, 2), "activity_graph"],
  ["voice", null, at(9, 2), "voice_rooms"],
  ["top_games", null, at(1, 7), "top_games"],
  ["right_now", null, at(5, 7), "stats"],
  ["rail", "rail", at(9, 7), "agenda_now"],
];
/** The same with Playing now and the coming hours in two of the boxes. */
const SWAP: Record<string, string> = { right_now: "now_playing", online: "agenda_timeline" };
const LISTS: typeof DASHBOARD = DASHBOARD.map(([id, role, area, type]) => [id, role, area, SWAP[id] ?? type]); // prettier-ignore

/** The Dashboard state with `boxes`, the header and the ticker as the fixture has them. */
function dashboard(boxes: typeof DASHBOARD) {
  const views = entries();
  const state = structuredClone(STATE);
  const rail = state.regions.find((r) => r.id === "rail") as Region;
  const kept = state.regions.filter((r) => ["header", "header-2", "ticker"].includes(r.id));
  const drawn = boxes.map(([id, role, area, type]) => {
    const view = views.get(type);
    if (view === undefined) throw new Error(`compose gave no ${type}`);
    return {
      ...rail,
      id,
      role,
      area,
      rotation: "sequence",
      order: [0],
      claim: null,
      widgets: [view],
    };
  });
  state.regions = [...kept, ...drawn];
  return state;
}

/** Every box text off the scale: its box, its element's class and its size, in px. */
function offScale(): string[] {
  const steps = [3.4, 4, 4.4, 5.5, 8, 16];
  const out: string[] = [];
  for (const w of document.querySelectorAll<HTMLElement>(".canccu-region > .canccu-widget")) {
    const u = parseFloat(getComputedStyle(w).getPropertyValue("--canccu-u"));
    const walk = document.createTreeWalker(w, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
      const el = n.parentElement;
      if (el === null || (n.textContent ?? "").trim() === "" || !el.checkVisibility()) continue;
      const px = parseFloat(getComputedStyle(el).fontSize);
      if (!steps.some((s) => Math.abs(px - s * u) <= 0.5))
        out.push(`${w.parentElement?.className ?? ""} ${el.className} ${px.toFixed(1)}px (u ${u.toFixed(2)})`); // prettier-ignore
    }
  }
  return out;
}

const SIZES: [number, number][] = [
  [1920, 1080],
  [2560, 1440],
];

describe.skipIf(browser === undefined)(
  "the type scale on the Dashboard",
  { timeout: 60_000 },
  () => {
    for (const [look, css] of [["the built-in look", () => plainCss()], ["Synthwave", () => synthwaveCss()]] as const)
    for (const size of SIZES)
      for (const [name, boxes] of [["its six widgets", DASHBOARD], ["Playing now and the coming hours", LISTS]] as const)
        it(`draws ${name} on the scale at ${size.join(" × ")} in ${look}`, async () => {
          if (browser === undefined || code === undefined) throw new Error("no browser");
          const page = await screenPage(browser, code, size, Date.parse(STATE.time), await css());
          try {
            await draw(page, dashboard(boxes));
            expect(await page.evaluate(offScale)).toEqual([]);
          } finally {
            await page.close();
          }
        }); // prettier-ignore

    it("keeps a theme's rem size off a box's heading", async () => {
      if (browser === undefined || code === undefined) throw new Error("no browser");
      const css =
        "@layer canccu-theme { .canccu-widget .canccu-widget__title { font-size: 1.875rem; } }";
      const page = await screenPage(browser, code, [2560, 1440], Date.parse(STATE.time), css);
      try {
        await draw(page, dashboard(DASHBOARD));
        const sizes = await page.evaluate(() =>
          [
            ...document.querySelectorAll<HTMLElement>(
              ".canccu-region--voice .canccu-widget__title",
            ),
          ].map((t) => {
            const u = parseFloat(getComputedStyle(t).getPropertyValue("--canccu-u"));
            return parseFloat(getComputedStyle(t).fontSize) / u;
          }),
        );
        expect(sizes.map((s) => s.toFixed(2))).toEqual(["4.00"]);
      } finally {
        await page.close();
      }
    });
  },
);
