/// <reference lib="dom" />
/**
 * Full boxes (#917; player/src/rows-fit.ts): `now_playing` and `top_games` get up to twelve games
 * and draw as many rows as the box holds, in Chromium, where the heights are real. The rows that
 * do not fit fold into "Other games" with their count added, and a list that fits is left whole.
 * `agenda_now`, which the pool may give any box (#923), shows the rows its box holds.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, screenPage, tick } from "./player-browser.js";

const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as {
  landscape: {
    time: string;
    regions: { id: string; area: unknown; order: number[]; rotation: string; widgets: unknown[] }[];
  };
};

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const playing = (n: number, others?: number) => ({
  available: true,
  games: Array.from({ length: n }, (_, i) => ({
    game_id: `g_${String(i)}`,
    name: `Demo Game ${String(i + 1)}`,
    players: 30 - i,
  })),
  ...(others === undefined ? {} : { others: { players: others } }),
});

const top = (n: number) => ({
  window_hours: 96,
  games: Array.from({ length: n }, (_, i) => ({
    game_id: `g_${String(i)}`,
    name: `Demo Game ${String(i + 1)}`,
    rank: i + 1,
    hours: 100 - i * 5,
    level: 10 - i,
    move: "flat",
  })),
});

const DASHBOARD_BOX = { column: 1, row: 7, columns: 4, rows: 5 };
/** The Pulse hero's area in the fixture. */
const PULSE_HERO = { column: 1, row: 2, columns: 8, rows: 10 };

/** A page with `widget` drawn in the fixture's hero, placed at `area`, and ticked once. */
async function opened(widget: string, view: Record<string, unknown>, area: Record<string, number>) {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(STATES.landscape);
  const hero = state.regions.find((r) => r.id === "hero");
  if (hero === undefined) throw new Error("the fixture has no hero");
  hero.area = area;
  hero.order = [0];
  hero.widgets = [
    {
      widget,
      template: null,
      embed: null,
      dwell_seconds: 45,
      stale_after_seconds: null,
      view: { qr: null, stale: false, empty: false, ...view },
    },
  ];
  const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), "");
  await draw(page, state);
  await page.waitForTimeout(500);
  await tick(page, 0);
  return { page, state };
}

/** The box drawn in a region (a Dashboard-sized one unless said): its rows, shown or not. */
async function rowsOf(
  widget: string,
  view: Record<string, unknown>,
  later?: Record<string, unknown>,
  area: Record<string, number> = DASHBOARD_BOX,
) {
  const { page, state } = await opened(widget, view, area);
  if (later !== undefined) {
    // New data for the same box: it is redrawn in place and must be folded again.
    const next = structuredClone(state);
    const box = next.regions.find((r) => r.id === "hero");
    const first = box?.widgets[0] as { view: Record<string, unknown> };
    first.view = { ...first.view, ...later };
    await draw(page, next);
    await page.waitForTimeout(500);
    await tick(page, 0);
  }
  const drawn = await page.$eval(`.lanstage-widget--${widget}`, (box) => ({
    fits: box.scrollHeight <= box.clientHeight,
    more: box.querySelector(".lanstage-widget__row--more")?.textContent ?? null,
    rows: [...box.querySelectorAll(".lanstage-widget__row:not(.lanstage-widget__row--more)")].map(
      (row) => ({
        shown: getComputedStyle(row).display !== "none",
        others: row.classList.contains("lanstage-widget__row--others"),
        text: (row.querySelector(".lanstage-widget__meta")?.textContent ?? "").trim(),
        name: (row.querySelector(".lanstage-widget__name")?.textContent ?? "").trim(),
        size: parseFloat(
          getComputedStyle(row.querySelector(".lanstage-widget__name") ?? row).fontSize,
        ),
      }),
    ),
    steps: ["row", "meta"].map((step) =>
      parseFloat(getComputedStyle(box).getPropertyValue(`--lanstage-type-${step}`)),
    ),
  }));
  await page.close();
  return drawn;
}

describe.skipIf(browser === undefined)("full boxes of games", { timeout: 60_000 }, () => {
  it("folds the now playing rows that do not fit into Other games", async () => {
    const drawn = await rowsOf("now_playing", playing(12, 4));
    const games = drawn.rows.filter((r) => !r.others);
    const shown = games.filter((r) => r.shown);
    expect(drawn.fits).toBe(true);
    // Banners at their floor (#1088, frame r2-10c): two in a box, the rest folded.
    expect(shown.length).toBeGreaterThanOrEqual(2);
    expect(shown.length).toBeLessThan(12);
    const folded = games.slice(shown.length).reduce((sum, r) => sum + parseInt(r.text, 10), 0);
    const others = drawn.rows.filter((r) => r.others);
    expect(others).toHaveLength(1);
    expect(others[0]?.shown).toBe(true);
    expect(parseInt(others[0]?.text ?? "", 10)).toBe(4 + folded);
  });

  it("keeps Playing now's rows on a whole step of the type scale (#1030)", async () => {
    // The fit used to shrink five rows that did not fit by 5 % at a time; the scale draws them at
    // its row step, or a step smaller at meta, never in between.
    const drawn = await rowsOf("now_playing", playing(12, 4));
    const shown = drawn.rows.filter((r) => r.shown && r.name !== "");
    expect(shown.length).toBeGreaterThanOrEqual(2);
    for (const row of shown) {
      expect(
        drawn.steps.some((step) => Math.abs(row.size - step) < 0.5),
        row.name,
      ).toBe(true);
    }
  });

  it("adds an Other games row when the server sent none", async () => {
    const drawn = await rowsOf("top_games", top(12));
    const shown = drawn.rows.filter((r) => !r.others && r.shown);
    expect(drawn.fits).toBe(true);
    expect(shown.length).toBeLessThan(12);
    const others = drawn.rows.filter((r) => r.others);
    expect(others).toHaveLength(1);
    const folded = top(12)
      .games.slice(shown.length)
      .reduce((sum, g) => sum + g.hours, 0);
    expect(others[0]?.text).toBe(`${String(folded)} h`);
  });

  it("folds again when new data is redrawn into the same box", async () => {
    const drawn = await rowsOf("top_games", top(12), { ...top(12), window_hours: 95 });
    const shown = drawn.rows.filter((r) => !r.others && r.shown);
    expect(drawn.fits).toBe(true);
    expect(shown.length).toBeLessThan(12);
    expect(drawn.rows.filter((r) => r.others && r.shown)).toHaveLength(1);
  });

  it("leaves a list that fits whole", async () => {
    const drawn = await rowsOf("now_playing", playing(2));
    expect(drawn.rows.map((r) => r.shown)).toEqual([true, true]);
  });
});

const agenda = (n: number) => ({
  title: "Now and next",
  items: Array.from({ length: n }, (_, i) => ({
    id: `it_${String(i)}`,
    name: `Demo session ${String(i + 1)}`,
    state: "next",
    state_text: "Next",
    starts_text: `${String(15 + i)}:00`,
    ends_text: null,
    starts_at: `2026-11-25T${String(15 + i)}:00:00Z`,
    ends_at: null,
    delay_minutes: 0,
    location: "Café",
  })),
  later: [],
});

describe.skipIf(browser === undefined)("a run of show in any box", { timeout: 60_000 }, () => {
  for (const [where, area] of [
    ["the Pulse hero", PULSE_HERO],
    ["a Dashboard box", DASHBOARD_BOX],
  ] as const) {
    it(`shows the first rows ${where} holds and folds the rest`, async () => {
      const drawn = await rowsOf("agenda_now", agenda(7), undefined, area);
      const shown = drawn.rows.filter((r) => r.shown);
      expect(drawn.fits).toBe(true);
      expect(shown.length).toBeGreaterThan(0);
      expect(shown.length).toBeLessThan(7);
      // The next ones first: never a later row shown in place of an earlier one.
      expect(shown.map((r) => r.name)).toEqual(
        drawn.rows.slice(0, shown.length).map((r) => r.name),
      );
      // The rest are counted, never dropped unsaid (#1088, the fit cascade's "+N more").
      expect(drawn.more).toBe(`+${String(7 - shown.length)} more`);
    });
  }

  // #1122: its fit ends over the box's foot; matched on its size alone it refitted on every tick.
  it("leaves a box too small for its one row as fitted on the next ticks", async () => {
    const { page } = await opened("agenda_now", agenda(7), {
      column: 1,
      row: 2,
      columns: 3,
      rows: 1,
    });
    try {
      const before = await page.$eval(".lanstage-widget--agenda_now", (box) => {
        const seen = { changes: 0 };
        new MutationObserver((records) => {
          // A countdown rewrites its own text on every tick (widget.ts, fillCountdowns).
          const own = (n: Node) =>
            (n instanceof Element ? n : n.parentElement)?.closest("time[data-lanstage-countdown]");
          seen.changes += records.filter((r) => !own(r.target)).length;
        }).observe(box, { subtree: true, childList: true, attributes: true, characterData: true });
        (window as unknown as { lanstageSeen: typeof seen }).lanstageSeen = seen;
        return { over: box.scrollHeight > box.clientHeight, html: box.innerHTML };
      });
      expect(before.over).toBe(true);
      for (let i = 0; i < 3; i++) await tick(page, 1000);
      const changes = await page.evaluate(
        () => (window as unknown as { lanstageSeen: { changes: number } }).lanstageSeen.changes,
      );
      expect(changes).toBe(0);
      expect(await page.$eval(".lanstage-widget--agenda_now", (box) => box.innerHTML)).toBe(
        before.html,
      );
    } finally {
      await page.close();
    }
  });

  it("leaves a run of show that fits whole", async () => {
    const drawn = await rowsOf("agenda_now", agenda(1), undefined, PULSE_HERO);
    expect(drawn.rows.map((r) => r.shown)).toEqual([true]);
  });
});
