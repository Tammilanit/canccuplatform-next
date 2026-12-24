/// <reference lib="dom" />
/**
 * Playing now's fold in every state (#1566; rows-fit.ts, fitGameRows): 1, 3, 6 and 12 named
 * games, no "Other games", one of players only, one with games the server never listed, short and
 * long names, with and without who plays, in each box the living layout gives a list
 * (fold-table.ts), in the default face and the widest demo face, and a sample in the other demo
 * themes. Checked in each (fold-checks.ts): nothing drawn outside the box or over another text,
 * every game drawn or counted, "+N more games" the true number with the unlisted games, its
 * players the folded games' and the server's, the folded line naming folded games only.
 */
import { afterAll, describe, expect, it } from "vitest";
import { ALL, NOW, SAMPLE, casesIn } from "./fold-playing.js";
import { OTHER_THEMES, problemsOf, start, stop } from "./fold-table.js";

const browser = await start();
afterAll(stop);

describe.skipIf(browser === undefined)("Playing now in every state", { timeout: 120_000 }, () => {
  for (const look of ["default", "widest"])
    it(`draws every state right in every box, ${look} face`, async () => {
      expect(await problemsOf("playing", look, (box) => casesIn(box, ALL), NOW)).toEqual([]);
    });

  for (const look of OTHER_THEMES)
    it(`draws a sample of states right in every box in ${look}`, async () => {
      expect(await problemsOf("playing", look, (box) => casesIn(box, SAMPLE), NOW)).toEqual([]);
    });
});
