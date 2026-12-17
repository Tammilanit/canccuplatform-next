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
    .map(([time, count]) => `<p class="canccu-widget__line"><time class="canccu-widget__at">${time}</time><span class="canccu-widget__count">${count}</span></p>`)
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
});
