// Score ready's re-read after a lost answer (#1586): it runs inside the request's transaction, so
// a matches that never answers must not hold it past one short overall deadline.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AppDeps } from "../src/http.js";
import type { RunView } from "../src/types.js";
import { tookIt } from "../src/score-ready.js";
import type { MatchCtx } from "../src/scoring.js";

const ctx = { run: { id: "run-1" }, m: { id: "m1" } } as unknown as MatchCtx;
const depsWith = (run: () => Promise<RunView>) => ({ matches: { run } }) as unknown as AppDeps;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test("a matches that never answers gives up after about 5 s, not after each read's own timeout", async () => {
  let reads = 0;
  const deps = depsWith(() => {
    reads += 1;
    return new Promise<RunView>(() => undefined);
  });
  let done: boolean | null = null;
  void tookIt(deps, "t1", ctx, new Error("timeout")).then((r) => (done = r));
  await vi.advanceTimersByTimeAsync(4900);
  expect(done).toBeNull();
  await vi.advanceTimersByTimeAsync(200);
  expect(done).toBe(false);
  expect(reads).toBe(1);
});

test("reads that fail fast are tried again until one sees the match scored", async () => {
  let reads = 0;
  const deps = depsWith(() => {
    reads += 1;
    if (reads < 3) return Promise.reject(new Error("blip"));
    return Promise.resolve({ matches: [{ id: "m1", state: "scored" }] } as unknown as RunView);
  });
  const result = tookIt(deps, "t1", ctx, new Error("timeout"));
  await vi.advanceTimersByTimeAsync(1000);
  await expect(result).resolves.toBe(true);
  expect(reads).toBe(3);
});
