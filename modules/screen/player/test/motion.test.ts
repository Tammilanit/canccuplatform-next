// @vitest-environment happy-dom
/**
 * The motion vocabulary on the screen (contracts/theming.md, Motion vocabulary). Each value carries
 * the motion key the renderer gives it (tree.ts, #1397), as the layer animates only those.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { motionStyleOf } from "@lanstage/ui";
import { MotionLayer, SPOTLIGHT_GAP_MS, spotlightParts } from "../src/motion.js";
import type { Level } from "../src/motion.js";
import { setTimes } from "../src/times.js";

const STYLE = motionStyleOf(undefined);
const T0 = Date.parse("2026-06-01T20:00:00Z");

/** One region holding one shown box with the given inner HTML. */
function stage(inner: string, type = "stats"): { root: HTMLElement; box: HTMLElement } {
  const root = document.createElement("main");
  const region = document.createElement("div");
  region.className = "lanstage-region";
  const box = document.createElement("div");
  box.className = `lanstage-widget lanstage-widget--${type} lanstage-is-active`;
  box.innerHTML = inner;
  region.append(box);
  root.append(region);
  document.body.append(root);
  return { root, box };
}

describe("the motion layer", () => {
  let layer: MotionLayer;
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.className = "lanstage-surface--screen";
    document.body.replaceChildren();
    layer = new MotionLayer(document.body);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("names the level and the pack on <body>, one of each", () => {
    const { root } = stage("");
    layer.apply(root, "party", { ...STYLE, pack: "arcade" }, T0);
    expect([...document.body.classList]).toEqual([
      "lanstage-surface--screen",
      "lanstage-motion--party",
      "lanstage-motion-pack--arcade",
    ]);
    layer.apply(root, "calm", STYLE, T0);
    expect([...document.body.classList].sort()).toEqual([
      "lanstage-motion--calm",
      "lanstage-motion-pack--standard",
      "lanstage-surface--screen",
    ]);
  });

  it("rolls a changed number and flaps a changed time, never on the first draw", () => {
    const { root, box } = stage(
      "<b data-motion-key='n'>12</b><span data-motion-key='t'>19:30</span><i>Players</i>",
    );
    layer.apply(root, "calm", STYLE, T0);
    expect(box.querySelector(".lanstage-fx")).toBeNull();
    box.innerHTML =
      "<b data-motion-key='n'>13</b><span data-motion-key='t'>19:45</span><i>Players</i>";
    layer.apply(root, "calm", STYLE, T0 + 1000);
    expect(box.querySelector("b")?.className).toBe("lanstage-fx lanstage-fx--roll");
    expect(box.querySelector("span")?.className).toBe("lanstage-fx lanstage-fx--flap");
    expect(box.querySelector("i")?.className).toBe("");
    vi.advanceTimersByTime(700);
    expect(box.querySelector("b")?.className).toBe("");
  });

  it("rolls a changed decimal: only `:` separates a time", () => {
    const { root, box } = stage("<b data-motion-key='n'>12.50</b>");
    layer.apply(root, "calm", STYLE, T0);
    box.innerHTML = "<b data-motion-key='n'>13.75</b>";
    layer.apply(root, "calm", STYLE, T0 + 1000);
    expect(box.querySelector("b")?.className).toBe("lanstage-fx lanstage-fx--roll");
  });

  it("plays nothing at none, nor on a clock, nor on a running countdown", () => {
    const { root, box } = stage("<b data-motion-key='n'>12</b>");
    layer.apply(root, "none", STYLE, T0);
    box.innerHTML = "<b data-motion-key='n'>13</b>";
    layer.apply(root, "none", STYLE, T0 + 1000);
    expect(box.querySelector(".lanstage-fx")).toBeNull();
    const clock = stage("<b data-motion-key='n'>20:00</b>", "clock");
    layer.apply(clock.root, "party", STYLE, T0);
    clock.box.innerHTML = "<b data-motion-key='n'>20:01</b>";
    layer.apply(clock.root, "party", STYLE, T0 + 60_000);
    expect(clock.box.querySelector(".lanstage-fx")).toBeNull();
  });

  it("sweeps a changed box at lively, one spotlight every 10 seconds, the next waiting its turn", () => {
    const a = stage("<b data-motion-key='n'>1</b>");
    const b = stage("<b data-motion-key='n'>1</b>");
    const root = document.body;
    layer.apply(root, "lively", STYLE, T0);
    a.box.innerHTML = "<b data-motion-key='n'>2</b>";
    layer.apply(root, "lively", STYLE, T0 + 1000);
    expect(a.box.querySelector(".lanstage-fx-layer--sweep")).not.toBeNull();
    b.box.innerHTML = "<b data-motion-key='n'>2</b>";
    layer.apply(root, "lively", STYLE, T0 + 2000);
    expect(b.box.querySelector(".lanstage-fx-layer--sweep")).toBeNull();
    layer.apply(root, "lively", STYLE, T0 + 1000 + SPOTLIGHT_GAP_MS);
    expect(b.box.querySelector(".lanstage-fx-layer--sweep")).not.toBeNull();
    // No sweep at calm: only the values change.
    const c = stage("<b data-motion-key='n'>1</b>");
    layer.apply(root, "calm", STYLE, T0 + 60_000);
    c.box.innerHTML = "<b data-motion-key='n'>5</b>";
    layer.apply(root, "calm", STYLE, T0 + 80_000);
    expect(c.box.querySelector(".lanstage-fx-layer--sweep")).toBeNull();
  });

  it("adds a pop or a tilt after the sweep at party", () => {
    const { root, box } = stage("<b data-motion-key='n'>1</b>");
    layer.apply(root, "party", STYLE, T0);
    box.innerHTML = "<b data-motion-key='n'>2</b>";
    layer.apply(root, "party", STYLE, T0 + 1000);
    expect(box.classList.contains("lanstage-fx--pop")).toBe(true);
  });

  const countdown = (startsIn: number) =>
    `<p>Final</p><time datetime="${new Date(T0 + startsIn).toISOString()}" data-lanstage-countdown>00:04:00</time>`;

  it("spotlights the countdown in its last five minutes, as the level draws it", () => {
    const level = (l: Level, startsIn: number) => {
      document.body.replaceChildren();
      layer = new MotionLayer(document.body);
      const { root, box } = stage(countdown(startsIn), "countdown");
      layer.apply(root, l, STYLE, T0);
      return [...box.classList].filter((c) => c.startsWith("lanstage-spotlight")).sort();
    };
    expect(level("lively", 6 * 60_000)).toEqual([]);
    expect(level("none", 4 * 60_000)).toEqual([
      "lanstage-spotlight",
      "lanstage-spotlight--outline",
    ]);
    expect(level("calm", 4 * 60_000)).toEqual([
      "lanstage-spotlight",
      "lanstage-spotlight--outline",
    ]);
    expect(level("lively", 4 * 60_000)).toEqual([
      "lanstage-spotlight",
      "lanstage-spotlight--glow",
      "lanstage-spotlight--trace",
    ]);
    expect(level("party", 4 * 60_000)).toContain("lanstage-spotlight--burst");
    expect(document.querySelector(".lanstage-fx-layer--burst")).not.toBeNull();
  });

  it("spotlights from the event's spotlight_lead_minutes (#1486); 0: never", () => {
    const lit = (startsIn: number) => {
      document.body.replaceChildren();
      layer = new MotionLayer(document.body);
      const { root, box } = stage(countdown(startsIn), "countdown");
      layer.apply(root, "lively", STYLE, T0);
      return box.classList.contains("lanstage-spotlight");
    };
    try {
      setTimes({ spotlight_lead_minutes: 10 });
      expect(lit(8 * 60_000)).toBe(true);
      setTimes({ spotlight_lead_minutes: 0 });
      expect(lit(60_000)).toBe(false);
    } finally {
      setTimes(undefined);
    }
    expect(lit(8 * 60_000)).toBe(false);
  });

  it("plays the ring burst once per countdown, not again when its box comes back", () => {
    const bursts = () => document.querySelectorAll(".lanstage-fx-layer--burst").length;
    const { root, box } = stage(countdown(4 * 60_000), "countdown");
    layer.apply(root, "party", STYLE, T0);
    expect(bursts()).toBe(1);
    vi.advanceTimersByTime(1000);
    // The rotation shows another box, then the countdown again, past the 10-second gap.
    box.classList.remove("lanstage-is-active");
    layer.apply(root, "party", STYLE, T0 + 5_000);
    box.classList.add("lanstage-is-active");
    layer.apply(root, "party", STYLE, T0 + 20_000);
    expect(box.classList.contains("lanstage-spotlight--burst")).toBe(true);
    expect(bursts()).toBe(0);
    // Another countdown has a burst of its own; its box is drawn again, which resets its classes.
    box.className = "lanstage-widget lanstage-widget--countdown lanstage-is-active";
    box.innerHTML = countdown(6 * 60_000);
    layer.apply(root, "party", STYLE, T0 + 80_000);
    expect(bursts()).toBe(1);
  });

  it("starts the spotlight only once its box has begun to fade in", () => {
    const { root, box } = stage(countdown(4 * 60_000), "countdown");
    box.classList.add("lanstage-slot--in");
    layer.apply(root, "lively", STYLE, T0);
    expect(box.classList.contains("lanstage-spotlight")).toBe(false);
    box.classList.remove("lanstage-slot--in");
    layer.apply(root, "lively", STYLE, T0 + 250);
    expect(box.classList.contains("lanstage-spotlight")).toBe(true);
  });

  it("ends the spotlight at the start, and holds sweeps back while it lasts", () => {
    const cd = stage(countdown(4 * 60_000), "countdown");
    const other = stage("<b data-motion-key='n'>1</b>");
    layer.apply(document.body, "lively", STYLE, T0);
    other.box.innerHTML = "<b data-motion-key='n'>2</b>";
    layer.apply(document.body, "lively", STYLE, T0 + 20_000);
    expect(other.box.querySelector(".lanstage-fx-layer--sweep")).toBeNull();
    layer.apply(document.body, "lively", STYLE, T0 + 4 * 60_000);
    expect(cd.box.classList.contains("lanstage-spotlight")).toBe(false);
    expect(other.box.querySelector(".lanstage-fx-layer--sweep")).not.toBeNull();
  });

  it("picks the lively spotlight from the theme", () => {
    expect(spotlightParts("lively", { ...STYLE, spotlight: "glow" })).toEqual(["glow"]);
    expect(spotlightParts("party", { ...STYLE, spotlight: "trace" })).toEqual([
      "trace",
      "pop",
      "burst",
    ]);
    expect(motionStyleOf({ speed: "faster", pack: "wild" })).toEqual({ ...STYLE, speed: "faster" });
  });
});
