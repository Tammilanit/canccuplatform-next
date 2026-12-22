// @vitest-environment happy-dom
/**
 * The grow decision's key (rows-grow.ts, #1413): a theme sheet or late font that changes the rows
 * at the same box size decides again, as the other fitters do (fit.ts, measureEpoch).
 */
import { describe, expect, it } from "vitest";
import { restyled } from "../player/src/fit.js";
import { growRows } from "../player/src/rows-grow.js";

/** A 1280 × 450 Playing now box with one row, drawn (happy-dom lays nothing out). */
function box(): { root: HTMLElement; list: HTMLElement; row: HTMLElement; hide: () => void } {
  const root = document.createElement("div");
  root.innerHTML = `<section class="lanstage-widget lanstage-widget--now_playing"><ul><li class="lanstage-widget__row"></li></ul></section>`;
  const list = root.querySelector(".lanstage-widget") as HTMLElement;
  Object.defineProperty(list, "clientWidth", { value: 1280 });
  Object.defineProperty(list, "clientHeight", { value: 450 });
  const row = root.querySelector(".lanstage-widget__row") as HTMLElement;
  let drawn = true;
  row.getClientRects = () => (drawn ? [new DOMRect(0, 0, 1280, 60)] : []) as unknown as DOMRectList;
  return { root, list, row, hide: () => (drawn = false) };
}

describe("a sparse list's grow decision", () => {
  it("is taken again when the look's sheets change at the same box size", () => {
    const { root, list, hide } = box();
    growRows(root);
    expect(list.dataset.rowsGrown).toBe("");
    // The new sheet hides the row (a strip that draws the first only, #1329): nothing grows.
    hide();
    restyled();
    growRows(root);
    expect(list.dataset.rowsGrown).toBeUndefined();
  });
});
