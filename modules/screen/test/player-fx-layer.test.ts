// @vitest-environment happy-dom
/**
 * The effects' layer on the frame loop (#1184, #1256): the theme's ground and colours and the
 * layer's size are read once a tick (syncEffects), never on every frame, and the still print at
 * motion `none` is drawn again when the theme changes, not only when the size does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fxFrame, syncEffects } from "../player/src/fx.js";

let drawn = 0;
const ctx = new Proxy(
  {},
  {
    get: () => () => {
      drawn += 1;
    },
    set: () => true,
  },
);

function layer(): HTMLElement {
  document.body.innerHTML = `<div class="root"><time class="lanstage-widget__fx lanstage-widget__fx--confetti" datetime="2026-01-01T00:00:00Z"></time></div>`; // prettier-ignore
  const el = document.querySelector<HTMLElement>("time");
  if (el === null) throw new Error("no layer");
  el.getBoundingClientRect = () => ({ width: 640, height: 360 }) as DOMRect;
  return el;
}

beforeEach(() => {
  drawn = 0;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("the effects' layer", () => {
  it("reads no style and no size on a frame", () => {
    const el = layer();
    const root = document.querySelector(".root") as HTMLElement;
    syncEffects(root, "lively");
    const styles = vi.spyOn(window, "getComputedStyle");
    const rect = vi.spyOn(el, "getBoundingClientRect");
    for (let i = 0; i < 3; i += 1) fxFrame(root, Date.parse("2026-01-01T00:00:01Z") + i * 16);
    expect(drawn).toBeGreaterThan(0);
    expect(styles).not.toHaveBeenCalled();
    expect(rect).not.toHaveBeenCalled();
  });

  it("draws the still print again at none when the theme's colours change", () => {
    // On the layer itself: happy-dom's computed style inherits no custom property.
    const el = layer();
    const root = document.querySelector(".root") as HTMLElement;
    el.style.setProperty("--lanstage-color-primary", "#ff00ff");
    syncEffects(root, "none");
    fxFrame(root, 0);
    const first = drawn;
    fxFrame(root, 0);
    expect(drawn).toBe(first);
    el.style.setProperty("--lanstage-color-primary", "#0b63ce");
    syncEffects(root, "none");
    fxFrame(root, 0);
    expect(drawn).toBeGreaterThan(first);
  });

  // #1331: the still was keyed by its size and the theme only, so a layer kept while its moment's
  // effects or start changed showed the old print.
  it("draws the still print again at none when the effects or their start change", () => {
    const el = layer();
    const root = document.querySelector(".root") as HTMLElement;
    const again = (change: () => void): boolean => {
      syncEffects(root, "none");
      fxFrame(root, 0);
      const first = drawn;
      change();
      syncEffects(root, "none");
      fxFrame(root, 0);
      return drawn > first;
    };
    const fireworks = () => {
      el.className = "lanstage-widget__fx lanstage-widget__fx--fireworks";
    };
    expect(again(fireworks)).toBe(true);
    const later = () => {
      el.setAttribute("datetime", "2026-01-01T00:00:05Z");
    };
    expect(again(later)).toBe(true);
    expect(again(() => undefined)).toBe(false);
  });
});
