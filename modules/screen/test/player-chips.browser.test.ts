/// <reference lib="dom" />
/**
 * The Theme studio's preview chips in Chromium (#895): for each built-in look (its background's
 * looks, its own CSS and its box opacity, as events/demo/themes has them), How busy at Quiet and
 * at Live, and Time of day at Morning and at Late night, draw a screen that differs where a person
 * sees it, within the 3 s after the click, by more than what moves on its own meanwhile. The chips are marked on the body as screen's virtual
 * screen marks them (player/src/virtual.ts); the stage reads them on the next tick.
 */
import { readFile, readdir } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import type { Page } from "playwright-core";
import { bundle, draw, launch, screenPage, themeCss, tick } from "./player-browser.js";
import type { Bundle } from "./player-browser.js";

const THEMES = new URL("../../../events/demo/themes/", import.meta.url);
const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as { landscape: { time: string; theme: Record<string, unknown> } };
/** theming's default looks (modules/theming/src/brand.ts), for a theme that names none. */
const DEFAULT_LOOKS = ["glows", "gradient", "particles", "waves"];
/** A pixel counts as changed past this much of R + G + B; a look counts as changed past 5 %. */
const PIXEL = 12;
const SHARE = 0.05;

interface Look {
  id: string;
  looks: string[];
  css: string;
  vars: string;
}

/** The parts of a theme.yaml the stage draws; read by line, as the demo themes are written. */
async function looksOf(id: string): Promise<Look> {
  const yaml = await readFile(new URL(`${id}/theme.yaml`, THEMES), "utf8");
  const looks = /^ {4}looks: \[([^\]]*)\]$/m
    .exec(yaml)?.[1]
    ?.split(",")
    .map((l) => l.trim());
  const files = [...(/^css:\n((?: {2}- .*\n)+)/m.exec(yaml)?.[1] ?? "").matchAll(/- css\/(.+)/g)];
  const colours = [...yaml.matchAll(/^ {4}([a-z_]+): "(#[0-9a-f]{6})"$/gm)];
  const opacity = /^ {2}box_opacity: ([\d.]+)$/m.exec(yaml)?.[1];
  return {
    id,
    looks: looks ?? DEFAULT_LOOKS,
    css:
      files.length === 0
        ? ""
        : await themeCss(
            id,
            files.map((f) => f[1] ?? ""),
          ),
    vars: `:root{${colours.map(([, k, v]) => `--lanstage-color-${String(k).replace("_", "-")}:${String(v)};`).join("")}${opacity === undefined ? "" : `--lanstage-box-opacity:${opacity};`}}`,
  };
}

const ids = (await readdir(THEMES, { withFileTypes: true }))
  .filter((d) => d.isDirectory())
  .map((d) => d.name);
const LOOKS = await Promise.all(ids.map(looksOf));

const browser = await launch();
const code: Bundle | undefined = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** The share of pixels that changed between two screenshots of the same size. */
async function changed(a: Buffer, b: Buffer): Promise<number> {
  const [x, y] = await Promise.all([a, b].map((png) => sharp(png).removeAlpha().raw().toBuffer()));
  if (x === undefined || y === undefined || x.length !== y.length) throw new Error("sizes differ");
  let n = 0;
  for (let i = 0; i < x.length; i += 3) {
    const d =
      Math.abs((x[i] ?? 0) - (y[i] ?? 0)) +
      Math.abs((x[i + 1] ?? 0) - (y[i + 1] ?? 0)) +
      Math.abs((x[i + 2] ?? 0) - (y[i + 2] ?? 0));
    if (d > PIXEL) n++;
  }
  return n / (x.length / 3);
}

/** The screen after a chip is clicked: the mark, the next tick, then the 3 s a person waits. */
async function after(page: Page, key: "lanstageScene" | "lanstageDaypart", value: string) {
  await page.evaluate(([k, v]) => (document.body.dataset[k] = v), [key, value] as const);
  await tick(page, 1000);
  await page.waitForTimeout(3000);
  return page.screenshot();
}

describe.skipIf(browser === undefined)("the preview chips on each built-in look", () => {
  it.each(LOOKS.map((l) => [l.id, l] as const))(
    "%s changes with How busy and with Time of day",
    async (_id, look) => {
      if (browser === undefined || code === undefined) throw new Error("no browser");
      const state = structuredClone(STATES.landscape);
      state.theme.backdrop = { looks: look.looks, daylight: true, hype: true, game_art: true };
      const page = await screenPage(
        browser,
        code,
        [1920, 1080],
        Date.parse(state.time),
        look.css + look.vars,
      );
      try {
        await draw(page, state);
        await page.waitForTimeout(800);
        // The time of day held at day while How busy is tried, and How busy at live after.
        await page.evaluate(() => (document.body.dataset.lanstageDaypart = "day"));
        const quiet = await after(page, "lanstageScene", "quiet");
        // What moves on its own meanwhile (the ticker's crawl, the drifting looks): no chip's.
        const still = await changed(quiet, await after(page, "lanstageScene", "quiet"));
        const live = await after(page, "lanstageScene", "live");
        const morning = await after(page, "lanstageDaypart", "morning");
        const late = await after(page, "lanstageDaypart", "late");
        expect(await changed(quiet, live), "Quiet → Live").toBeGreaterThan(still + SHARE);
        expect(await changed(morning, late), "Morning → Late night").toBeGreaterThan(still + SHARE);
      } finally {
        await page.close();
      }
    },
    60_000,
  );
});
