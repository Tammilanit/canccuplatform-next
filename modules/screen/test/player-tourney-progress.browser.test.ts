/// <reference lib="dom" />
/**
 * Heats' progress in its box (#1495, drawing 06): a step per heat, the sentence and the final's
 * time where the box holds them; in a small box the type steps down and the lines go, the
 * sentence first, so every part shown keeps its padding (never cut) and the bar stays.
 */
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { entry, inBox, start, stop } from "./box-fill-kit.js";
import { synthwaveCss } from "./player-browser.js";
import type { State } from "./box-fill-kit.js";

const browser = await start();
afterAll(stop);

const HEATS = entry("tournament_progress", {
  mode: "heats",
  title: "Demo Cup",
  text: "Heat 2 of 4",
  line: "Heat 1 done · heat 2 live",
  level: 3,
  stepped: true,
  steps: [{ state: "done" }, { state: "live" }, { state: "next" }, { state: "next" }],
  final_text: "Final at 22:30",
});

/** The Pulse's small box beside the QR (2 × 4 cells) holds the progress, the rail none. */
function inSmallBox(state: State): void {
  const regions = state.regions as { id: string; widgets: unknown[]; order: number[] }[];
  const rail = regions.find((r) => r.id === "rail");
  const small = regions.find((r) => r.id === "venue_rail");
  if (rail === undefined || small === undefined) throw new Error("no rail or venue_rail");
  small.widgets = rail.widgets;
  small.order = [0];
  rail.widgets = [];
  rail.order = [];
}

interface Drawn {
  shown: string[];
  past: string[];
  /** Parts wider than the box's content: a word cut at its side. */
  wide: string[];
}

/** The parts the box shows, and those reaching into its padding or past it. */
function drawn(page: Page, region: string): Promise<Drawn> {
  return page.evaluate((id) => {
    const w = document.querySelector<HTMLElement>(`.lanstage-region--${id} > .lanstage-widget--tournament_progress`); // prettier-ignore
    if (w === null) throw new Error(`no progress in ${id}`);
    const s = getComputedStyle(w);
    const box = w.getBoundingClientRect();
    const foot = box.bottom - parseFloat(s.paddingBottom) - parseFloat(s.borderBottomWidth);
    const parts = [...w.children].filter((c) => c.getClientRects().length > 0);
    const name = (c: Element) => (c.className.match(/lanstage-widget__([\w-]+)/) ?? [])[1] ?? c.tagName; // prettier-ignore
    return {
      shown: parts.map(name),
      past: parts.filter((c) => c.getBoundingClientRect().bottom > foot + 1).map(name),
      wide: parts.filter((c) => (c as HTMLElement).scrollWidth > (c as HTMLElement).clientWidth + 1).map(name), // prettier-ignore
    };
  }, region);
}

describe.skipIf(browser === undefined)("heats' progress in its box", { timeout: 120_000 }, () => {
  it("shows the heat, a step per heat, the sentence and the final in the rail", async () => {
    const d = await inBox("Pulse rail", { entry: HEATS }, (page) => drawn(page, "rail"));
    expect(d.shown).toEqual(["kicker", "title", "big", "heat-steps", "progress-line", "progress-final"]); // prettier-ignore
    expect(d.past).toEqual([]);
    expect(d.wide).toEqual([]);
  });

  // Synthwave: its heading face sets "TOURNAMENT" wider than the small box.
  it("drops lines in the small box, never the bar, and cuts nothing", async () => {
    const d = await inBox("Pulse rail", { entry: HEATS }, (page) => drawn(page, "venue_rail"), await synthwaveCss(), inSmallBox); // prettier-ignore
    expect(d.past).toEqual([]);
    expect(d.shown).toContain("heat-steps");
    // The kicker goes first, the sentence before the final's time; the title and heat stay.
    expect(d.shown).toEqual(expect.arrayContaining(["title", "big"]));
    if (d.shown.includes("kicker")) expect(d.shown).toContain("progress-line");
    if (d.shown.includes("progress-line")) expect(d.shown).toContain("progress-final");
    expect(d.wide).toEqual([]);
  });
});
