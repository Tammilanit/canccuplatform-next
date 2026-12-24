/// <reference lib="dom" />
/**
 * The run of show in every state (#1566), not only in the ones somebody thought of: 0–3 items
 * running now, the next item on time or delayed, the rest of the day today or after midnight (a
 * day heading), 1, 6 and 12 later items or nothing next (a struck row or none), short and long names, with the page footer (the Hours
 * page there to turn to) and without, in each box the living layout gives it (fold-table.ts). The
 * default face and the widest demo face draw every combination, the other demo themes a sample.
 * Checked in each (fold-checks.ts): nothing drawn outside the box or over another text, what is
 * folded counted with its true number, what runs now drawn or counted, the card the next item.
 */
import { afterAll, describe, expect, it } from "vitest";
import { ALL, LAST, NOW, SAMPLE, casesIn } from "./fold-agenda.js";
import { OTHER_THEMES, problemsOf, start, stop } from "./fold-table.js";

const browser = await start();
afterAll(stop);

describe.skipIf(browser === undefined)(
  "the run of show in every state",
  { timeout: 120_000 },
  () => {
    for (const look of ["default", "widest"])
      it(`draws every state right in every box, ${look} face`, async () => {
        expect(
          await problemsOf("agenda", look, (box) => casesIn(box, [...ALL, ...LAST]), NOW),
        ).toEqual([]);
      });

    for (const look of OTHER_THEMES)
      it(`draws a sample of states right in every box in ${look}`, async () => {
        expect(await problemsOf("agenda", look, (box) => casesIn(box, SAMPLE), NOW)).toEqual([]);
      });
  },
);
