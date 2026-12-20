// @vitest-environment happy-dom
import type { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { crowded, drawnWhole } from "./stack/dashboard.mjs";

const at = (left: number, right: number, top = 0, bottom = 100) => ({ left, right, top, bottom });

describe("crowded", () => {
  it("passes statistics on one line with a real gap between them", () => {
    expect(crowded([[at(0, 150), at(180, 300), at(330, 420)]], 11)).toEqual([]);
  });

  it("names a number that runs into the next one, as in equal columns", () => {
    expect(crowded([[at(0, 184), at(187, 350), at(380, 500)]], 11)).toEqual([
      "box 1, items 1 and 2: 3 px apart",
    ]);
  });

  it("names labels drawn over the next numbers, box by box", () => {
    const strip = [at(0, 295), at(190, 420), at(379, 568)];
    expect(crowded([strip, [at(0, 100)], strip], 11)).toEqual([
      "box 1, items 1 and 2: -105 px apart",
      "box 1, items 2 and 3: -41 px apart",
      "box 3, items 1 and 2: -105 px apart",
      "box 3, items 2 and 3: -41 px apart",
    ]);
  });

  it("lets a statistic wrapped to a line of its own sit under another", () => {
    expect(crowded([[at(0, 300), at(320, 500), at(0, 120, 110, 210)]], 11)).toEqual([]);
  });

  it("lets a wrapped statistic's content box overlap the row above by a few pixels", () => {
    expect(
      crowded([[at(0, 188, 0, 171), at(280, 465, 0, 171), at(170, 292, 160, 293)]], 11),
    ).toEqual([]);
  });

  it("still names one that shares most of its height with the next", () => {
    expect(crowded([[at(0, 188, 0, 171), at(170, 292, 40, 173)]], 11)).toEqual([
      "box 1, items 1 and 2: -18 px apart",
    ]);
  });
});

const doc = (globalThis as unknown as Window).document;

/** A layout's regions as the player draws them; `rail` and `hero` hold the given widget classes. */
const drawn = (rail: string[], hero: string[] = [""]) => {
  const box = (role: string, widgets: string[]) =>
    `<div class="lanstage-region lanstage-region--${role}">${widgets.map((c) => `<div class="lanstage-widget ${c}"><p>x</p></div>`).join("")}</div>`;
  doc.body.innerHTML = `<div class="lanstage-layout">${box("hero", hero)}${box("rail", rail)}</div>`;
  return doc;
}; // prettier-ignore

/**
 * Stubs what happy-dom does not run: an element's animations, each with its iterations, all in
 * `playState`. `inside` ones run in its descendants, so only `getAnimations({ subtree: true })`
 * sees them.
 */
const animating = (
  sel: string,
  iterations: number[],
  inside = false,
  playState = "running",
  duration = 600,
) => {
  const el = doc.querySelector(sel) as unknown as { getAnimations: unknown };
  const list = iterations.map((n) => ({
    playState,
    effect: { getTiming: () => ({ iterations: n, duration }) },
  }));
  el.getAnimations = (o?: { subtree?: boolean }) => (inside && o?.subtree !== true ? [] : list);
};

describe("drawnWhole", () => {
  it("passes a frame without regions", () => {
    doc.body.innerHTML = `<div class="lanstage-frame lanstage-frame--unassigned"></div>`;
    expect(drawnWhole(doc)).toBe(true);
  });

  it("passes a rail and a hero showing one widget each, with no fade running", () => {
    expect(drawnWhole(drawn(["lanstage-is-active"]))).toBe(true);
  });

  it("waits while any region is mid-crossfade, not only the rail (#535)", () => {
    expect(drawnWhole(drawn([""], ["lanstage-slot--out", "lanstage-slot--in"]))).toBe(false);
    expect(drawnWhole(drawn(["lanstage-slot--in"]))).toBe(false);
  });

  it("waits while the rail draws two widgets", () => {
    expect(drawnWhole(drawn(["", ""]))).toBe(false);
  });

  it("waits while anything inside the rail's widget animates, a motion-layer flap too", () => {
    drawn(["lanstage-is-active"]);
    animating(".lanstage-region--rail .lanstage-widget", [1], true);
    expect(drawnWhole(doc)).toBe(false);
  });

  it("passes endless animations, a ticker's crawl or a spotlight's glow, which never end", () => {
    drawn(["lanstage-is-active"]);
    animating(".lanstage-region--rail .lanstage-widget", [Infinity]);
    expect(drawnWhole(doc)).toBe(true);
  });

  it("passes a run of show's turn line, which fills across its page's whole hold (#1088)", () => {
    drawn(["lanstage-is-active"]);
    animating(".lanstage-region--rail .lanstage-widget", [1], true, "running", 12_000);
    expect(drawnWhole(doc)).toBe(true);
  });

  it("passes a finished animation that holds its last frame, as a theme's `both` fill does", () => {
    drawn(["lanstage-is-active"]);
    animating(".lanstage-region--rail .lanstage-widget", [1], true, "finished");
    expect(drawnWhole(doc)).toBe(true);
  });
});
