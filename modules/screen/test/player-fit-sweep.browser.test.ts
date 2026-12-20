/// <reference lib="dom" />
/**
 * The fit sweep in one box at a time (#1088; test/stack/fit-sweep.mjs runs it on the stack in
 * every box at once): each list type with 1, 5, 12, 24, 60 and 90 items, and with the
 * 32-character nick first, in the Pulse's hero and rail and the Dashboard's hero and box at
 * 1920 × 1080, the layout guard finding nothing cut, clipped or out of its box.
 */
import { layoutProblems } from "@lanstage/ui/layout-guard.js";
import type { LayoutProblem } from "@lanstage/ui/layout-guard.js";
import { afterAll, describe, expect, it } from "vitest";
import type { Box } from "./box-fill-kit.js";
import { inBox, start, stop } from "./box-fill-kit.js";
import { FIT_COUNTS, FIT_TYPES, NICK, fitEntry } from "./stack/fit-sweep.mjs";

const browser = await start();
afterAll(stop);

const inPage: () => LayoutProblem[] = layoutProblems;
/** A theme's lengths as theming serves them: the kit's pages set no gutters of their own. */
const GEOMETRY =
  ":root{--lanstage-radius:14px;--lanstage-border-width:2px;--lanstage-gap:1rem;--lanstage-safe-inset:48px}";
const BOXES: Box[] = ["Pulse hero", "Pulse rail", "Dashboard hero", "Dashboard box"];

describe.skipIf(browser === undefined)("the fit sweep", { timeout: 300_000 }, () => {
  for (const box of BOXES)
    for (const type of FIT_TYPES)
      it(`${box}: ${type} with ${FIT_COUNTS.join(", ")} items and the nick, nothing cut`, async () => {
        const runs: [string, number, string | undefined][] = [
          ...FIT_COUNTS.map((n): [string, number, undefined] => [String(n), n, undefined]),
          ["nick", 24, NICK],
        ];
        for (const [label, n, first] of runs) {
          const entry: Record<string, unknown> = fitEntry(type, n, first);
          const problems = await inBox(box, { entry }, (page) => page.evaluate(inPage), GEOMETRY);
          // Every box of the kit's page, the header's too, reads as "outside" its place: the kit
          // places regions as no screen does. The stack's sweep (guard.mjs) checks that one.
          const named = problems
            .filter((p) => p.check !== "outside")
            .map((p) => `${p.check}: ${p.element}: ${p.detail}`);
          expect(named, `${box} ${type} ${label}`).toEqual([]);
        }
      });

  // The stack's guard (headings): a leaderboard of one row stood 104 px under the other boxes'
  // headings, its short list centred in the box with its heading.
  for (const box of ["Dashboard box", "Pulse rail"] as Box[])
    it(`${box}: every list's heading stands at the same height, whatever its count`, async () => {
      const tops: string[] = [];
      for (const type of FIT_TYPES)
        for (const n of [1, 5, 90]) {
          const top = await inBox(box, { entry: fitEntry(type, n) }, (page) => page.evaluate((t) => {
            const w = document.querySelector(`.lanstage-region > .lanstage-widget--${t}`);
            const title = w?.querySelector(":scope > .lanstage-widget__title");
            return title && w ? Math.round(title.getBoundingClientRect().top - w.getBoundingClientRect().top) : -1;
          }, type), GEOMETRY); // prettier-ignore
          tops.push(`${type} ${String(n)}: ${String(top)}`);
        }
      const first = Number(tops[0]?.split(": ")[1]);
      expect(tops).toEqual(tops.map((t) => `${t.split(": ")[0] ?? ""}: ${String(first)}`));
    });
});
