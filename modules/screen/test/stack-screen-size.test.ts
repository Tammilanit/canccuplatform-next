// The screen render is shot only at a real screen's proportions (#967): 16:9, landscape or turned
// to portrait. A laptop's 16:10 or a phone draws a layout no venue screen ever shows.
import { describe, expect, it } from "vitest";
import { screenPages } from "./stack/screen-pages.mjs";
import { screenSizeProblem, sixteenByNine } from "./stack/screen-size.mjs";

describe("a screen's proportions", () => {
  it("are 16:9 at 1080p, 1440p and 4K, and turned to portrait", () => {
    for (const [width, height] of [
      [1920, 1080],
      [2560, 1440],
      [3840, 2160],
      [1080, 1920],
      [2160, 3840],
    ] as const)
      expect(sixteenByNine({ width, height }), `${width}×${height}`).toBe(true);
  });

  it("are not a laptop's 16:10, a phone's or a window a few pixels off", () => {
    for (const [width, height] of [
      [1280, 800],
      [390, 844],
      [1920, 1100],
      [1440, 900],
    ] as const)
      expect(sixteenByNine({ width, height }), `${width}×${height}`).toBe(false);
  });
});

describe("a shot of the screen render", () => {
  it("is refused at a size that is not 16:9, naming the path and the size", () => {
    expect(screenSizeProblem("/screen/zones/main", { width: 1280, height: 800 })).toMatch(
      /\/screen\/zones\/main .*1280×800.*16:9/,
    );
    expect(screenSizeProblem("/screen/", { width: 390, height: 844 })).toMatch(/390×844/);
    expect(screenSizeProblem("/screen/check", { width: 1440, height: 900 })).not.toBeNull();
  });

  it("passes at 16:9 or in portrait, and other pages are not the screen render", () => {
    expect(screenSizeProblem("/screen/zones/main", { width: 1920, height: 1080 })).toBeNull();
    expect(
      screenSizeProblem("/screen/zones/main?orientation=portrait", { width: 1080, height: 1920 }),
    ).toBeNull();
    expect(screenSizeProblem("/admin/screen/zones/main", { width: 1280, height: 800 })).toBeNull();
    expect(screenSizeProblem("/moments/on-air", { width: 390, height: 844 })).toBeNull();
  });

  it("is refused by the screens' own pages before a browser window opens", async () => {
    let opened = 0;
    const browser = {
      newContext: () => {
        opened += 1;
        return Promise.reject(new Error("no window should open"));
      },
    };
    const failed: string[] = [];
    const { open, attempt } = screenPages({
      browser,
      cookieOn: (c) => ({ name: "lanstage_device", value: c }),
      fail: (m) => failed.push(m),
    });
    await attempt("pulse", () => open([1280, 800], "a"));
    expect(opened).toBe(0);
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatch(/^pulse: .*1280×800.*16:9/);
  });
});
