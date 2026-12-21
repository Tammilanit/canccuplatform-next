// @vitest-environment happy-dom
/**
 * A tick reads the effects' layers after the boxes are fitted and placed (#1331): read before
 * them, a celebration drawn or resized in that tick drew nothing, or at its old size, until the
 * next tick, and at motion `none` printed its still at the old size.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScreenState } from "../player/src/state.js";

const calls: string[] = [];
vi.mock("../player/src/fx.js", async (real) => ({
  ...(await real<typeof import("../player/src/fx.js")>()),
  syncEffects: () => calls.push("syncEffects"),
}));
vi.mock("../player/src/fit-engine.js", async (real) => {
  const own = await real<typeof import("../player/src/fit-engine.js")>();
  return {
    ...own,
    fitAll: (...args: Parameters<typeof own.fitAll>) => {
      calls.push("fitAll");
      own.fitAll(...args);
    },
  };
});

const { Screen } = await import("../player/src/screen.js");
const NOW = Date.parse("2026-01-01T12:00:00Z");

const STATE = {
  state_version: 1,
  time: new Date(NOW).toISOString(),
  tenant: { id: "demo", name: "Demo Event", time_zone: "UTC", status: "live" },
  device: { id: "dv_1", name: "Hall left", mirror: false },
  zone: { key: "main", name: "Main hall", epoch: "e1" },
  bundle: { version: "1.0.0" },
  theme: { revision: 1, tokens_css_url: null, css_url: null, logo_url: null, templates: [] },
  layout: { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } },
  regions: [],
  ticker: null,
  display: { motion: "calm", drift: false },
} as unknown as ScreenState;

describe("the effects' layers on a tick", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("are read after the last fit of the tick", () => {
    vi.useFakeTimers({ now: NOW });
    const screen = new Screen({ serverNow: () => Date.now(), reducedMotion: () => false });
    screen.draw(STATE);
    calls.length = 0;
    screen.tick();
    expect(calls).toContain("syncEffects");
    expect(calls.lastIndexOf("fitAll")).toBeLessThan(calls.indexOf("syncEffects"));
  });
});
