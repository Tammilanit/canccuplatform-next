// How CI's browser legs (`screen:browser-<i>`, scripts/check-module, #1093) share the browser
// tests: vitest's own --shard cuts by a hash of the path, which put the two slowest files in one
// leg of 7½ minutes and left the other at 1½. Cut by time instead, from CI's durations. The table
// only balances: a file it does not name still runs, as a short one.
import { basename } from "node:path";

/** Seconds a browser test file took on CI (Dec 2026); the ones under about 10 s are left out. */
export const SECONDS: Record<string, number> = {
  "player-hero-items.browser.test.ts": 147,
  "player-chips.browser.test.ts": 140,
  "player-portrait-type.browser.test.ts": 57,
  "player-finnish-fit.browser.test.ts": 81, // #1606, timed locally
  "player-finals.browser.test.ts": 60, // #1730, timed locally
  "player-layout.browser.test.ts": 48,
  "player-tourney-gutter.browser.test.ts": 27,
  "player-live-dashboard.browser.test.ts": 23,
  "player-box-fill.browser.test.ts": 16,
  "player-box-sparse.browser.test.ts": 16,
  "player-pool-boxes.browser.test.ts": 14,
  "player-overlays.browser.test.ts": 12,
};
const SHORT = 4;

/**
 * Whether `file` runs in leg `index` (from 1) of `count`: the slowest first, each to the leg with
 * the least time so far. Every leg computes the same cut from the same files, in any order.
 */
export function legOf(file: string, files: string[], index: number, count: number): boolean {
  const weight = (f: string) => SECONDS[basename(f)] ?? SHORT;
  const sorted = files.toSorted((a, b) => weight(b) - weight(a) || a.localeCompare(b));
  const load = Array.from({ length: count }, () => 0);
  for (const f of sorted) {
    const leg = load.indexOf(Math.min(...load));
    load[leg] = (load[leg] ?? 0) + weight(f);
    if (f === file) return leg === index - 1;
  }
  return false;
}
