/// <reference lib="dom" />
/**
 * The paged lists in every state (#1568): Voice rooms and a leaderboard of 1 to 90 rows, short and
 * long names, in each box the living layout gives a list (fold-table.ts), One big on its side's
 * rail among them, whose rows stood side by side and hid every row from the third on, on every
 * page. The default face and the widest demo face draw every combination, the other demo themes a
 * sample. Checked on every page the list turns (fold-checks.ts): nothing drawn outside the box or
 * over another text, every row drawn on a page or counted, and "+N more" the true number.
 */
import { afterAll, describe, expect, it } from "vitest";
import { ALL, NOW, SAMPLE, casesIn } from "./fold-paged.js";
import { OTHER_THEMES, problemsOf, start, stop } from "./fold-table.js";

const browser = await start();
afterAll(stop);

describe.skipIf(browser === undefined)(
  "the paged lists in every state",
  { timeout: 120_000 },
  () => {
    for (const look of ["default", "widest"])
      it(`draws every row of every state on a page or counts it, in every box, ${look} face`, async () => {
        expect(await problemsOf("paged", look, (box) => casesIn(box, ALL), NOW)).toEqual([]);
      });

    for (const look of OTHER_THEMES)
      it(`draws a sample of states right in every box in ${look}`, async () => {
        expect(await problemsOf("paged", look, (box) => casesIn(box, SAMPLE), NOW)).toEqual([]);
      });
  },
);
