// @vitest-environment happy-dom
// The motion level a screen draws changes only at a turn of the hero (level-gate.ts, #787 D13),
// also one longer than a minute (#1491) and a queue jump's hold (#1541).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Screen } from "../src/screen.js";
import { SCREEN_T0 as T0, region, state, widget } from "./fake.js";

let reduced = false;
const host = { serverNow: () => Date.now(), reducedMotion: () => reduced };
const advance = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
};

// #1491: a new level waits for the hero's turn (level-gate.ts), also one longer than a minute.
describe("the motion level at a long hero turn", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
    reduced = false;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("changes at the hero's next turn of 90 s, not a minute after the change came", async () => {
    const hero = region("hero", {
      order: [0, 1],
      widgets: [widget("ticker", { text: "one" }, 90), widget("ticker", { text: "two" }, 90)],
    });
    const at = (motion_level: string) =>
      state([hero], { display: { motion: "moderate", drift: false, motion_level } });
    const screen = new Screen(host);
    screen.draw(at("calm"));
    screen.start();
    await advance(1000);
    screen.draw(at("lively"));
    await advance(61_000);
    expect(screen.root.dataset.motion).toBe("calm");
    await advance(29_000);
    expect(screen.root.dataset.motion).toBe("moderate");
    screen.stop();
  });

  it("waits no longer for a widget outside the rotation, however long its dwell", async () => {
    // Not in `order`: switched off, empty or a chip, so it never gets a turn to wait for.
    const hero = region("hero", {
      order: [0],
      widgets: [widget("ticker", { text: "one" }, 45), widget("ticker", { text: "off" }, 600)],
    });
    const at = (motion_level: string) =>
      state([hero], { display: { motion: "moderate", drift: false, motion_level } });
    const screen = new Screen(host);
    screen.draw(at("calm"));
    screen.start();
    await advance(1000);
    screen.draw(at("lively"));
    await advance(58_000);
    expect(screen.root.dataset.motion).toBe("calm");
    await advance(4_000);
    expect(screen.root.dataset.motion).toBe("moderate");
    screen.stop();
  });
});

// #1541: a queue jump holds the hero on one turn, a surge up to `hot_game_seconds` (300 s).
describe("the motion level while a surge holds the hero", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
    reduced = false;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("changes when the surge's hold ends, not a minute after the change came", async () => {
    const surge = {
      game: { id: "g_demo", name: "Demo Racer", cover_url: null },
      players: 9,
      since: new Date(T0).toISOString(),
      hold_until: new Date(T0 + 300_000).toISOString(),
    };
    const hero = region("hero", {
      rotation: "director",
      order: [0, 1],
      widgets: [widget("ticker", { text: "one" }, 45), widget("hot_game", surge, 45)],
    });
    const at = (motion_level: string) =>
      state([hero], { display: { motion: "moderate", drift: false, motion_level } });
    const screen = new Screen(host);
    screen.draw(at("calm"));
    screen.start();
    await advance(10_000);
    screen.draw(at("lively"));
    await advance(200_000);
    expect(screen.root.dataset.motion).toBe("calm");
    await advance(92_000);
    expect(screen.root.dataset.motion).toBe("moderate");
    screen.stop();
  });
});
