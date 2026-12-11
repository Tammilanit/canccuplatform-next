/// <reference lib="dom" />
/**
 * The header's schedule chips (#1088; r2-style.md, Header: schedule chips): beside the date and
 * time, two at a time, nearest first, turning every 8 s, never over the clock: short of room a
 * chip drops its detail first, then the second chip goes.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import type { Browser } from "playwright-core";
import { bundle, draw, launch, screenPage, tick } from "./player-browser.js";
import type { Bundle } from "./player-browser.js";

type Json = Record<string, unknown>;
interface State {
  time: string;
  regions: { id: string; widgets: { widget: string; view: Json }[] }[];
}

const PULSE = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    landscape: State;
  }
).landscape;

const browser: Browser | undefined = await launch();
const code: Bundle | undefined = browser === undefined ? undefined : await bundle();
afterAll(() => browser?.close());

const chip = (text: string, time: string, detail: string | null = "Demo Pizzeria"): Json => ({
  kind: "food",
  label: "Food",
  text,
  time,
  detail,
  at: "2026-03-14T20:00:00Z",
});

interface Drawn {
  shown: string[];
  details: number;
  overlaps: boolean;
}

async function header(chips: Json[], size: [number, number], ms = 0, css = ""): Promise<Drawn> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(PULSE);
  for (const r of state.regions)
    for (const w of r.widgets) if (w.widget === "clock") w.view = { ...w.view, chips };
  const page = await screenPage(browser, code, size, Date.parse(state.time), css);
  try {
    await draw(page, state);
    await page.waitForTimeout(200);
    await tick(page, ms);
    return await page.evaluate(() => {
      const clock = document.querySelector<HTMLElement>(".canccu-widget--clock");
      const visible = (el: Element) => el.getClientRects().length > 0;
      const chips = [...(clock?.querySelectorAll<HTMLElement>(".canccu-widget__chip") ?? [])];
      const shown = chips.filter(visible);
      const time = [...(clock?.querySelectorAll(":scope > .canccu-widget__meta, :scope > .canccu-widget__big") ?? [])].map((e) => e.getBoundingClientRect()); // prettier-ignore
      const overlaps = shown.some((c) => {
        const r = c.getBoundingClientRect();
        return time.some((t) => r.right > t.left + 1 && r.left < t.right - 1);
      });
      return {
        shown: shown.map((c) => c.querySelector(".canccu-widget__chip-text")?.textContent ?? ""),
        details: shown.filter((c) =>
          [...c.querySelectorAll(".canccu-widget__chip-detail")].some(visible),
        ).length,
        overlaps,
      };
    });
  } finally {
    await page.close();
  }
}

describe.skipIf(browser === undefined)("the header's chips", { timeout: 120_000 }, () => {
  it("shows none when nothing is due", async () => {
    expect((await header([], [1920, 1080])).shown).toEqual([]);
  });

  it("shows two at a time, nearest first, and turns every 8 s", async () => {
    // Room for two: chips drawn small for the test (the Pulse header has room for one at 1920).
    const small = ".canccu-widget__chip { font-size: 16px !important; }";
    const three = [1, 2, 3].map((n) => chip(`Order ${String(n)}`, "20:10", null));
    // The turn follows the server's clock, as every screen of the zone does: the two turns
    // alternate, the nearest two together.
    const first = await header(three, [1920, 1080], 0, small);
    const next = await header(three, [1920, 1080], 8000, small);
    const turns = [first.shown, next.shown].sort((a, b) => b.length - a.length);
    expect(turns).toEqual([["Order 1", "Order 2"], ["Order 3"]]);
  });

  it("short of room for two, shows one at a time, turning", async () => {
    const three = [1, 2, 3].map((n) => chip(`Pizza order ${String(n)}`, "closes 20:10"));
    const first = await header(three, [1920, 1080]);
    const next = await header(three, [1920, 1080], 8000);
    expect(first.shown).toHaveLength(1);
    expect(next.shown).toHaveLength(1);
    expect(next.shown).not.toEqual(first.shown);
  });

  it("never covers the date and time, at 1920 and 2560", async () => {
    const long = [
      chip("Pizza order 12", "arrives ≈ 23:30", "Demo Pizzeria of the Long Name"),
      chip("Quiet hours", "from 01:00", null),
    ];
    for (const size of [
      [1920, 1080],
      [2560, 1440],
    ] as [number, number][]) {
      const drawn = await header(long, size);
      expect(drawn.overlaps, String(size[0])).toBe(false);
      expect(drawn.shown.length).toBeGreaterThan(0);
    }
  });
});
