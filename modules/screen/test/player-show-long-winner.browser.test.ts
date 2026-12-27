/// <reference lib="dom" />
/**
 * A winner's Best moments line with a one-word gamer tag stays inside its box (#1666's review):
 * the result line is a flex row (the avatar beside it), and its text took the longest word as its
 * least width, so "xXDragonSlayerSupremeXx takes 1st" ran past a rail box instead of breaking. In
 * Chromium, at 1920 × 1080 and 2560 × 1440: every line of the result sits inside the box.
 */
import { afterAll, describe, expect, it } from "vitest";
import { entry, inBox, start, stop } from "./box-fill-kit.js";
import type { Box } from "./box-fill-kit.js";

const browser = await start();
afterAll(stop);

const TAGS = ["xXDragonSlayerSupremeXx", "Grandmasterofallthearenas"];
const BOXES: [Box, string][] = [
  ["Pulse rail", "rail"],
  ["Dashboard box", "right_now"],
];

const bestMoments = (name: string) =>
  entry("best_moments", {
    title: "Best moments",
    photo_url: null,
    moments: [{ kind: "winner", winner: true, kicker: "Demo Arena 5v5", headline: `${name} takes 1st`, name, initial: name[0] }], // prettier-ignore
  });

/** The box's edges and those of each line of the winner's result, as drawn. */
const lines = (id: string) => {
  const region = document.querySelector(`.lanstage-region--${id}`);
  const won = region?.querySelector(".lanstage-widget__show-won");
  if (region === null || won === null || won === undefined) throw new Error("no result line");
  const range = document.createRange();
  range.selectNodeContents(won);
  const box = region.getBoundingClientRect();
  return {
    box: { left: box.left, right: box.right },
    rects: [...range.getClientRects()].filter((r) => r.width > 0).map((r) => ({ left: r.left, right: r.right })), // prettier-ignore
  };
};

describe.skipIf(browser === undefined)("a long one-word winner in Best moments", { timeout: 120_000 }, () => {
  for (const [box, id] of BOXES)
    for (const tag of TAGS)
      for (const size of [[1920, 1080], [2560, 1440]] as [number, number][])
        it(`"${tag}" in the ${box} at ${size.join("×")}`, async () => {
          const got = await inBox(box, { entry: bestMoments(tag) }, (page) => page.evaluate(lines, id), "", () => undefined, size); // prettier-ignore
          expect(got.rects.length, "the result is drawn").toBeGreaterThan(0);
          for (const r of got.rects) {
            expect(r.left, JSON.stringify(got)).toBeGreaterThanOrEqual(got.box.left - 0.5);
            expect(r.right, JSON.stringify(got)).toBeLessThanOrEqual(got.box.right + 0.5);
          }
        });
}); // prettier-ignore
