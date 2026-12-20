// @vitest-environment happy-dom
// Countdowns show each second once, whatever the timers' jitter and phase (#1100).
import { afterEach, describe, expect, it, vi } from "vitest";
import { Player } from "../src/player.js";
import { secondTick } from "../src/second-tick.js";
import { FakeApi, fakeNav, json, problem, screenState } from "./fake.js";
import { jitterTimers, shownValues, steps, walk } from "./jitter.js";

const T0 = Date.parse("2026-01-01T18:40:00Z");
/** Start phases across the second, the ones at its edge most of all. */
const PHASES = [0, 3, 15, 25, 40, 333, 500, 960, 980, 995, 999];

const ones = (n: number, step: number): number[] => Array<number>(n).fill(step);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("secondTick", () => {
  it.each(PHASES)(
    "counts and clocks each second once over 120 s from phase %i ms",
    async (phase) => {
      vi.useFakeTimers({ now: T0 + phase });
      jitterTimers(phase + 1);
      // The server runs 4.321 s ahead of the device; its whole seconds are the ones shown.
      const serverNow = (): number => Date.now() + 4_321;
      const target = Math.ceil(serverNow() / 1000) * 1000 + 130_000;
      let shown = { left: 0, second: 0 };
      const draw = (): void => {
        const now = serverNow();
        shown = { left: Math.ceil((target - now) / 1000), second: Math.floor(now / 1000) };
      };
      draw();
      const stop = secondTick(serverNow, draw);
      const left = shownValues<number>();
      const second = shownValues<number>();
      await walk(120_000, () => {
        left.add(shown.left);
        second.add(shown.second);
      });
      stop();
      expect(steps(left.values)).toEqual(ones(left.values.length - 1, -1));
      expect(steps(second.values)).toEqual(ones(second.values.length - 1, 1));
      expect(left.values.length).toBeGreaterThanOrEqual(120);
    },
  );

  // #1122: a timer takes whole milliseconds, so a wait of 999.5 ms fired half a millisecond early.
  it("runs once per second with a clock at x.5 ms", async () => {
    vi.useFakeTimers({ now: T0 });
    const clock = (): number => Date.now() + 0.5;
    const seconds: number[] = [];
    const stop = secondTick(clock, () => seconds.push(Math.floor(clock() / 1000)));
    await vi.advanceTimersByTimeAsync(10_000);
    stop();
    expect(seconds).toHaveLength(10);
    expect(steps(seconds)).toEqual(ones(9, 1));
  });

  it("stops: no tick runs after it", async () => {
    vi.useFakeTimers({ now: T0 });
    const run = vi.fn();
    const stop = secondTick(Date.now, run);
    await vi.advanceTimersByTimeAsync(2_100);
    expect(run).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("keeps ticking after a tick throws", async () => {
    vi.useFakeTimers({ now: T0 });
    const run = vi.fn(() => {
      throw new Error("a malformed theme");
    });
    secondTick(Date.now, run);
    await vi.advanceTimersByTimeAsync(1_100).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1_000).catch(() => undefined);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

function start(api: FakeApi): Player {
  document.body.replaceChildren();
  return new Player({ fetch: api.fetch, nav: fakeNav(), root: document.body, bundle: "1.0.0" });
}

describe("the player's countdowns under timer jitter", () => {
  it.each(PHASES)(
    "the pairing code's time left shows each second once (phase %i ms)",
    async (phase) => {
      vi.useFakeTimers({ now: T0 + phase });
      jitterTimers(phase + 7);
      const api = new FakeApi()
        .on("GET /api/screen/device/state", () => problem(401, "device_unknown"))
        .on("GET /api/tenants/current", () => json(200, { id: "alpha", name: "Demo Event" }))
        .on("POST /api/screen/pairing", () =>
          json(201, {
            pairing_id: "pr_1",
            code: "K7Q49WXP",
            expires_at: new Date(T0 + 581_000).toISOString(),
          }),
        )
        .on("GET /api/screen/pairing/pr_1", () => json(200, { status: "waiting" }));
      await start(api).start();
      const left = shownValues<number>();
      await walk(120_000, () => {
        const m = /Code expires in (\d+):(\d\d)/.exec(document.body.textContent);
        left.add(m === null ? null : Number(m[1]) * 60 + Number(m[2]));
      });
      expect(steps(left.values)).toEqual(ones(left.values.length - 1, -1));
      expect(left.values.length).toBeGreaterThanOrEqual(120);
    },
  );

  it.each(PHASES)('identify\'s "N s left" shows each second once (phase %i ms)', async (phase) => {
    vi.useFakeTimers({ now: T0 + phase });
    jitterTimers(phase + 11);
    const api = new FakeApi().on("GET /api/screen/device/state", () => json(200, screenState()));
    await start(api).start();
    await vi.advanceTimersByTimeAsync(0);
    // Eight cards back to back, 120 s, each sent at a phase the last one drifted on to.
    for (let card = 0; card < 8; card++) {
      const expires = new Date(Date.now() + 60_000).toISOString();
      api.send("command", { command: "identify", expires_at: expires });
      await vi.advanceTimersByTimeAsync(0);
      const left = shownValues<number>();
      await walk(15_100, () => {
        const m = /(\d+) s left/.exec(document.body.textContent);
        left.add(m === null ? null : Number(m[1]));
      });
      expect(left.values).toEqual(Array.from({ length: 15 }, (_, i) => 15 - i));
      expect(document.querySelector(".lanstage-identify")).toBeNull();
      await vi.advanceTimersByTimeAsync(137 * (card + 1));
    }
  });
});
