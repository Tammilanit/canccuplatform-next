// @vitest-environment happy-dom
/**
 * What the hype moves on a screen (#787 D11, D13): the soft glow on a box that just changed, the
 * effects the hype lets through within the level, and the level that changes only at a turn.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { motionStyleOf } from "@lanstage/ui";
import { CHANGE_FADE_MS, CHANGE_HOLD_MS } from "../src/change-glow.js";
import { LevelGate } from "../src/level-gate.js";
import { MotionLayer, SPOTLIGHT_GAP_MS, gatingHype } from "../src/motion.js";
import type { Level } from "../src/motion.js";

const STYLE = motionStyleOf(undefined);
const T0 = Date.parse("2026-06-01T20:00:00Z");
/** A number as the renderer draws one, with its motion key (tree.ts). */
const B12 = `<b data-motion-key="n">12</b>`;
const B13 = `<b data-motion-key="n">13</b>`;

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

describe("the change glow", () => {
  let layer: MotionLayer;
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
    layer = new MotionLayer(document.body);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const glow = (box: HTMLElement) =>
    box.classList.contains("lanstage-changed")
      ? Number(box.style.getPropertyValue("--lanstage-changed"))
      : 0;

  for (const level of ["none", "calm", "lively", "party"] as Level[]) {
    it(`holds on a changed box for the hold time and fades over 10 s, at ${level}`, () => {
      const { root, box } = stage(B12);
      layer.apply(root, level, STYLE, T0);
      expect(glow(box)).toBe(0);
      box.innerHTML = B13;
      layer.apply(root, level, STYLE, T0 + 1000);
      expect(glow(box)).toBe(1);
      layer.apply(root, level, STYLE, T0 + 1000 + CHANGE_HOLD_MS);
      expect(glow(box)).toBe(1);
      layer.apply(root, level, STYLE, T0 + 1000 + CHANGE_HOLD_MS + CHANGE_FADE_MS / 2);
      expect(glow(box)).toBeCloseTo(0.5, 2);
      layer.apply(root, level, STYLE, T0 + 1000 + CHANGE_HOLD_MS + CHANGE_FADE_MS);
      expect(box.classList.contains("lanstage-changed")).toBe(false);
    });
  }

  it("comes back after a redraw in place resets the box's classes", () => {
    const { root, box } = stage(B12);
    layer.apply(root, "calm", STYLE, T0);
    box.innerHTML = B13;
    layer.apply(root, "calm", STYLE, T0 + 1000);
    box.className = "lanstage-widget lanstage-widget--stats lanstage-is-active";
    layer.apply(root, "calm", STYLE, T0 + 2000);
    expect(box.classList.contains("lanstage-changed")).toBe(true);
  });

  it("glows only for a change a new state brings, never for one the screen's clock makes", () => {
    const { root, box } = stage(B12);
    layer.apply(root, "calm", STYLE, T0, undefined, 7);
    box.innerHTML = B13;
    layer.apply(root, "calm", STYLE, T0 + 1000, undefined, 7);
    expect(box.classList.contains("lanstage-changed")).toBe(false);
    box.innerHTML = `<b data-motion-key="n">14</b>`;
    layer.apply(root, "calm", STYLE, T0 + 2000, undefined, 8);
    expect(box.classList.contains("lanstage-changed")).toBe(true);
  });

  it("never glows on the first draw or on a clock", () => {
    const { root, box } = stage(`<b data-motion-key="time">19:30</b>`, "clock");
    layer.apply(root, "lively", STYLE, T0);
    box.innerHTML = `<b data-motion-key="time">19:31</b>`;
    layer.apply(root, "lively", STYLE, T0 + 60_000);
    expect(box.classList.contains("lanstage-changed")).toBe(false);
  });

  // #1183: the tournament's updates are quiet, so its stage never glows after an update.
  for (const level of ["none", "calm", "lively", "party"] as Level[]) {
    it(`never glows on a changed tournament box, though its number still rolls, at ${level}`, () => {
      const { root, box } = stage(B12, "tournament");
      layer.apply(root, level, STYLE, T0);
      box.innerHTML = B13;
      layer.apply(root, level, STYLE, T0 + 1000);
      expect(box.classList.contains("lanstage-changed")).toBe(false);
      expect(box.querySelector("b")?.classList.contains("lanstage-fx--roll")).toBe(
        level !== "none",
      );
    });
  }
});

describe("the effects the hype lets through", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** The effect layers and moves a change plays on a box at party, with the hype's phase. */
  function played(phase: string | undefined): string[] {
    const layer = new MotionLayer(document.body);
    const { root, box } = stage(`${B12}<i>Players</i>`);
    layer.apply(root, "party", STYLE, T0, phase);
    box.innerHTML = `${B13}<i>Players</i>`;
    layer.apply(root, "party", STYLE, T0 + SPOTLIGHT_GAP_MS, phase);
    const fx = [...box.querySelectorAll(".lanstage-fx-layer")].map((e) => e.className);
    const moves = ["lanstage-fx--pop", "lanstage-fx--tilt"].filter((c) =>
      box.classList.contains(c),
    );
    const rolls = box.querySelectorAll("b.lanstage-fx--roll").length;
    root.remove();
    return [...fx, ...moves, ...(rolls > 0 ? ["roll"] : [])];
  }

  it("rolls numbers when quiet, adds the sweep while building, and the pop while live", () => {
    expect(played("quiet")).toEqual(["roll"]);
    expect(played("after")).toEqual(["roll"]);
    expect(played("building")).toEqual(["lanstage-fx-layer lanstage-fx-layer--sweep", "roll"]);
    expect(played("live")).toEqual([
      "lanstage-fx-layer lanstage-fx-layer--sweep",
      "lanstage-fx--pop",
      "roll",
    ]);
    // A server that sends no hype: the level alone decides, as before.
    expect(played(undefined)).toEqual(played("live"));
  });

  // #1396, PR #833 (motion.ts:121): the hype gated the effects of a zone that pins its level or
  // has Follow the day off too, so a zone pinned to party got no sweep, pop or burst for most of
  // the day. Such a zone keeps its own level (screen.md, step 4a): every effect it allows plays.
  it("lets a pinned zone, or one not following the day, play every effect its level allows", () => {
    const pinned = { hype: { level: 0.1, phase: "quiet" }, hype_moves_level: false };
    expect(gatingHype(pinned)).toBeUndefined();
    expect(played(gatingHype(pinned))).toEqual(played("live"));
    expect(gatingHype({ hype: { level: 0.1, phase: "quiet" }, hype_moves_level: true })).toBe(
      "quiet",
    );
    // A server that predates the flag: the hype gates, as before.
    expect(gatingHype({ hype: { level: 0.1, phase: "quiet" } })).toBe("quiet");
    expect(gatingHype(undefined)).toBeUndefined();
  });

  // #1183, the lead's clip 13: the full-screen announcement's "Posted 3 min ago" turned with the
  // minute, and a sweep crossed the card and the whole card popped.
  it("plays no sweep, pop or tilt for a change the screen's clock makes, only for a new state", () => {
    const layer = new MotionLayer(document.body);
    const { root, box } = stage("<b>Doors open</b><time>Posted 2 min ago</time>", "announcement");
    layer.apply(root, "party", STYLE, T0, "live", 7);
    box.innerHTML = "<b>Doors open</b><time>Posted 3 min ago</time>";
    layer.apply(root, "party", STYLE, T0 + SPOTLIGHT_GAP_MS, "live", 7);
    expect(box.querySelector(".lanstage-fx-layer")).toBeNull();
    expect(box.classList.contains("lanstage-fx--pop") || box.classList.contains("lanstage-fx--tilt")).toBe(false); // prettier-ignore
    box.innerHTML = "<b>Doors open now</b><time>Posted 3 min ago</time>";
    layer.apply(root, "party", STYLE, T0 + 2 * SPOTLIGHT_GAP_MS, "live", 8);
    expect(box.querySelector(".lanstage-fx-layer--sweep")).not.toBeNull();
  });
});

describe("the countdown spotlight under a changing hype", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const countdown = `<p>Final</p><time datetime="${new Date(T0 + 4 * 60_000).toISOString()}" data-lanstage-countdown>00:04:00</time>`;
  const parts = (box: Element) =>
    ["pop", "burst"].filter((p) => box.classList.contains(`lanstage-spotlight--${p}`));

  // #1328: the parts were picked again only when the level changed, so the hype going live left a
  // spotlight without its pop and burst, and the hype ending kept them.
  it("adds the pop and burst when the hype goes live, and drops them when it ends", () => {
    const layer = new MotionLayer(document.body);
    const { root, box } = stage(countdown, "countdown");
    layer.apply(root, "party", STYLE, T0, "building");
    expect(parts(box)).toEqual([]);
    layer.apply(root, "party", STYLE, T0 + 1000, "live");
    expect(parts(box)).toEqual(["pop", "burst"]);
    expect(box.parentElement?.querySelector(".lanstage-fx-layer--burst")).not.toBeNull();
    layer.apply(root, "party", STYLE, T0 + 2000, "after");
    expect(parts(box)).toEqual([]);
  });

  // #1396, PR #833 (motion.ts:204): the parts are picked again at every update, so a spotlight
  // that started while `building` takes its pop and burst once the zone keeps its own level (it
  // was pinned to party), though neither the level nor the hype's phase changed.
  it("picks the parts again at every update: a spotlight started while building, then pinned", () => {
    const layer = new MotionLayer(document.body);
    const { root, box } = stage(countdown, "countdown");
    const building = { hype: { level: 0.5, phase: "building" } };
    layer.apply(root, "party", STYLE, T0, gatingHype({ ...building, hype_moves_level: true }));
    expect(parts(box)).toEqual([]);
    layer.apply(root, "party", STYLE, T0 + 1000, gatingHype({ ...building, hype_moves_level: false })); // prettier-ignore
    expect(parts(box)).toEqual(["pop", "burst"]);
    expect(box.parentElement?.querySelector(".lanstage-fx-layer--burst")).not.toBeNull();
  });
});

describe("the level gate", () => {
  it("takes the first level at once", () => {
    expect(new LevelGate().level("party", "0", T0)).toBe("party");
  });

  it("holds a new level until the hero's next turn", () => {
    const gate = new LevelGate();
    gate.level("calm", "3", T0);
    expect(gate.level("lively", "3", T0 + 1000)).toBe("calm");
    expect(gate.level("lively", "3", T0 + 20_000)).toBe("calm");
    expect(gate.level("lively", "4", T0 + 45_000)).toBe("lively");
  });

  it("follows a level that moves back before the turn, and waits at most one turn's length", () => {
    const gate = new LevelGate();
    gate.level("calm", "3", T0);
    gate.level("lively", "3", T0 + 1000);
    expect(gate.level("calm", "3", T0 + 2000)).toBe("calm");
    gate.level("party", null, T0 + 3000);
    expect(gate.level("party", null, T0 + 3000 + 59_000)).toBe("calm");
    expect(gate.level("party", null, T0 + 3000 + 60_000)).toBe("party");
  });

  // #1491: the event's `hero_turn_seconds` (or a zone's own) may pass a minute.
  it("waits through a hero turn longer than a minute, to its end", () => {
    const gate = new LevelGate();
    gate.level("calm", "3", T0, 90_000);
    expect(gate.level("lively", "3", T0 + 1000, 90_000)).toBe("calm");
    expect(gate.level("lively", "3", T0 + 61_000, 90_000)).toBe("calm");
    expect(gate.level("lively", "4", T0 + 90_000, 90_000)).toBe("lively");
  });

  // #1541: a surge or a photo pop holds the hero on one turn for up to 300 s.
  it("waits through a hold of the hero's turn longer than a minute, to the hold's end", () => {
    const gate = new LevelGate();
    gate.level("calm", "2", T0, 45_000, T0 + 300_000);
    expect(gate.level("lively", "2", T0 + 10_000, 45_000, T0 + 300_000)).toBe("calm");
    expect(gate.level("lively", "2", T0 + 299_000, 45_000, T0 + 300_000)).toBe("calm");
    expect(gate.level("lively", "2", T0 + 300_000, 45_000, T0 + 300_000)).toBe("lively");
  });

  it("goes to none at once, and back from it at once", () => {
    const gate = new LevelGate();
    gate.level("party", "1", T0);
    expect(gate.level("none", "1", T0 + 1000)).toBe("none");
    expect(gate.level("lively", "1", T0 + 2000)).toBe("lively");
  });
});
