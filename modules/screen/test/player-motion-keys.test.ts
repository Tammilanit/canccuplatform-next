// @vitest-environment happy-dom
/**
 * The motion layer matches each value with its own before a redraw (#1183, #1256): a value with no
 * name in its row keeps its key while it is unchanged, so a row added above it rolls no number and
 * flaps no time that stayed the same.
 */
import { describe, expect, it } from "vitest";
import { holderKeys } from "../player/src/motion.js";

function box(rows: [string, string][]): HTMLElement {
  const el = document.createElement("div");
  el.innerHTML = rows
    .map(([time, count]) => `<p class="lanstage-widget__line"><time class="lanstage-widget__at">${time}</time><span class="lanstage-widget__count">${count}</span></p>`)
    .join(""); // prettier-ignore
  return el;
}

const textsOf = (m: Map<string, Element>) =>
  new Map([...m].map(([k, el]) => [k, el.textContent.trim()]));

describe("the motion layer's keys", () => {
  it("keeps an unnamed value's key when a row is added above it", () => {
    const before = textsOf(
      holderKeys(
        box([
          ["18:00", "12"],
          ["19:00", "40"],
        ]),
      ),
    );
    const after = textsOf(holderKeys(box([["17:30", "7"], ["18:00", "12"], ["19:00", "40"]]), before)); // prettier-ignore
    // Every key the box had before names the same text after.
    for (const [key, text] of before) expect(after.get(key), key).toBe(text);
  });

  it("still pairs a changed value with its old one in place", () => {
    const before = textsOf(holderKeys(box([["18:00", "12"]])));
    const after = textsOf(holderKeys(box([["18:00", "13"]]), before));
    const changed = [...after].filter(([k, t]) => before.has(k) && before.get(k) !== t);
    expect(changed).toEqual([[expect.any(String), "13"]]);
  });

  /** Each holder of the new box (by its place) with the text its key had before, if any. */
  function wasOf(rows: [string, string][], next: [string, string][]): (string | undefined)[] {
    const before = textsOf(holderKeys(box(rows)));
    const el = box(next);
    const keyOf = new Map([...holderKeys(el, before)].map(([k, h]) => [h, k]));
    return [...el.querySelectorAll(".lanstage-widget__count")].map((h) =>
      before.get(keyOf.get(h) ?? ""),
    );
  }

  it("rolls exactly the values that changed when same-role values change in place", () => {
    // 12, 40 → 40, 41: both changed, so neither may take the other's old "40" and stand still.
    expect(wasOf([["18:00", "12"], ["19:00", "40"]], [["18:00", "40"], ["19:00", "41"]])).toEqual(["12", "40"]); // prettier-ignore
    // 0, 1 → 1, 1: only the first changed; the second keeps its own unchanged "1".
    expect(wasOf([["18:00", "0"], ["19:00", "1"]], [["18:00", "1"], ["19:00", "1"]])).toEqual(["0", "1"]); // prettier-ignore
  });
});

describe("the motion layer's keys, in the box's order", () => {
  // #1331: after a row added above, the values matched by their text came first and the new ones
  // after, while the next tick lists every one in the box's order. The motion layer compares the
  // two lists as they come, so an unchanged box read as changed, and glowed and swept for nothing.
  it("lists the holders as the box draws them after an update, as at the next tick", () => {
    const before = textsOf(holderKeys(box([["18:00", "12"], ["19:00", "40"]]))); // prettier-ignore
    const el = box([["17:30", "7"], ["18:00", "12"], ["19:00", "40"]]); // prettier-ignore
    const update = textsOf(holderKeys(el, before));
    const next = textsOf(holderKeys(el, update));
    expect([...update.values()]).toEqual([...next.values()]);
    expect([...holderKeys(el, before).values()]).toEqual([...el.querySelectorAll("time, span")]);
  });
});
