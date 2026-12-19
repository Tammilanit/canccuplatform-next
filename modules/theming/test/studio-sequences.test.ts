/**
 * The Studio's save code under seeded random sequences (#958): each seed is one run of edits,
 * answers, Publish clicks and another organiser's draft (studio-sim-rules.ts), checked against the
 * four rules as it runs. A failing seed replays alone, with its log:
 *   LANSTAGE_STUDIO_SEED=<seed> npx vitest run test/studio-sequences.test.ts
 * `LANSTAGE_STUDIO_SEEDS` sets how many seeds run (500 by default, as in CI).
 */
import { describe, expect, it } from "vitest";
import { runSeed } from "./studio-sim-rules.js";
import type { Run } from "./studio-sim-rules.js";

const one = process.env.LANSTAGE_STUDIO_SEED;
const count = Number(process.env.LANSTAGE_STUDIO_SEEDS ?? 500);
const seeds = one === undefined ? Array.from({ length: count }, (_, i) => i + 1) : [Number(one)];

const report = (runs: Run[]): string => {
  const first = runs[0];
  if (first === undefined) return "";
  const lines = runs
    .slice(0, 10)
    .map((r) => `seed ${String(r.seed)} (${r.kind}): ${r.broken.join("; ")}`);
  return [
    `${String(runs.length)} of ${String(seeds.length)} seeds broke a rule:`,
    ...lines,
    `seed ${String(first.seed)}'s log (replay it with LANSTAGE_STUDIO_SEED=${String(first.seed)}):`,
    ...(one === undefined ? first.log.slice(-60) : first.log),
  ].join("\n");
};

describe("the Studio's save code under random sequences", () => {
  it(`keeps the four rules over ${String(seeds.length)} seeds`, { timeout: 600_000 }, async () => {
    const failed: Run[] = [];
    for (const seed of seeds) {
      const run = await runSeed(seed);
      if (run.broken.length > 0) failed.push(run);
    }
    expect(report(failed)).toBe("");
  });
});
