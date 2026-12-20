// @vitest-environment happy-dom
// Smooth progress bars (#922): a bar knows its start and end, so between the screen's whole-second
// ticks each animation frame moves it on the screen's own clock, never in once-a-second steps; a
// re-sync (a new state, a clock corrected a little back) never jumps it back within its span.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { glideFrame, holdGlide, setGlide } from "../src/glide.js";
import { Screen } from "../src/screen.js";
import type { Region } from "../src/state.js";
import { screenState } from "./fake.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");
const P = "--lanstage-progress";

function bar(): { root: HTMLElement; el: HTMLElement } {
  const root = document.createElement("main");
  const el = document.createElement("span");
  root.append(el);
  return { root, el };
}

describe("a gliding bar", () => {
  it("fills from its start to its end, between ticks too", () => {
    const { root, el } = bar();
    setGlide(el, P, T0, T0 + 10_000, T0 + 5000);
    expect(el.style.getPropertyValue(P)).toBe("0.5");
    glideFrame(root, T0 + 5250);
    expect(el.style.getPropertyValue(P)).toBe("0.525");
    glideFrame(root, T0 + 5500);
    expect(el.style.getPropertyValue(P)).toBe("0.55");
    glideFrame(root, T0 + 12_000);
    expect(el.style.getPropertyValue(P)).toBe("1");
  });

  it("empties instead where it counts what is left", () => {
    const { root, el } = bar();
    setGlide(el, "--lanstage-left", T0, T0 + 10_000, T0 + 2500, "left");
    expect(el.style.getPropertyValue("--lanstage-left")).toBe("0.75");
    glideFrame(root, T0 + 5000);
    expect(el.style.getPropertyValue("--lanstage-left")).toBe("0.5");
  });

  it("never steps back within its span, and starts a new span where that one is", () => {
    const { root, el } = bar();
    setGlide(el, P, T0, T0 + 10_000, T0 + 6000);
    glideFrame(root, T0 + 5900);
    expect(el.style.getPropertyValue(P)).toBe("0.6");
    setGlide(el, P, T0, T0 + 10_000, T0 + 5950);
    expect(el.style.getPropertyValue(P)).toBe("0.6");
    // The next turn: a new span, which starts empty.
    setGlide(el, P, T0 + 10_000, T0 + 20_000, T0 + 10_000);
    expect(el.style.getPropertyValue(P)).toBe("0");
  });

  // #1328: a clock that ran ahead (a device stepped forward until the next heartbeat) left the bar
  // at the highest share it drew, wrong by the whole jump, until its span ended.
  it("follows a clock corrected far back, holding only for a small step back", () => {
    const { root, el } = bar();
    setGlide(el, P, T0, T0 + 100_000, T0 + 80_000);
    expect(el.style.getPropertyValue(P)).toBe("0.8");
    glideFrame(root, T0 + 30_000);
    expect(el.style.getPropertyValue(P)).toBe("0.3");
    glideFrame(root, T0 + 31_000);
    expect(el.style.getPropertyValue(P)).toBe("0.31");
    const left = bar();
    setGlide(left.el, "--lanstage-left", T0, T0 + 100_000, T0 + 80_000, "left");
    glideFrame(left.root, T0 + 30_000);
    expect(left.el.style.getPropertyValue("--lanstage-left")).toBe("0.7");
  });

  it("stays where it is held", () => {
    const { root, el } = bar();
    setGlide(el, P, T0, T0 + 10_000, T0 + 5000);
    holdGlide(el, P, 1);
    glideFrame(root, T0 + 6000);
    expect(el.style.getPropertyValue(P)).toBe("1");
  });
});

describe("the screen's bars between ticks", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 + 4000 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("moves the hero's rotation line on every frame, not once a second", async () => {
    const view = { qr: null, stale: false, empty: false };
    const hero: Region = {
      id: "hero",
      role: "hero",
      area: { column: 1, row: 1, columns: 6, rows: 6 },
      layer: 0,
      rotation: "sequence",
      order: [0, 1],
      cycle_started_at: new Date(T0).toISOString(),
      idle: "logo",
      idle_view: null,
      widgets: [
        { widget: "ticker", template: null, dwell_seconds: 10, view: { ...view, text: "a" } },
        { widget: "ticker", template: null, dwell_seconds: 10, view: { ...view, text: "b" } },
      ],
      claim: null,
    };
    const screen = new Screen({ serverNow: () => Date.now(), reducedMotion: () => false });
    const root = screen.draw(
      screenState({
        layout: { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } },
        regions: [hero],
      }),
    );
    screen.start();
    const marks = root.querySelector<HTMLElement>(".lanstage-rotation");
    expect(marks?.style.getPropertyValue(P)).toBe("0.4");
    await vi.advanceTimersByTimeAsync(500);
    expect(Number(marks?.style.getPropertyValue(P))).toBeCloseTo(0.45, 2);
    screen.stop();
  });
});
