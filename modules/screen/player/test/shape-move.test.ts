// @vitest-environment happy-dom
/**
 * The calm move (#1496 D6; player/src/shape-move.ts): a new state that gives the boxes other
 * areas on the same grid keeps them and moves them from their old rects; boxes that leave fade
 * out, boxes that join fade in after the move, and at level `none` nothing moves. happy-dom lays
 * nothing out, so each box's rect is its grid area in 100 px cells, and `animate` is recorded.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CHANGE_GAP_MS, Choreographer } from "../src/pacing.js";
import { Screen } from "../src/screen.js";
import { MOVE_MS, STILL_FADE_MS } from "../src/shape-move.js";
import type { Area, Region } from "../src/state.js";
import { screenState } from "./fake.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");

interface Call {
  el: Element;
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
  finish: () => void;
}
let calls: Call[] = [];
const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
const saved = { animate: proto.animate, rect: proto.getBoundingClientRect };

beforeEach(() => {
  calls = [];
  proto.animate = function (this: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
    const anim = { onfinish: null as null | (() => void) };
    calls.push({ el: this, frames, options, finish: () => anim.onfinish?.() });
    return anim;
  };
  // A region's rect is its grid-area in 100 px cells: "row / column / span rows / span columns".
  proto.getBoundingClientRect = function (this: HTMLElement) {
    const m = /^(\d+) \/ (\d+) \/ span (\d+) \/ span (\d+)$/.exec(this.style.getPropertyValue("grid-area")); // prettier-ignore
    const [row, column, rows, columns] = (m?.slice(1) ?? ["1", "1", "0", "0"]).map(Number) as [number, number, number, number]; // prettier-ignore
    const r = { left: (column - 1) * 100, top: (row - 1) * 100, width: columns * 100, height: rows * 100 }; // prettier-ignore
    return { ...r, x: r.left, y: r.top, right: r.left + r.width, bottom: r.top + r.height } as DOMRect; // prettier-ignore
  };
});
afterEach(() => {
  proto.animate = saved.animate;
  proto.getBoundingClientRect = saved.rect;
});

function region(id: string, area: Area): Region {
  return {
    id,
    role: id === "hero" ? "hero" : "rail",
    area,
    layer: 0,
    rotation: "sequence",
    order: [0],
    cycle_started_at: new Date(T0).toISOString(),
    idle: "logo",
    idle_view: null,
    widgets: [{ widget: "clock", template: null, dwell_seconds: 30, view: { qr: null, stale: false, empty: false } }], // prettier-ignore
    claim: null,
  };
}

const state = (layoutId: string, regions: Region[], level = "lively", rows = 12) =>
  screenState({
    layout: { id: layoutId, aspect: "16:9", grid: { columns: 12, rows } },
    regions,
    display: { motion_level: level, drift: false } as never,
  });

const ONE_BIG = [region("hero", { column: 1, row: 2, columns: 8, rows: 10 }), region("rail", { column: 9, row: 2, columns: 4, rows: 6 }), region("venue_rail", { column: 9, row: 8, columns: 4, rows: 4 })]; // prettier-ignore
const BUSY = [region("hero", { column: 1, row: 2, columns: 8, rows: 6 }), region("rail", { column: 9, row: 2, columns: 4, rows: 6 }), region("online", { column: 1, row: 8, columns: 4, rows: 4 })]; // prettier-ignore

const moveOf = (el: Element) =>
  calls.find((c) => c.el === el && c.frames.some((f) => typeof f.transform === "string"));
const host = (reduced = false) => ({ serverNow: () => T0, reducedMotion: () => reduced });
const box = (root: HTMLElement, id: string) =>
  root.querySelector<HTMLElement>(`.lanstage-region--${id}:not([data-leaving])`);

describe("a shape change on the same grid", () => {
  it("keeps the screen and the boxes that stay, and moves a resized box from its old rect", () => {
    const screen = new Screen(host());
    const root = screen.draw(state("pulse", ONE_BIG));
    const hero = box(root, "hero");
    calls = [];
    expect(screen.draw(state("busy", BUSY))).toBe(root);
    expect(root.classList.contains("lanstage-layout--busy")).toBe(true);
    expect(root.classList.contains("lanstage-layout--pulse")).toBe(false);
    expect(box(root, "hero")).toBe(hero);
    const move = moveOf(hero as HTMLElement);
    // From 8×10 cells to 8×6: the old rect is 10/6 as tall, at the same corner.
    expect(move?.frames[0]?.transform).toBe("translate(0px, 0px) scale(1, 1.6666666666666667)");
    expect(move?.frames.at(-1)?.transform).toBe("none");
    expect(move?.options.duration).toBe(MOVE_MS);
    // The rail kept its area: it does not move.
    expect(moveOf(box(root, "rail") as HTMLElement)).toBeUndefined();
  });

  it("takes the content out for the move, so text is never seen scaled", () => {
    const screen = new Screen(host());
    const root = screen.draw(state("pulse", ONE_BIG));
    calls = [];
    screen.draw(state("busy", BUSY));
    const hero = box(root, "hero") as HTMLElement;
    const content = calls.filter((c) => c.el.parentElement === hero);
    expect(content.length).toBeGreaterThan(0);
    for (const c of content) {
      expect(c.frames[0]?.opacity).toBe(0);
      expect(c.frames.some((f) => f.transform !== undefined)).toBe(false);
    }
  });

  it("fades a leaving box out and removes it, and fades a joining one in after the move", () => {
    const screen = new Screen(host());
    const root = screen.draw(state("pulse", ONE_BIG));
    const venue = box(root, "venue_rail") as HTMLElement;
    calls = [];
    screen.draw(state("busy", BUSY));
    expect(venue.hasAttribute("data-leaving")).toBe(true);
    const out = calls.find((c) => c.el === venue);
    expect(out?.frames.map((f) => f.opacity)).toEqual([1, 0]);
    out?.finish();
    expect(venue.isConnected).toBe(false);
    const online = calls.find((c) => c.el === box(root, "online"));
    expect(online?.frames.map((f) => f.opacity)).toEqual([0, 1]);
    expect(online?.options.delay).toBe(MOVE_MS);
  });

  it("moves nothing at level none or under reduced motion: the box fades in at its new place", () => {
    for (const [level, reduced] of [
      ["none", false],
      ["lively", true],
    ] as const) {
      const screen = new Screen(host(reduced));
      const root = screen.draw(state("pulse", ONE_BIG, level));
      calls = [];
      screen.draw(state("busy", BUSY, level));
      expect(calls.some((c) => c.frames.some((f) => f.transform !== undefined))).toBe(false);
      const hero = calls.find((c) => c.el === box(root, "hero"));
      expect(hero?.frames.map((f) => f.opacity)).toEqual([0, 1]);
      expect(hero?.options.duration).toBe(STILL_FADE_MS);
    }
  });

  it("starts over on another grid, with nothing to move", () => {
    const screen = new Screen(host());
    const root = screen.draw(state("pulse", ONE_BIG));
    calls = [];
    expect(screen.draw(state("tall", BUSY, "lively", 16))).not.toBe(root);
    expect(calls.some((c) => c.frames.some((f) => f.transform !== undefined))).toBe(false);
  });

  it("leaves a state with the same areas alone", () => {
    const screen = new Screen(host());
    screen.draw(state("pulse", ONE_BIG));
    calls = [];
    screen.draw(state("pulse", ONE_BIG));
    expect(calls).toEqual([]);
  });
});

describe("the choreographer around a shape's move", () => {
  it("holds the boxes' turns for the gap after the move", () => {
    const c = new Choreographer();
    c.hold(T0);
    expect(c.release(["rail"], T0 + CHANGE_GAP_MS - 1)).toBeNull();
    expect(c.release(["rail"], T0 + CHANGE_GAP_MS)).toBe("rail");
  });
});
