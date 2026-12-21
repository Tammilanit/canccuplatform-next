/**
 * The stack guard's page turns against the screen's own clock. The guard shows a paged list's
 * later pages by moving the page's clock on (guard-pages.mjs); the heartbeat (every 15 s) set the
 * clock back to the server's, and the list turned by itself every 8 s, often while a page was
 * checked. In CI a page then stayed unseen: "right_now the list: page 3/3 never shown to the guard"
 * (`fit-preset-board-90-nick`, one theme and size in a run, a different one each time). Here the
 * player's real heartbeat and the guard's real turns run on a fake clock, no browser.
 */
import type { Page } from "playwright-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pageAt } from "../player/src/fit-cascade.js";
import { Heartbeat } from "../player/src/heartbeat.js";
import {
  PAGE_MS,
  laterPageProblems,
  pagedBoxes,
  shiftPage,
  shiftableClock,
} from "./stack/guard-pages.mjs";

const PAGES = 3;
const realFetch = globalThis.fetch;

/** A screen whose board shows the page of its server clock, as fit-engine.ts turns it. */
function screen() {
  const serverNow = Date.now.bind(Date);
  globalThis.fetch = () =>
    Promise.resolve(
      new Response(JSON.stringify({ server_time: new Date(serverNow()).toISOString() }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  shiftableClock();
  const beat = new Heartbeat(
    (input, init) => fetch(input, init),
    () => ({ state_version: 1 }) as never,
    () => undefined,
  );
  beat.start();
  const board = () => [
    { box: "right_now", page: pageAt(beat.serverNow(), PAGE_MS, PAGES), pages: PAGES },
  ];
  const wait = async (ms: number): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms);
  };
  const page = {
    evaluate: (fn: (arg?: unknown) => unknown, arg?: unknown) =>
      Promise.resolve(fn === pagedBoxes ? board() : fn(arg)),
    waitForTimeout: wait,
  } as unknown as Page;
  return { beat, page, wait };
}

describe("the guard's page turns", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = realFetch;
    delete (globalThis as { lanstageGuardShift?: number }).lanstageGuardShift;
  });

  it("show every page, through heartbeats and the board's own turns", async () => {
    const missed: string[] = [];
    // A settle and a check of 0.5 to 3 s each (CI's take 8 to 19 s for a whole view), started
    // at every second of a heartbeat's 15.
    for (const settle of [500, 1000, 2000, 3000])
      for (const checking of [500, 1000, 2000, 3000])
        for (let start = 0; start < 15_000; start += 1000) {
          vi.setSystemTime(1_800_000_000_000 + start * 7);
          const s = screen();
          await s.wait(start);
          const later = await laterPageProblems(s.page, [], {
            turn: shiftPage,
            settle: () => s.wait(settle),
            check: async () => {
              await s.wait(checking);
              return [];
            },
          });
          s.beat.stop();
          globalThis.fetch = realFetch;
          delete (globalThis as { lanstageGuardShift?: number }).lanstageGuardShift;
          vi.useRealTimers();
          vi.useFakeTimers();
          if (later.length > 0)
            missed.push(`${settle}/${checking}/${start}: ${later[0]?.detail ?? ""}`);
        }
    expect(missed).toEqual([]);
  });

  // #1331: the "never shown" problem was covered only by the CI guard shards.
  it("names a page the guard never reached as a problem of its own", async () => {
    const page = {
      evaluate: (fn: unknown) =>
        Promise.resolve(fn === pagedBoxes ? [{ box: "right_now", page: 0, pages: PAGES }] : null),
    } as unknown as Page;
    const later = await laterPageProblems(page, [], {
      turn: () => Promise.resolve(),
      settle: () => Promise.resolve(),
      check: () => Promise.resolve([]),
    });
    expect(later).toEqual([
      expect.objectContaining({ check: "pages", box: "right_now", detail: "page 2/3, 3/3 never shown to the guard" }), // prettier-ignore
    ]);
  });
});
