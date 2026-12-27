/// <reference lib="dom" />
/**
 * An Info announcement in a box keeps one left edge (contracts/screen.md, Announcements; D12;
 * #1644): a title on two lines was centred while the line under it started at the left
 * ("Palkintoarvonta lavalla" in the Pulse's rail and a Dashboard box, CI shots of #1636). In
 * Chromium, at 1920 × 1080 and 2560 × 1440: each of the title's lines and the body start where
 * the body starts.
 */
import { afterAll, describe, expect, it } from "vitest";
import { claim, inBox, start, stop } from "./box-fill-kit.js";
import type { Box } from "./box-fill-kit.js";

const browser = await start();
afterAll(stop);

const CARDS = [
  { title: "Palkintoarvonta lavalla", body: "Ota arpasi mukaan", level: "info" },
  { title: "Dinner is served", body: "Café, until 19:15", level: "info" },
];
const BOXES: [Box, string][] = [
  ["Pulse rail", "rail"],
  ["Dashboard box", "right_now"],
];

/** The left of each line of the title and of the body, as drawn. */
const edges = (id: string) => {
  const box = document.querySelector(`.lanstage-region--${id} > .lanstage-widget--announcement`);
  const lefts = (sel: string) => {
    const part = box?.querySelector(`.lanstage-widget__${sel}`);
    if (part === null || part === undefined) throw new Error(`no ${sel}`);
    const range = document.createRange();
    range.selectNodeContents(part);
    const lines = new Map<number, number>();
    for (const r of range.getClientRects()) {
      const top = Math.round(r.top);
      if (r.width > 0) lines.set(top, Math.min(r.left, lines.get(top) ?? Infinity));
    }
    return [...lines.values()];
  };
  return { title: lefts("title"), body: lefts("body") };
};

describe.skipIf(browser === undefined)("an announcement's edge in a box", { timeout: 120_000 }, () => {
  for (const [box, id] of BOXES)
    for (const content of CARDS)
      for (const size of [[1920, 1080], [2560, 1440]] as [number, number][])
        it(`"${content.title}" in the ${box} at ${size.join("×")}`, async () => {
          const got = await inBox(box, { claim: claim(id, "announcement", content) }, (page) => page.evaluate(edges, id), "", () => undefined, size); // prettier-ignore
          expect(got.title.length, "the title wraps").toBeGreaterThanOrEqual(2);
          const edge = got.body[0] ?? Number.NaN;
          for (const left of [...got.title, ...got.body])
            expect(Math.abs(left - edge), JSON.stringify(got)).toBeLessThanOrEqual(1);
        });
}); // prettier-ignore
