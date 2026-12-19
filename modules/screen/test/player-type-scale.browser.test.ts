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
  for (const w of document.querySelectorAll<HTMLElement>(".lanstage-region > .lanstage-widget")) {
    const u = parseFloat(getComputedStyle(w).getPropertyValue("--lanstage-u"));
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
        "@layer lanstage-theme { .lanstage-widget .lanstage-widget__title { font-size: 1.875rem; } }";
      const page = await screenPage(browser, code, [2560, 1440], Date.parse(STATE.time), css);
      try {
        await draw(page, dashboard(DASHBOARD));
        const sizes = await page.evaluate(() =>
          [
            ...document.querySelectorAll<HTMLElement>(
              ".lanstage-region--voice .lanstage-widget__title",
            ),
          ].map((t) => {
            const u = parseFloat(getComputedStyle(t).getPropertyValue("--lanstage-u"));
            return parseFloat(getComputedStyle(t).fontSize) / u;
          }),
        );
        expect(sizes.map((s) => s.toFixed(2))).toEqual(["4.00"]);
      } finally {
        await page.close();
      }
    });

    // The header's event name is band, a step down while it runs past its line (fit.ts
    // fitTyped): with a logo beside it in a narrow header, a wide face cut it (the guard run).
    it.each([
      ["Demo Event", "4.40"],
      ["Demo Event Winter Championship Finals Weekend", "3.40"],
    ])("draws the event name %s on a step that fits", async (name, step) => {
      if (browser === undefined || code === undefined) throw new Error("no browser");
      const state = dashboard(DASHBOARD);
      for (const r of state.regions)
        for (const w of r.widgets as { widget: string; view: { name: string } }[])
          if (w.widget === "logo") w.view.name = name;
      const page = await screenPage(browser, code, [1920, 1080], Date.parse(STATE.time), await plainCss()); // prettier-ignore
      try {
        await draw(page, state);
        const got = await page.$eval(".lanstage-widget--logo .lanstage-widget__name", (n) => {
          const u = parseFloat(getComputedStyle(n).getPropertyValue("--lanstage-u"));
          const fits = n.scrollWidth <= n.clientWidth;
          return { size: (parseFloat(getComputedStyle(n).fontSize) / u).toFixed(2), fits };
        });
        expect(got.size).toBe(step);
        if (step !== "3.40") expect(got.fits).toBe(true);
      } finally {
        await page.close();
      }
    });

    // fitHeads (fit.ts) steps every heading to meta while a graph's does not fit its line; the
    // step is the box's token, which the layout itself does not have (the guard saw 0 px).
    it("steps every heading to meta, not to nothing, when a graph's heading does not fit", async () => {
      if (browser === undefined || code === undefined) throw new Error("no browser");
      const wide = ".lanstage-widget__head > .lanstage-widget__title { letter-spacing: 1.5em; }";
      const css = await plainCss(`@layer lanstage-theme { ${wide} }`);
      const page = await screenPage(browser, code, [1920, 1080], Date.parse(STATE.time), css);
      try {
        await draw(page, dashboard(DASHBOARD));
        await page.waitForTimeout(300);
        await draw(page, dashboard(DASHBOARD));
        const sizes = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>(".lanstage-region > .lanstage-widget .lanstage-widget__title")]
            .filter((t) => t.checkVisibility())
            .map((t) => {
              const u = parseFloat(getComputedStyle(t).getPropertyValue("--lanstage-u"));
              return (parseFloat(getComputedStyle(t).fontSize) / u).toFixed(2);
            }),
        ); // prettier-ignore
        expect(sizes.length).toBeGreaterThan(1);
        expect(new Set(sizes)).toEqual(new Set(["3.40"]));
      } finally {
        await page.close();
      }
    });
  },
);

/** The named rows and whether "Other games" shows, of each list box drawn now. */
function rowsOf(): Record<string, [number, boolean]> {
  const out: Record<string, [number, boolean]> = {};
  for (const w of document.querySelectorAll<HTMLElement>(".lanstage-region > .lanstage-widget")) {
    const rows = [...w.querySelectorAll<HTMLElement>(".lanstage-widget__row")].filter((r) => r.checkVisibility()); // prettier-ignore
    if (rows.length === 0) continue;
    const others = rows.some((r) => r.classList.contains("lanstage-widget__row--others"));
    out[w.parentElement?.className.split("--")[1] ?? ""] = [rows.length - (others ? 1 : 0), others];
  }
  return out;
}

const ROOMS = ["Lobby", "Match 3 · Team A", "Match 3 · Team B", "Lobby 2", "Chill", "Stage crew"];

/** The Dashboard of `boxes` with six busy voice rooms. */
function withRooms(boxes: typeof DASHBOARD) {
  const state = dashboard(boxes);
  const voice = state.regions.find((r) => r.id === "voice") as Region;
  const rooms = ROOMS.map((name, i) => ({ name, member_count: 14 - 2 * i }));
  voice.widgets = [{ ...(voice.widgets[0] as object), view: { rooms, qr: null, stale: false, empty: false } }]; // prettier-ignore
  const top = state.regions.find((r) => r.id === "top_games") as Region;
  const games = Array.from({ length: 12 }, (_, i) => ({ game_id: `g_${String(i + 1)}`, name: `Demo Game ${String(i + 1)}`, rank: i + 1, hours: 400 - 30 * i, level: Math.max(1, 10 - i), move: "flat", peak_players: 4, peak_text: "peak: 4 players" })); // prettier-ignore
  top.widgets = [{ ...(top.widgets[0] as object), view: { window_hours: 96, games, others: { hours: 17 }, qr: null, stale: false, empty: false } }]; // prettier-ignore
  return state;
}

/** Playing now in the Dashboard hero, turning with the countdown so its turn marks show. */
const HERO_SWAP: Record<string, string> = { hero: "now_playing", right_now: "stats" };
const HERO_LISTS: typeof DASHBOARD = LISTS.map(([id, role, area, type]) => [id, role, area, HERO_SWAP[id] ?? type]); // prettier-ignore

describe.skipIf(browser === undefined)(
  "the Dashboard's lists show 5 rows (#1030)",
  { timeout: 60_000 },
  () => {
    for (const [look, css] of [["the built-in look", () => plainCss()], ["Synthwave", () => synthwaveCss()]] as const)
    for (const size of SIZES)
      it(`shows 5 top games, two banners of games and the rest folded, and all 6 rooms, at ${size.join(" × ")} in ${look}`, async () => {
        if (browser === undefined || code === undefined) throw new Error("no browser");
        const page = await screenPage(browser, code, size, Date.parse(STATE.time), await css());
        try {
          await draw(page, withRooms(LISTS));
          const lists = await page.evaluate(rowsOf);
          expect(lists.top_games).toEqual([5, true]);
          // Playing now's banners (#1088, frame r2-10c): two and "+N more games" in a box.
          expect(lists.right_now).toEqual([2, true]);
          expect(lists.voice).toEqual([6, false]);
          // Top games' peak column stays out of a 4-column box, leaving the name its room (C2).
          const peaks = await page.$$eval(".lanstage-widget--top_games .lanstage-widget__peak", (p) => p.filter((e) => getComputedStyle(e).display !== "none").length); // prettier-ignore
          expect(peaks).toBe(0);
          const state = withRooms(HERO_LISTS);
          const hero = state.regions.find((r) => r.id === "hero") as Region;
          hero.widgets = [...hero.widgets, { ...(entries().get("countdown") as object) }];
          hero.order = [0, 1];
          await draw(page, state);
          expect((await page.evaluate(rowsOf)).hero).toEqual([2, true]);
          expect(await page.evaluate(offScale)).toEqual([]);
        } finally {
          await page.close();
        }
      }); // prettier-ignore
  },
);
