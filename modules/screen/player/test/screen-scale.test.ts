// @vitest-environment happy-dom
// Every gutter scales with the screen (#900 A): the theme's `gap` and `safe_inset` are lengths at
// 1080p, and the screen multiplies them by its short side over 1080 px, so at 2K and 4K the boxes
// stand as far apart as on a 1080p kiosk (screen.css, `--lanstage-screen-scale`).
import { afterEach, describe, expect, it } from "vitest";
import { screenScale } from "../src/display.js";
import { Screen } from "../src/screen.js";
import { screenState } from "./fake.js";

describe("the screen's scale (#900 A)", () => {
  it("is the layout's short side over 1080 px, at any 16:9 size", () => {
    const wide = 16 / 9;
    expect(screenScale(1920, 1080, wide)).toBe(1);
    expect(screenScale(2560, 1440, wide)).toBeCloseTo(4 / 3, 6);
    expect(screenScale(3840, 2160, wide)).toBe(2);
    expect(screenScale(1280, 720, wide)).toBeCloseTo(2 / 3, 6);
  });

  it("measures the letterboxed layout, not the window, and stands a portrait screen up", () => {
    // 16:10: the layout is 1920 × 1080 with bands above and below.
    expect(screenScale(1920, 1200, 16 / 9)).toBe(1);
    expect(screenScale(1080, 1920, 9 / 16)).toBe(1);
    expect(screenScale(2160, 3840, 9 / 16)).toBe(2);
    // A window too small to measure keeps the 1080p lengths.
    expect(screenScale(0, 0, 16 / 9)).toBe(1);
  });

  describe("on the layout", () => {
    const size = { w: innerWidth, h: innerHeight };
    const resize = (w: number, h: number) => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: w });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: h });
    };
    afterEach(() => {
      resize(size.w, size.h);
    });

    it("is set on the layout when it is drawn and follows the window on the next tick", () => {
      resize(3840, 2160);
      const screen = new Screen({ serverNow: () => Date.now(), reducedMotion: () => false });
      const root = screen.draw(screenState());
      expect(root.style.getPropertyValue("--lanstage-screen-scale")).toBe("2");
      resize(2560, 1440);
      screen.tick();
      expect(Number(root.style.getPropertyValue("--lanstage-screen-scale"))).toBeCloseTo(4 / 3, 6);
    });
  });
});
