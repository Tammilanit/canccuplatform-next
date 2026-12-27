/// <reference lib="dom" />
/**
 * The coming hours' stair (frame 10b, timeline-fit.ts placeStair): a name with no room beside its
 * bar was set over the bar's row from its start, in the text's colour, so in Arcade's Dashboard
 * the white "Demo Game Cup, semis" ran over its own yellow bar, unreadable there (#1644; shot
 * theming-arcade-screen-dashboard-1920x1080 of #1637). A name that shares its bar's row reads on
 * every ground the bar draws under it (4.5:1, the readability check's rule for text in the text's
 * colour), and stays whole. The readability check reads a text's own grounds, its boxes', never a
 * sibling bar's, so this is checked here: in Chromium, Arcade with its fonts and the default look,
 * in a Dashboard box and the Pulse's rail, at 1920 × 1080 and 2560 × 1440.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { timelineFields } from "../src/compose/timeline.js";
import { aroundNow } from "./stack/day.mjs";
import { unitsOf } from "./stack/coming-hours.mjs";
import { contrast, readColor } from "./stack/readability.mjs";
import { bundle, draw, launch, plainCss, presetCss, screenPage, tick } from "./player-browser.js";

interface Area {
  column: number;
  row: number;
  columns: number;
  rows: number;
}
const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as {
  landscape: {
    time: string;
    tenant: { time_zone: string };
    regions: { id: string; area: Area; order: number[]; rotation: string; widgets: unknown[] }[];
  };
};

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** Arcade as a screen gets it: its colours and CSS, and its Press Start 2P / Jersey 10 pair. */
async function arcadeCss(): Promise<string> {
  const dir = new URL("../../theming/fonts/press-jersey/", import.meta.url);
  const face = async (family: string, file: string, adjust: number) =>
    `@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${(await readFile(new URL(file, dir))).toString("base64")});size-adjust:${String(adjust)}%}`; // prettier-ignore
  const fonts =
    (await face("Press Start 2P", "press-start-2p-400.woff2", 70)) +
    (await face("Jersey 10", "jersey-10-400.woff2", 130)) +
    ':root{--lanstage-font-heading:"Press Start 2P";--lanstage-font-body:"Jersey 10";--lanstage-font-display:"Press Start 2P"}'; // prettier-ignore
  return (await presetCss("arcade", ["arcade.css"])) + fonts;
}

const LOOKS = { arcade: arcadeCss, default: () => plainCss() };
/** A Dashboard box of the pool's eight (640 × 450 at 1080p), and the Pulse's rail. */
const AREAS: Record<string, Area> = {
  "Dashboard box": { column: 9, row: 7, columns: 4, rows: 5 },
  rail: { column: 9, row: 2, columns: 4, rows: 6 },
};

/** Each shown stair row: its name's drawn text, its bar, its colour and the bar's ground stops. */
const rowsOf = () =>
  [...document.querySelectorAll<HTMLElement>(".lanstage-widget__stair > li")]
    .filter((li) => getComputedStyle(li).display !== "none")
    .map((li) => {
      const label = li.querySelector<HTMLElement>(".lanstage-widget__stair-label");
      const bar = li.querySelector<HTMLElement>(".lanstage-widget__block");
      if (label === null || bar === null) throw new Error("a stair row without its name or bar");
      const range = document.createRange();
      range.selectNodeContents(label);
      const text = range.getBoundingClientRect();
      const b = bar.getBoundingClientRect();
      // What the bar draws: its solid ground, or its gradient's two stops (timeline-stair.css),
      // resolved by the page as colours.
      const drawn = getComputedStyle(bar);
      const probe = document.createElement("i");
      bar.append(probe);
      const stop = (value: string) => {
        probe.style.color = value;
        return getComputedStyle(probe).color;
      };
      const stops =
        drawn.backgroundImage === "none"
          ? [drawn.backgroundColor]
          : [
              stop("color-mix(in srgb, var(--lanstage-line-kind) 70%, var(--lanstage-color-text))"),
              stop("var(--lanstage-line-kind)"),
            ];
      probe.remove();
      return {
        name: label.textContent,
        cut: label.scrollWidth > label.clientWidth + 1,
        text: { left: text.left, right: text.right },
        bar: { left: b.left, right: b.right },
        color: getComputedStyle(label).color,
        stops,
      };
    });

const cases = (["arcade", "default"] as const).flatMap((look) =>
  Object.keys(AREAS).flatMap((box) =>
    ([[1920, 1080], [2560, 1440]] as [number, number][]).map((size) => [`${look}, ${box}, ${size.join("×")}`, look, box, size] as const),
  ),
); // prettier-ignore

describe.skipIf(browser === undefined)("a stair's name and its bar", { timeout: 120_000 }, () => {
  it.each(cases)("reads on its bar or stands beside it: %s", async (_, look, box, size) => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const state = structuredClone(STATES.landscape);
    const now = Date.parse(state.time);
    const zone = state.tenant.time_zone;
    const time = (iso: string) =>
      new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(Date.parse(iso)); // prettier-ignore
    const area = AREAS[box] as Area;
    const view = timelineFields(aroundNow(now), {
      nowMs: now,
      timeZone: zone,
      zoneKey: undefined,
      unitsWide: unitsOf(area.columns),
      orders: [],
      time,
    });
    if (view === null) throw new Error("the fixture left the coming hours empty");
    const hero = state.regions.find((r) => r.id === "hero");
    if (hero === undefined) throw new Error("the fixture has no hero");
    Object.assign(hero, { area, rotation: "director", order: [0] });
    hero.widgets = [{ widget: "agenda_timeline", template: null, embed: null, dwell_seconds: 45, stale_after_seconds: null, view: { qr: null, stale: false, empty: false, ...view } }]; // prettier-ignore
    const page = await screenPage(browser, code, size, now, await LOOKS[look]());
    try {
      await draw(page, state);
      await page.waitForTimeout(500);
      await tick(page, 1000);
      const rows = await page.evaluate(rowsOf);
      expect(rows.length).toBeGreaterThanOrEqual(2);
      for (const row of rows) {
        const over =
          Math.min(row.text.right, row.bar.right) - Math.max(row.text.left, row.bar.left);
        if (over <= 1) continue;
        // On its bar: whole, and readable on every ground the bar draws.
        expect(row.cut, `${row.name}: whole`).toBe(false);
        const ink = readColor(row.color);
        for (const s of row.stops) {
          const ground = readColor(s);
          if (ink === null || ground === null)
            throw new Error(`unread colour ${row.color} on ${s}`);
          expect(contrast(ink, ground), `${row.name}: ${row.color} on ${s}`).toBeGreaterThanOrEqual(4.5); // prettier-ignore
        }
      }
    } finally {
      await page.close();
    }
  });
});
