// @vitest-environment happy-dom
/**
 * The motion layer matches each value with its own by the key the renderer gives it, the row's id
 * and the field (#1397, tree.ts), never by its place or its text: the findings of #1396 on lists
 * whose rows come and go, and on rows with equal values. Each box is drawn by the real renderer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { motionStyleOf } from "@lanstage/ui";
import { FX_MS, MotionLayer, SPOTLIGHT_GAP_MS } from "../src/motion.js";
import type { Level } from "../src/motion.js";
import { renderTree } from "../src/tree.js";
import type { TreeNode } from "../src/tree.js";
import { el, f, sec } from "../src/tree-build.js";

const STYLE = motionStyleOf(undefined);
const T0 = Date.parse("2026-06-01T20:00:00Z");

/** A list with no name in its rows: a time and a count each, as the old order keys failed on. */
const LIST: TreeNode[] = [
  sec("rows", el("p", "line", [el("time", "at", [f("at")]), el("span", "count", [f("count")])])),
];

type Row = [id: string, at: string, count: number];
const viewOf = (rows: Row[]) => ({ rows: rows.map(([id, at, count]) => ({ id, at, count })) });

function stage(type = "stats"): { root: HTMLElement; box: HTMLElement } {
  const root = document.createElement("main");
  const region = document.createElement("div");
  region.className = "lanstage-region";
  const box = document.createElement("div");
  box.className = `lanstage-widget lanstage-widget--${type} lanstage-is-active`;
  region.append(box);
  root.append(region);
  document.body.append(root);
  return { root, box };
}

const draw = (box: HTMLElement, rows: Row[]) => {
  box.replaceChildren(...renderTree(LIST, viewOf(rows)));
};

/** The rows' texts with the effect each plays: `12` still, `12 roll`, `19:00 flap`. */
const played = (box: HTMLElement): string[] =>
  [...box.querySelectorAll("time, span")].map((e) => {
    const fx = ["roll", "flap"].find((k) => e.classList.contains(`lanstage-fx--${k}`));
    return fx === undefined ? e.textContent : `${e.textContent} ${fx}`;
  });

describe("the motion layer keys each value by its row's id and field (#1396, #1397)", () => {
  let layer: MotionLayer;
  let root: HTMLElement;
  let box: HTMLElement;
  let version = 0;
  /** A new state drawn: the box drawn afresh from `rows`, then the layer's tick. */
  const update = (rows: Row[], at: number, level: Level = "calm") => {
    draw(box, rows);
    version += 1;
    layer.apply(root, level, STYLE, at, undefined, version);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
    layer = new MotionLayer(document.body);
    ({ root, box } = stage());
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // #1396, PR #1220 (motion.ts:89): keyed by their order, the holders after an inserted or removed
  // row pointed at other elements, so unchanged numbers rolled and unchanged times flapped.
  it("rolls and flaps nothing that stayed the same when a row is inserted before the others", () => {
    update([["b", "18:00", 12], ["c", "19:00", 40]], T0); // prettier-ignore
    update([["a", "17:30", 7], ["b", "18:00", 12], ["c", "19:00", 40]], T0 + 1000); // prettier-ignore
    expect(played(box)).toEqual(["17:30", "7", "18:00", "12", "19:00", "40"]);
  });

  it("rolls and flaps nothing that stayed the same when a row before the others is removed", () => {
    update([["a", "17:30", 7], ["b", "18:00", 12], ["c", "19:00", 40]], T0); // prettier-ignore
    update([["b", "18:00", 12], ["c", "19:00", 40]], T0 + 1000); // prettier-ignore
    expect(played(box)).toEqual(["18:00", "12", "19:00", "40"]);
  });

  it("still rolls and flaps a row's own changed values when a row is inserted before it", () => {
    update([["b", "18:00", 12]], T0);
    update(
      [
        ["a", "17:30", 7],
        ["b", "18:15", 13],
      ],
      T0 + 1000,
    );
    expect(played(box)).toEqual(["17:30", "7", "18:15 flap", "13 roll"]);
  });

  // Matched by their text, equal values in two rows took each other's keys.
  it("rolls only the row whose value changed when two rows hold equal values", () => {
    update([["a", "18:00", 12], ["b", "19:00", 12]], T0); // prettier-ignore
    update([["a", "18:00", 12], ["b", "19:00", 13]], T0 + 1000); // prettier-ignore
    expect(played(box)).toEqual(["18:00", "12", "19:00", "13 roll"]);
    vi.advanceTimersByTime(FX_MS.roll);
    // A row added above with the value a row below holds: nothing rolls.
    update([["z", "17:00", 12], ["a", "18:00", 12], ["b", "19:00", 13]], T0 + 2000); // prettier-ignore
    expect(played(box)).toEqual(["17:00", "12", "18:00", "12", "19:00", "13"]);
  });

  it("rolls exactly the values that changed when values change in place", () => {
    // 12, 40 → 40, 41: both changed, so neither may take the other's old "40" and stand still.
    update([["a", "18:00", 12], ["b", "19:00", 40]], T0); // prettier-ignore
    update([["a", "18:00", 40], ["b", "19:00", 41]], T0 + 1000); // prettier-ignore
    expect(played(box)).toEqual(["18:00", "40 roll", "19:00", "41 roll"]);
  });

  // #1396, PR #1395 (motion.ts:141): after an update that added a row, `seen` held the keys matched
  // by text while the next tick keyed the same elements by place, so the next new state compared
  // each value with another row's and rolled every unchanged number.
  it("rolls only the changed value at the update after one that added a row", () => {
    update([["b", "18:00", 12], ["c", "19:00", 40]], T0); // prettier-ignore
    update([["a", "17:30", 7], ["b", "18:00", 12], ["c", "19:00", 40]], T0 + 1000); // prettier-ignore
    vi.advanceTimersByTime(FX_MS.roll);
    update([["a", "17:30", 7], ["b", "18:00", 12], ["c", "19:00", 41]], T0 + 2000); // prettier-ignore
    expect(played(box)).toEqual(["17:30", "7", "18:00", "12", "19:00", "41 roll"]);
  });

  // #1396, PR #1272 (motion.ts:217): after an update that added a row, the values were listed the
  // matched first, so at the next tick an unchanged box read as changed, and glowed and swept.
  it("reads a box as unchanged at the next state after an update that added a row", () => {
    update([["b", "18:00", 12], ["c", "19:00", 40]], T0, "lively"); // prettier-ignore
    update([["a", "17:30", 7], ["b", "18:00", 12], ["c", "19:00", 40]], T0 + 1000, "lively"); // prettier-ignore
    expect(box.querySelector(".lanstage-fx-layer--sweep")).not.toBeNull();
    vi.advanceTimersByTime(SPOTLIGHT_GAP_MS);
    expect(box.querySelector(".lanstage-fx-layer--sweep")).toBeNull();
    update([["a", "17:30", 7], ["b", "18:00", 12], ["c", "19:00", 40]], T0 + 2 * SPOTLIGHT_GAP_MS, "lively"); // prettier-ignore
    expect(box.querySelector(".lanstage-fx-layer--sweep")).toBeNull();
  });

  it("animates no element the renderer gave no key", () => {
    draw(box, [["a", "18:00", 12]]);
    box.append(Object.assign(document.createElement("b"), { textContent: "5" }));
    layer.apply(root, "calm", STYLE, T0, undefined, 98);
    draw(box, [["a", "18:00", 12]]);
    box.append(Object.assign(document.createElement("b"), { textContent: "6" }));
    layer.apply(root, "calm", STYLE, T0 + 1000, undefined, 99);
    expect(box.querySelector("b")?.classList.contains("lanstage-fx")).toBe(false);
  });

  // #1396, PR #1220 (motion.ts:189, twice): the tournament's updates are quiet (#1183): its
  // numbers roll, but the box never glows or sweeps, so its stage never glows after an update.
  for (const level of ["none", "calm", "lively", "party"] as Level[]) {
    it(`never glows or sweeps on a tournament update, at ${level}`, () => {
      const t = stage("tournament");
      draw(t.box, [["a", "18:00", 12]]);
      layer.apply(t.root, level, STYLE, T0, "live", 1);
      for (const [i, count] of [13, 14, 15].entries()) {
        draw(t.box, [["a", "18:00", count]]);
        layer.apply(t.root, level, STYLE, T0 + (i + 1) * SPOTLIGHT_GAP_MS, "live", i + 2);
        expect(t.box.classList.contains("lanstage-changed")).toBe(false);
        expect(t.box.querySelector(".lanstage-fx-layer")).toBeNull();
        expect(t.box.querySelector("span")?.classList.contains("lanstage-fx--roll")).toBe(
          level !== "none",
        );
        vi.advanceTimersByTime(FX_MS.roll);
      }
    });
  }
});
