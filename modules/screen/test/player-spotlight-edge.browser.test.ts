/// <reference lib="dom" />
/**
 * The countdown's spotlight draws its rings on the box's edge (#1183, clips 09 and 27): the
 * tracing border runs round the box's own edge, never half outside it on two sides, and the ring
 * burst starts on the edge and spreads out from it, never a circle from the box's middle partly
 * inside it. The hero's countdown at 4 m 50 s at party, the CI's own hand (withMotion), on the Pulse.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, screenPage, synthwaveCss } from "./player-browser.js";
import { withMotion } from "./stack/handed-stage.mjs";

interface State {
  time: string;
}
const PULSE = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    landscape: State;
  }
).landscape;

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

describe.skipIf(browser === undefined)("the spotlight's rings", () => {
  it("runs the trace on the box's edge and spreads the burst out from it", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const state = withMotion("party", "standard")({ ...structuredClone(PULSE), time: new Date().toISOString() }); // prettier-ignore
    const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), await synthwaveCss()); // prettier-ignore
    try {
      await draw(page, state);
      const got = await page.$eval(".lanstage-widget.lanstage-spotlight--trace", (box) => {
        const edges = (el: Element) => {
          const [b, r] = [box.getBoundingClientRect(), el.getBoundingClientRect()];
          return [r.left - b.left, r.top - b.top, b.right - r.right, b.bottom - r.bottom].map(Math.round); // prettier-ignore
        };
        const border = parseFloat(getComputedStyle(box).borderTopWidth);
        const trace = box.querySelector(":scope > .lanstage-fx-layer--trace");
        // Beside the box in its region: a ring inside the box would be clipped by it.
        const burst = box.parentElement?.querySelector(":scope > .lanstage-fx-layer--burst");
        if (trace === null || burst == null) throw new Error("no trace in the box or no burst beside it"); // prettier-ignore
        const at = (t: number) => {
          for (const a of burst.getAnimations()) {
            a.pause();
            a.currentTime = t * Number(a.effect?.getTiming().duration);
          }
          return edges(burst);
        };
        return {
          border,
          trace: edges(trace),
          radius: [getComputedStyle(trace).borderRadius, getComputedStyle(box).borderRadius],
          inBox: box.querySelectorAll(".lanstage-fx-layer--burst").length,
          start: at(0),
          end: at(0.99),
        };
      });
      // The trace runs round the box's own edge, inside its border, in its shape.
      for (const d of got.trace) expect(Math.abs(d - got.border), JSON.stringify(got)).toBeLessThanOrEqual(1); // prettier-ignore
      expect(got.radius[0]).toBe(got.radius[1]);
      expect(got.inBox).toBe(0);
      // The burst: on the box's edge at its start, then out from it on every side.
      for (const d of got.start) expect(Math.abs(d), JSON.stringify(got)).toBeLessThanOrEqual(1);
      for (const d of got.end) expect(d, JSON.stringify(got)).toBeLessThan(-2);
    } finally {
      await page.close();
    }
  });
});

// #1396, PR #1220 (motion.ts:306): the trace's layer is the box's last child, so box-fill.css's
// "last part" rule under the game's art band took the layer, and the countdown dropped from
// centred to the bottom for its whole spotlight. The parts must sit where they sit without it.
describe.skipIf(browser === undefined)("the trace under the countdown's art band", () => {
  it("leaves the countdown's parts where they are without the trace", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const cover = "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 16 9%22%3E%3Crect width=%2216%22 height=%229%22 fill=%22%23446%22/%3E%3C/svg%3E"; // prettier-ignore
    const game = { id: "g_demo", name: "Demo Arena", cover_url: cover };
    const withGame = (s: State & { regions: { role: string; widgets: { widget: string; view: Record<string, unknown> }[] }[] }) => ({
      ...s,
      regions: s.regions.map((r) => r.role !== "hero" ? r : {
        ...r,
        widgets: r.widgets.map((w) => w.widget === "countdown" ? { ...w, view: { ...w.view, game } } : w),
      }),
    }); // prettier-ignore
    const state = withMotion("party", "standard")(withGame(structuredClone(PULSE) as never)) as State; // prettier-ignore
    state.time = new Date().toISOString();
    const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), await synthwaveCss()); // prettier-ignore
    try {
      await draw(page, state);
      const got = await page.$eval(
        ".lanstage-region > .lanstage-widget--countdown.lanstage-spotlight--trace:has(> .lanstage-widget__band:not(.lanstage-widget__band--theme))",
        (box) => {
          const parts = () =>
            [...box.children]
              .filter((c) => !c.classList.contains("lanstage-fx-layer"))
              .map((c) => Math.round(c.getBoundingClientRect().top));
          const trace = box.querySelector(":scope > .lanstage-fx-layer--trace");
          if (trace === null) throw new Error("no trace in the box");
          const traced = parts();
          trace.remove();
          const bare = parts();
          box.append(trace);
          return { traced, bare };
        },
      ); // prettier-ignore
      expect(got.traced).toEqual(got.bare);
    } finally {
      await page.close();
    }
  });
});
