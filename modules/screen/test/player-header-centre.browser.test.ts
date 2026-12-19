/// <reference lib="dom" />
/**
 * Both header boxes read as one line (#1107, the PO's finding of #1082): the logo, the event's
 * name and subtitle, a chip, the date and the clock share one vertical centre line, a face with an
 * unusual box (Synthwave's) centred by its capitals, not its line box. In Chromium, in the default
 * look and in Synthwave with its fonts, at 1920 × 1080 and 2560 × 1440, with and without a chip,
 * on the Pulse and the Dashboard: the layout guard's header check finds nothing. Cozy LAN's
 * Nunito, whose line box holds much more ascent than descent, stood 2.6 px high at 2560 × 1440 on
 * the demo stack, where the player never moved it: the default and Synthwave faces sat inside
 * the guard's 2 px as laid out.
 */
import { readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { screenStill } from "@lanstage/ui/layout-guard.js";
import type { LayoutProblem } from "@lanstage/ui/layout-guard.js";
import { headerProblems } from "@lanstage/ui/layout-guard-lines.js";
import {
  bundle,
  draw,
  launch,
  plainCss,
  presetCss,
  screenPage,
  synthwaveCss,
  tick,
} from "./player-browser.js";

type Json = Record<string, unknown>;
interface State {
  time: string;
  regions: { id: string; widgets: { widget: string; view: Json }[] }[];
}

const read = async (file: string) =>
  JSON.parse(await readFile(new URL(`fixtures/${file}`, import.meta.url), "utf8")) as unknown;
const PULSE = ((await read("pulse-states.json")) as { landscape: State }).landscape;
const DASHBOARD = (await read("dashboard-state.json")) as State;

/** The guard's check as the page runs it: on its own document. */
const check: () => LayoutProblem[] = headerProblems;

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const CHIP = { kind: "food", label: "Food", text: "Order closes", time: "20:00", detail: null, at: "2026-03-14T20:00:00Z" }; // prettier-ignore

/** `base` with its header's subtitle (the zone's name), and a chip beside the clock or none. */
function headed(base: State, chip: boolean): State {
  const state = structuredClone(base);
  for (const r of state.regions)
    for (const w of r.widgets) {
      if (w.widget === "logo") w.view = { ...w.view, zone_name: "Main hall" };
      if (w.widget === "clock") w.view = { ...w.view, chips: chip ? [CHIP] : [] };
    }
  return state;
}

/**
 * One tick of the player's clock, as its timer runs each second (screen.ts, `start`), which the page
 * here does not run. The first draw is fitted before the page holds it (`draw`), so a box whose fit
 * after its entrance has not run yet keeps that detached fit until a tick (Cozy LAN at 2560, 2–3 px
 * high in about one run in three); a live screen refits it within the second, as the guard sees it.
 */
async function settled(page: Page): Promise<void> {
  await tick(page, 0);
}

/** Cozy LAN as the stack draws it: its colours, the Fredoka and Nunito pair, the name in Nunito. */
async function cozyCss(): Promise<string> {
  const face = async (file: string, family: string, weight: number) => {
    const bytes = await readFile(new URL(`../../theming/fonts/fredoka-nunito/${file}`, import.meta.url)); // prettier-ignore
    return `@font-face{font-family:"${family}";font-weight:${String(weight)};src:url(data:font/woff2;base64,${bytes.toString("base64")})}`; // prettier-ignore
  };
  const faces = await Promise.all([
    face("fredoka-600.woff2", "Fredoka", 600),
    face("nunito-400.woff2", "Nunito", 400),
    face("nunito-700.woff2", "Nunito", 700),
  ]);
  const fonts = ':root{--lanstage-font-body:"Nunito";--lanstage-font-heading:"Fredoka";--lanstage-font-display:"Nunito"}'; // prettier-ignore
  return (await presetCss("cozy-lan")) + faces.join("") + fonts;
}

type Look = "default" | "synthwave" | "cozy-lan";
const CSS: Record<Look, () => Promise<string>> = {
  default: () => plainCss(),
  synthwave: () => synthwaveCss(),
  "cozy-lan": cozyCss,
};
const SIZES: [number, number][] = [
  [1920, 1080],
  [2560, 1440],
];
const cases = (["default", "synthwave", "cozy-lan"] as Look[]).flatMap((look) =>
  SIZES.flatMap((size) =>
    [false, true].flatMap((chip) =>
      (["pulse", "dashboard"] as const).map((layout) => [look, size, chip, layout] as const),
    ),
  ),
);

describe.skipIf(browser === undefined)("the header's centre line", { timeout: 120_000 }, () => {
  it.each(
    cases.map(
      (c) => [`${c[0]} ${c[1].join("×")} ${c[2] ? "a chip" : "no chip"} ${c[3]}`, c] as const,
    ),
  )(
    "puts every header item on its box's centre line: %s",
    async (_, [look, size, chip, layout]) => {
      if (browser === undefined || code === undefined) throw new Error("no browser");
      const css = await CSS[look]();
      const state = headed(layout === "pulse" ? PULSE : DASHBOARD, chip);
      const page = await screenPage(browser, code, size, Date.parse(state.time), css);
      try {
        await draw(page, state);
        await page.waitForTimeout(300);
        await draw(page, state);
        // Judged once the turn's entrance has ended, as the guard judges it (guard.mjs).
        await page.waitForFunction(screenStill, undefined, { timeout: 20_000, polling: 100 });
        await settled(page);
        const shown = await page.$$eval(
          ".lanstage-region--header-2 .lanstage-widget__chip",
          (els) => els.filter((e) => e.getClientRects().length > 0).length,
        );
        if (chip) expect(shown).toBeGreaterThan(0);
        expect(await page.evaluate(check)).toEqual([]);
      } finally {
        await page.close();
      }
    },
  );

  /*
   * The arcade pack brings a box in scaled to 0.94 (screen.css): measured then, a tall face's
   * line box stood 2 px nearer the middle than its font's metrics say, and the clock was moved
   * 2.4 px up for good (Arcade on the demo stack). Judged once the entrance has ended, as the
   * guard judges it.
   */
  it.each(
    SIZES.flatMap((size) =>
      (["pulse", "dashboard"] as const).map(
        (layout) => [`${size.join("×")} ${layout}`, size, layout] as const,
      ),
    ),
  )(
    // prettier-ignore
    "centres them once the arcade pack's entrance has ended: %s",
    async (_, size, layout) => {
      if (browser === undefined || code === undefined) throw new Error("no browser");
      const state = headed(layout === "pulse" ? PULSE : DASHBOARD, true) as State & { display?: Json }; // prettier-ignore
      state.display = { ...state.display, motion_style: { ...(state.display?.motion_style as Json), pack: "arcade" } }; // prettier-ignore
      const page = await screenPage(browser, code, size, Date.parse(state.time), await cozyCss());
      try {
        await draw(page, state);
        await page.waitForFunction(screenStill, undefined, { timeout: 20_000, polling: 100 });
        await settled(page);
        expect(await page.evaluate(check)).toEqual([]);
      } finally {
        await page.close();
      }
    },
  );
});
