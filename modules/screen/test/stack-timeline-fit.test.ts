import { describe, expect, it, vi } from "vitest";
import { outsideBlock, timelineFits, touchingNext } from "./stack/timeline-fit.mjs";

const box = (left: number, right: number, top = 0, bottom = 10) => ({ left, right, top, bottom });

describe("the coming hours' fit check", () => {
  it("finds times that touch, and lets apart ones be", () => {
    expect(touchingNext([box(0, 50), box(60, 110)])).toEqual([]);
    expect(touchingNext([box(60, 130), box(0, 61)])).toEqual([1]);
  });

  it("finds a label that leaves its block on any side, and keeps one inside", () => {
    const block = box(100, 300, 0, 100);
    const pairs = [
      { name: "inside", block, text: box(110, 290, 5, 90) },
      { name: "past the right edge", block, text: box(110, 340, 5, 90) },
      { name: "past the left edge", block, text: box(60, 200, 5, 90) },
      { name: "below", block, text: box(110, 200, 5, 140) },
    ];
    expect(outsideBlock(pairs)).toEqual(["past the right edge", "past the left edge", "below"]);
  });
});

describe("the coming hours' check on a page", () => {
  it("fails when the line never shows, as a check that looked at nothing", async () => {
    const page = {
      evaluate: vi.fn(),
      waitForSelector: vi.fn(() => Promise.reject(new Error("timeout"))),
    };
    await expect(timelineFits(page)).rejects.toThrow("never showed");
    expect(page.evaluate).not.toHaveBeenCalled();
  });

  // A tick is 0 px wide, so a wait for a visible one never ends (#785).
  it("waits for the ticks to be there, not to be visible", async () => {
    const page = {
      evaluate: vi.fn(() => Promise.resolve(null)),
      waitForSelector: vi.fn(() => Promise.resolve()),
      waitForFunction: vi.fn(() => Promise.resolve()),
    };
    await expect(timelineFits(page)).rejects.toThrow("left the page");
    expect(page.waitForSelector).toHaveBeenCalledWith(expect.any(String), { state: "attached" });
  });

  const drawn = (found: unknown, settles = true) => ({
    evaluate: vi.fn(() => Promise.resolve(found)),
    waitForSelector: vi.fn(() => Promise.resolve()),
    waitForFunction: vi.fn(() => (settles ? Promise.resolve() : Promise.reject(new Error("timeout")))), // prettier-ignore
  });
  const zero = box(0, 0, 0, 0);

  // A theme's face that arrives after the axis's first fit is refitted on the player's next pass:
  // the check waits for the times to stand apart, and judges them whether or not they do.
  it("waits for the axis's refit, and fails on times that still touch", async () => {
    const touching = { form: "line", size: 28, times: [box(0, 50), box(40, 90)], pairs: [], cut: [] }; // prettier-ignore
    const page = drawn(touching, false);
    await expect(timelineFits(page)).rejects.toThrow("times on the axis run into each other");
    expect(page.waitForFunction).toHaveBeenCalledWith(expect.any(Function), undefined, { timeout: 5_000, polling: 250 }); // prettier-ignore
    const apart = drawn({ ...touching, times: [box(0, 50), box(80, 130)] });
    await expect(timelineFits(apart)).resolves.toBeUndefined();
  });

  // #981: no ellipsis and no clamp where the line is kept.
  it("fails when the line cuts a label", async () => {
    const page = drawn({
      form: "line",
      size: 28,
      times: [],
      pairs: [],
      cut: ["Board games corner"],
    });
    await expect(timelineFits(page)).rejects.toThrow("cuts a label: Board games corner");
  });

  // The schedule hides the line, whose times then all stand at 0 (#981).
  it("checks the day schedule's rows, not the line it hides", async () => {
    const page = drawn({ form: "list", size: 28, times: [zero, zero], pairs: [], cut: [] });
    await expect(timelineFits(page)).resolves.toBeUndefined();
  });

  it("fails when the day schedule cuts a row", async () => {
    const page = drawn({ form: "list", size: 28, times: [], pairs: [], cut: ["Pub quiz"] });
    await expect(timelineFits(page)).rejects.toThrow("schedule cuts a row: Pub quiz");
  });

  // Each shot that names its form fails on the other (#981): a list where the line should stay.
  it("fails when the box shows another form than the shot is for", async () => {
    const list = drawn({ form: "list", size: 28, times: [], pairs: [], cut: [] });
    await expect(timelineFits(list, "line")).rejects.toThrow("shows the list, not the line");
    const line = drawn({ form: "line", size: 28, times: [], pairs: [], cut: [] });
    await expect(timelineFits(line, "line")).resolves.toBeUndefined();
  });
});
