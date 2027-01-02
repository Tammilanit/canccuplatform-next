/// <reference lib="dom" />
/**
 * The final's big rows (#1744, the lead's look check of #1741): the black win
 * box fills the row's right end to its rounded corners, with no white pixel of the row between the
 * box's corner and the row's: the box's corner was rounder than the row's inside its border. In
 * Chromium, in the default theme and Synthwave, with 8 and 12 teams.
 */
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { finalsCard } from "../src/compose/finals-card.js";
import { words } from "../src/compose/words.js";
import { claim, inBox, start, stop } from "./box-fill-kit.js";
import { entrancesDone } from "./player-browser.js";
import { THEMES, casesOf } from "./finals-card-kit.js";

const CASES = casesOf(["eight", "twelve"]).filter(([kind]) => kind === "series");

/** A pixel as light as the row's white: every channel above this. */
const WHITE = 200;

/**
 * The near-white pixels at the right end of each big row that has a win box: from just inside
 * the box's left edge (the seam beside the white team is blended) to the row's outer right edge,
 * over the row's whole height.
 */
async function whiteCorners(page: Page): Promise<{ rows: number; white: string[] }> {
  const areas = await page.evaluate(() =>
    [...document.querySelectorAll(".lanstage-widget__finals-card-big-row")]
      .map(
        (row) =>
          [
            row.getBoundingClientRect(),
            row.querySelector(".lanstage-widget__finals-card-score")?.getBoundingClientRect(),
          ] as const,
      )
      .filter(([, score]) => score !== undefined && score.width > 0)
      .map(([row, score]) => {
        const x = Math.ceil((score as DOMRect).left) + 2;
        const y = Math.floor(row.top);
        return { x, y, width: Math.floor(row.right) - x, height: Math.ceil(row.bottom) - y };
      }),
  );
  const white: string[] = [];
  for (const [i, clip] of areas.entries()) {
    const png = (await page.screenshot({ clip })).toString("base64");
    const found = await page.evaluate(
      async ({ data, limit }) => {
        const img = new Image();
        img.src = `data:image/png;base64,${data}`;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        if (ctx === null) throw new Error("no canvas");
        ctx.drawImage(img, 0, 0);
        const px = ctx.getImageData(0, 0, img.width, img.height).data;
        const out: string[] = [];
        for (let p = 0; p < px.length; p += 4)
          if (Math.min(px[p] ?? 0, px[p + 1] ?? 0, px[p + 2] ?? 0) > limit)
            out.push(`${String((p / 4) % img.width)},${String(Math.floor(p / 4 / img.width))}`);
        return out;
      },
      { data: png, limit: WHITE },
    );
    white.push(...found.map((at) => `row ${String(i)} at ${at}`));
  }
  return { rows: areas.length, white };
}

const browser = await start();

describe.skipIf(browser === undefined)("Finals' big rows beside their win boxes", () => {
  afterAll(stop);

  const cases = Object.keys(THEMES).flatMap((theme) => CASES.map((c) => [theme, ...c] as const));
  it.each(cases)(
    "%s: %s card, %s",
    async (theme, kind, format, read, content) => {
      const view = finalsCard(read, content, words("en"));
      expect(view, `${kind} ${format}`).not.toBeNull();
      const css = await (THEMES[theme] as () => Promise<string>)();
      const got = await inBox(
        "Pulse hero",
        { claim: claim("hero", "finals_card", { ...content, ...view }) },
        async (page) => {
          await entrancesDone(page);
          return whiteCorners(page);
        },
        css,
      );
      expect(got.rows, "the final's rows have their win boxes").toBe(2);
      expect(got.white, got.white.slice(0, 10).join("; ")).toEqual([]);
    },
    60_000,
  );
});
