// @vitest-environment happy-dom
// The zone's smoothness (#922; contracts/screen.md, Motion and burn-in drift): every transition is
// slower and softer by default, and the setting scales their durations and easing together, on
// top of the level and the theme. Reduced motion and the level `none` keep their 400 ms fade.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fadeMs, SMOOTHNESS } from "../src/smoothness.js";
import { Screen } from "../src/screen.js";
import type { Region, ScreenState } from "../src/state.js";
import { screenState } from "./fake.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");

const widget = (text: string) => ({
  widget: "ticker",
  template: null,
  dwell_seconds: 5,
  view: { qr: null, stale: false, empty: false, text },
});
const rail: Region = {
  id: "rail",
  role: "rail",
  area: { column: 1, row: 1, columns: 12, rows: 1 },
  layer: 0,
  rotation: "sequence",
  order: [0, 1],
  cycle_started_at: new Date(T0).toISOString(),
  idle: "logo",
  idle_view: null,
  widgets: [widget("one"), widget("two")],
  claim: null,
};

function state(display: Record<string, unknown>): ScreenState {
  return screenState({
    layout: { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } },
    regions: [rail],
    display: { motion: "moderate", drift: false, ...display } as ScreenState["display"],
  });
}

let reduced = false;
const host = { serverNow: () => Date.now(), reducedMotion: () => reduced };
const shown = (root: HTMLElement) =>
  [...root.querySelectorAll(".canccu-region--rail .canccu-widget__line")].map((l) => l.textContent);

describe("the zone's smoothness", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
    reduced = false;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is calmer by default than the quick fade the screens had, and scales it", () => {
    expect(fadeMs("moderate", "quick")).toBe(1200);
    expect(fadeMs("moderate", undefined)).toBe(fadeMs("moderate", "smooth"));
    expect(fadeMs("moderate", "smooth")).toBeGreaterThan(1200);
    expect(fadeMs("calm", "very_smooth")).toBeGreaterThan(fadeMs("calm", "smooth"));
    expect(fadeMs("moderate", "silky")).toBe(fadeMs("moderate", "smooth"));
  });

  it("never stretches the 400 ms fade of `none` and reduced motion", () => {
    for (const s of ["quick", "smooth", "very_smooth"]) expect(fadeMs("none", s)).toBe(400);
  });

  it("puts its factor and easing on the screen for the CSS, `smooth` while unset", () => {
    const root = new Screen(host).draw(state({}));
    const smooth = SMOOTHNESS.smooth;
    expect(root.style.getPropertyValue("--canccu-smoothness")).toBe(String(smooth.factor));
    expect(root.style.getPropertyValue("--canccu-smooth-ease")).toBe(smooth.ease);
    expect(root.dataset.smoothness).toBe("smooth");
    const quick = new Screen(host).draw(state({ smoothness: "quick" }));
    expect(quick.style.getPropertyValue("--canccu-smoothness")).toBe("1");
    expect(quick.dataset.smoothness).toBe("quick");
  });

  it("keeps the outgoing widget until the longer fade is done", async () => {
    const screen = new Screen(host);
    const root = screen.draw(state({ smoothness: "very_smooth" }));
    screen.start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(shown(root)).toEqual(["one", "two"]);
    await vi.advanceTimersByTimeAsync(1200);
    expect(shown(root)).toEqual(["one", "two"]);
    await vi.advanceTimersByTimeAsync(fadeMs("moderate", "very_smooth") - 1200);
    expect(shown(root)).toEqual(["two"]);
    screen.stop();
  });
});
