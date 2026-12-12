/** Timers as a busy kiosk runs them, for the countdown tests (#1100). */
import { vi } from "vitest";

/** A seeded spread in [-spread, spread]: every run walks the same jitter. */
function noise(seed: number, spread: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 2 ** 32) * 2 * spread - spread;
  };
}

/**
 * Every timer fires up to `spread` ms early or late, and an interval's phase drifts `driftMs` per
 * run. Call after `vi.useFakeTimers()`; `vi.unstubAllGlobals()` ends it.
 */
export function jitterTimers(seed: number, spread = 40, driftMs = 0.5): void {
  const jitter = noise(seed, spread);
  const fakeSet = globalThis.setTimeout;
  const fakeClear = globalThis.clearTimeout;
  const later = (fn: () => void, ms: number): ReturnType<typeof setTimeout> =>
    fakeSet(fn, Math.max(0, Math.round(ms + jitter())));
  vi.stubGlobal("setTimeout", (fn: (...a: unknown[]) => void, ms = 0, ...args: unknown[]) =>
    later(() => {
      fn(...args);
    }, ms),
  );
  const intervals = new Map<number, ReturnType<typeof setTimeout>>();
  let ids = 0;
  // A free-running interval: each run is due a whole period after the last was due, not after it ran.
  vi.stubGlobal("setInterval", (fn: () => void, ms = 0) => {
    const id = ++ids;
    const start = Date.now();
    let n = 0;
    const next = (): void => {
      n += 1;
      const due = start + n * (ms + driftMs);
      intervals.set(
        id,
        later(() => {
          next();
          fn();
        }, due - Date.now()),
      );
    };
    next();
    return id;
  });
  vi.stubGlobal("clearInterval", (id: number) => {
    fakeClear(intervals.get(id));
    intervals.delete(id);
  });
}

/** Run every timer due up to `ms` from now, one by one, and read `sample` after each. */
export async function walk(ms: number, sample: () => void): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const before = Date.now();
    await vi.advanceTimersToNextTimerAsync();
    // advanceTimersToNextTimer stays put when nothing is scheduled: move on by hand then.
    if (Date.now() === before) await vi.advanceTimersByTimeAsync(1);
    sample();
  }
}

/** The values a display showed, each run of equal ones counted once. */
export function shownValues<T>(): { add(v: T | null): void; values: T[] } {
  const values: T[] = [];
  return {
    values,
    add(v) {
      if (v !== null && values.at(-1) !== v) values.push(v);
    },
  };
}

/** The steps between shown values: all `-1` for a countdown that shows each second once. */
export const steps = (values: number[]): number[] =>
  values.slice(1).map((v, i) => v - (values[i] ?? Number.NaN));
