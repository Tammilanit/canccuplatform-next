/// <reference lib="dom" />
/**
 * Overlays and full-screen cards cover no other box (#983), in Chromium, where the boxes have
 * real sizes: a full-screen card that keeps the ticker ends short of it (its frame covered the
 * ticker's text), the Match called bar takes a room of its own on the Pulse, Portrait and the
 * Dashboard (it covered the timeline's axis and the QR's caption), its words read as one sentence,
 * and Portrait's showcase keeps its label and "Posted just now" inside the card's padding. The
 * states are the demo stack's as the server composed them (fixtures/), with the claims Moments
 * would place. A demo theme's fonts, so the font the browser happens to have does not decide.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { bundle, draw, fontFace, launch, screenPage, tick } from "./player-browser.js";

interface Region {
  id: string;
  role: string | null;
  area: { column: number; row: number; columns: number; rows: number };
  claim: unknown;
}
interface State {
  time: string;
  regions: Region[];
}

const PULSE = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as { landscape: State; portrait: State };
const DASHBOARD = JSON.parse(
  await readFile(new URL("fixtures/dashboard-state.json", import.meta.url), "utf8"),
) as State;

const FONTS = Promise.all([
  fontFace("level-up", "exo-2-500.woff2", "t-body"),
  fontFace("level-up", "chakra-petch-700.woff2", "t-display"),
]).then(
  (faces) =>
    faces.join("") +
    ':root{--lanstage-font-body:"t-body";--lanstage-font-heading:"t-display";--lanstage-font-display:"t-display"}',
);

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** A claim as Moments places it, started a second before the state's time. */
function claim(state: State, role: string, template: string, content: unknown, extra = {}) {
  return {
    override_id: `ov_${role}`,
    hidden: false,
    role,
    rank: role === "full" ? 100 : 80,
    template,
    content,
    steps: null,
    sound: null,
    on_end: "resume",
    starts_at: new Date(Date.parse(state.time) - 1000).toISOString(),
    ends_at: null,
    expires_at: null,
    ...extra,
  };
}

const MATCH = {
  label: "Team Alpha vs Team Gamma",
  game_name: "Go to Stage 2 · Voice: Match 7",
  teams: [] as { name: string; names: string[] }[],
};

async function open(size: [number, number], state: State): Promise<Page> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const page = await screenPage(browser, code, size, Date.parse(state.time), await FONTS);
  await draw(page, state);
  // The slots' fade (600 ms), then the fits a tick makes.
  await page.waitForTimeout(800);
  await tick(page, 0);
  return page;
}

type Rect = { top: number; bottom: number; left: number; right: number };
const rectOf = (page: Page, selector: string): Promise<Rect> =>
  page.$eval(selector, (e) => {
    const r = e.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  });

/** A full Info that keeps the ticker, the ticker along the grid's `edge` (zone-claims.ts). */
function keptTicker(edge: "bottom" | "top"): State {
  const s = structuredClone(PULSE.landscape);
  const card = claim(s, "full", "announcement", { title: "Doors close at 23:00", body: "Thanks for coming", level: "info" }, { keep_ticker: true }); // prettier-ignore
  for (const r of s.regions) {
    if (r.id === "_full") {
      r.claim = card;
      r.area = edge === "bottom" ? { ...r.area, rows: 11 } : { ...r.area, row: 2, rows: 11 };
    }
    if (r.id === "ticker" && edge === "top") r.area = { ...r.area, row: 1 };
  }
  return s;
}

describe.skipIf(browser === undefined)("a full-screen card that keeps the ticker", () => {
  it("ends above a ticker along the bottom, the ticker's text whole", async () => {
    const page = await open([1920, 1080], keptTicker("bottom"));
    const card = await rectOf(page, ".lanstage-region--_full > .lanstage-widget");
    const ticker = await rectOf(page, ".lanstage-region--ticker");
    const region = await rectOf(page, ".lanstage-region--_full");
    await page.close();
    expect(card.bottom).toBeLessThanOrEqual(ticker.top);
    // Still past its region towards the screen's other edges (hero.css).
    expect(card.top).toBeLessThan(region.top);
  });

  it("starts under a ticker along the top", async () => {
    const page = await open([1920, 1080], keptTicker("top"));
    const card = await rectOf(page, ".lanstage-region--_full > .lanstage-widget");
    const ticker = await rectOf(page, ".lanstage-region--ticker");
    const region = await rectOf(page, ".lanstage-region--_full");
    await page.close();
    expect(card.top).toBeGreaterThanOrEqual(ticker.bottom);
    expect(card.bottom).toBeGreaterThan(region.bottom);
  });
});

/** The Match called bar in `state`'s overlay; the Dashboard's trimmed fixture lacks the region. */
function matchCalled(state: State, match: typeof MATCH = MATCH): State {
  const s = structuredClone(state);
  if (!s.regions.some((r) => r.id === "_overlay")) {
    const overlay = PULSE.landscape.regions.find((r) => r.id === "_overlay");
    if (overlay === undefined) throw new Error("the fixture has no _overlay");
    s.regions.push(structuredClone(overlay));
  }
  for (const r of s.regions) if (r.id === "_overlay") r.claim = claim(s, "overlay", "match_called", match); // prettier-ignore
  return s;
}

/** Every drawn box's widget the bar overlaps by more than a pixel, by its region's id. */
async function underBar(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const bar = document.querySelector(".lanstage-region--_overlay > .lanstage-widget");
    if (bar === null) return ["no bar"];
    const b = bar.getBoundingClientRect();
    const over = (r: DOMRect) =>
      Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 1 &&
      Math.min(r.right, b.right) - Math.max(r.left, b.left) > 1;
    return [
      ...document.querySelectorAll<HTMLElement>(".lanstage-region:not(.lanstage-region--_overlay)"),
    ]
      .filter((region) => getComputedStyle(region).visibility !== "hidden")
      .flatMap((region) =>
        [...region.querySelectorAll(":scope > .lanstage-widget")]
          .filter((w) => over(w.getBoundingClientRect()))
          .map(() => region.className),
      );
  });
}

describe.skipIf(browser === undefined)("the Match called bar", () => {
  // Portrait is too narrow for one line: the names stand on their own, the rest under them.
  const cases: [string, State, [number, number], string][] = [
    ["the Pulse", PULSE.landscape, [1920, 1080], "Team Alpha vs Team Gamma · Go to Stage 2 · Voice: Match 7"],
    ["Portrait", PULSE.portrait, [1080, 1920], "Team Alpha vs Team Gamma / Go to Stage 2 · Voice: Match 7"],
    ["the Dashboard", DASHBOARD, [1920, 1080], "Team Alpha vs Team Gamma · Go to Stage 2 · Voice: Match 7"],
  ]; // prettier-ignore
  for (const [name, state, size, sentence] of cases)
    it(`takes its own room on ${name}: no box's content under it`, async () => {
      const page = await open(size, matchCalled(state));
      const covered = await underBar(page);
      const bar = await rectOf(page, ".lanstage-region--_overlay > .lanstage-widget");
      // A line break, or the separator before the rest where it runs on the same line.
      const text = await page.$eval(".lanstage-region--_overlay > .lanstage-widget", (w) => {
        const big = w.querySelector(".lanstage-widget__big");
        const meta = w.querySelector(".lanstage-widget__meta");
        if (big === null || meta === null) return "no names or no rest";
        const below = meta.getBoundingClientRect().top >= big.getBoundingClientRect().bottom - 1;
        const before = getComputedStyle(meta, "::before").content;
        const join = below ? " / " : ` ${before === "none" ? "" : before.replace(/^"|"$/g, "")}`;
        return `${big.textContent}${join}${meta.textContent}`;
      });
      const cut = await page.$eval(".lanstage-region--_overlay > .lanstage-widget", (w) => w.scrollHeight > w.clientHeight + 1); // prettier-ignore
      await page.close();
      expect(covered).toEqual([]);
      expect(bar.bottom).toBeLessThanOrEqual(size[1]);
      expect(cut).toBe(false);
      expect(text).toBe(sentence);
    });

  it("grows its row for a third line (two named teams, long labels): nothing is cut", async () => {
    const long = {
      label: "The Wandering Thunderbolts of Northern Finland vs The Midnight Sun Marmots",
      game_name: "Go to Stage 2 · Voice: Match 7",
      teams: [
        { name: "The Wandering Thunderbolts of Northern Finland", names: [] },
        { name: "The Midnight Sun Marmots", names: [] },
      ],
    };
    for (const [state, size] of [
      [PULSE.landscape, [1920, 1080]],
      [PULSE.portrait, [1080, 1920]],
      // A 9:16 layout letterboxed on a landscape display is portrait too.
      [PULSE.portrait, [1920, 1080]],
    ] as [State, [number, number]][]) {
      const page = await open(size, matchCalled(state, long));
      const cut = await page.$eval(".lanstage-region--_overlay > .lanstage-widget", (w) => w.scrollHeight > w.clientHeight + 1); // prettier-ignore
      const covered = await underBar(page);
      await page.close();
      expect(cut, size.join("x")).toBe(false);
      expect(covered, size.join("x")).toEqual([]);
    }
  });

  it("a shorter call after a tall one takes the shorter band", async () => {
    const tall = {
      label: "The Wandering Thunderbolts of Northern Finland vs The Midnight Sun Marmots",
      game_name: "Go to Stage 2 · Voice: Match 7",
      teams: [
        { name: "The Wandering Thunderbolts of Northern Finland", names: [] },
        { name: "The Midnight Sun Marmots", names: [] },
      ],
    };
    const band = (page: Page) => rectOf(page, ".lanstage-region--_overlay");
    const page = await open([1080, 1920], matchCalled(PULSE.portrait, tall));
    const grown = await band(page);
    await page.evaluate((s) => {
      (window as unknown as { lanstageScreen: { draw(s: unknown): void } }).lanstageScreen.draw(s);
    }, matchCalled(PULSE.portrait));
    await tick(page, 0);
    const after = await band(page);
    await page.close();
    const fresh = await open([1080, 1920], matchCalled(PULSE.portrait));
    const short = await band(fresh);
    await fresh.close();
    expect(grown.bottom - grown.top).toBeGreaterThan(short.bottom - short.top + 1);
    expect(after.bottom - after.top).toBeCloseTo(short.bottom - short.top, 0);
  });

  it("gives the boxes their room back when it ends", async () => {
    const page = await open([1920, 1080], matchCalled(PULSE.landscape));
    const shrunk = await rectOf(page, ".lanstage-region--hero");
    await page.evaluate((s) => {
      (window as unknown as { lanstageScreen: { draw(s: unknown): void } }).lanstageScreen.draw(s);
    }, PULSE.landscape);
    await tick(page, 0);
    const whole = await rectOf(page, ".lanstage-region--hero");
    const ticker = await page.$eval(
      ".lanstage-region--ticker",
      (e) => getComputedStyle(e).visibility,
    );
    await page.close();
    expect(whole.bottom).toBeGreaterThan(shrunk.bottom);
    expect(ticker).toBe("visible");
  });
});

/** The showcase's parts that stand inside the card's padding, by class. */
async function intoPadding(page: Page): Promise<string[]> {
  return page.$eval(".lanstage-region--hero > .lanstage-widget--announcement", (card) => {
    const r = card.getBoundingClientRect();
    const cs = getComputedStyle(card);
    const top = r.top + parseFloat(cs.paddingTop) - 1;
    const bottom = r.bottom - parseFloat(cs.paddingBottom) + 1;
    return [...card.querySelectorAll(".lanstage-widget__level > *")]
      .filter((e) => {
        const p = e.getBoundingClientRect();
        return p.height > 0 && (p.top < top || p.bottom > bottom);
      })
      .map((e) => e.className);
  });
}

describe.skipIf(browser === undefined)("a showcase in the hero", () => {
  const spotlight = (state: State): State => {
    const s = structuredClone(state);
    const body = { title: "Grand final on stage", body: "Seats open 20:30 · bring your own headset", level: "info" }; // prettier-ignore
    for (const r of s.regions)
      if (r.role === "hero") r.claim = claim(s, "hero", "announcement", body);
    return s;
  };
  const cases: [string, State, [number, number]][] = [
    ["Portrait", PULSE.portrait, [1080, 1920]],
    ["the Pulse", PULSE.landscape, [1920, 1080]],
  ];
  for (const [name, state, size] of cases)
    it(`keeps its label and its last line inside the card's padding on ${name}`, async () => {
      const page = await open(size, spotlight(state));
      const out = await intoPadding(page);
      await page.close();
      expect(out).toEqual([]);
    });
});
