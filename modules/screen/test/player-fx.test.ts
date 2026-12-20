/**
 * The celebration effects (#1184, frame r5-07) stay still at motion `none` and with reduced
 * motion: the canvas holds one print, the same whatever the time, fireworks off; the other levels
 * move, more pieces the livelier. The layer's CSS adds no motion of its own.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STILL_S, TUNE, drawEffects, fxTime } from "../player/src/fx-draw.js";
import type { Ctx, Effect } from "../player/src/fx-draw.js";
import { effectsOf } from "../player/src/fx.js";
import { levelOf } from "../player/src/motion.js";
import type { Level } from "../player/src/motion.js";

/** A 2D context that writes down every call, so two frames can be compared. */
function recorder(): { ctx: Ctx; log: string[] } {
  const log: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, key) => (...args: unknown[]) => log.push(`${String(key)}(${args.map((a) => (typeof a === "number" ? a.toFixed(2) : String(a))).join(",")})`), // prettier-ignore
      set: (_t, key, value) => {
        log.push(`${String(key)}=${String(value)}`);
        return true;
      },
    },
  );
  return { ctx: ctx as unknown as Ctx, log };
}

const ALL: Effect[] = ["confetti", "fireworks", "streamers", "sparkles"];
const frame = (level: Level, effects: Effect[], elapsed: number) => {
  const { ctx, log } = recorder();
  drawEffects({ ctx, w: 1920, h: 1080, level, palette: ["#f0f", "#0ff"], light: false }, effects, elapsed); // prettier-ignore
  return log;
};

describe("the effects at motion none and with reduced motion", () => {
  it("hold one still print, whatever the time", () => {
    expect(fxTime("none", 0)).toBe(STILL_S);
    expect(fxTime("none", 600)).toBe(STILL_S);
    expect(frame("none", ALL, 1)).toEqual(frame("none", ALL, 437));
    expect(frame("none", ALL, 1).length).toBeGreaterThan(100);
  });

  it("draw no fireworks", () => {
    expect(TUNE.none.fireworks).toBe(0);
    // Only the frame's clearing: nothing of a rocket or a burst.
    expect(frame("none", ["fireworks"], 2)).toEqual(["clearRect(0.00,0.00,1920.00,1080.00)"]);
  });

  it("reduced motion reads as none", () => {
    expect(levelOf({ motion_level: "party" }, true)).toBe("none");
  });
});

describe("the effects at the other levels", () => {
  it("move with the time, livelier with more pieces", () => {
    for (const level of ["calm", "lively", "party"] as const)
      expect(frame(level, ALL, 1)).not.toEqual(frame(level, ALL, 2));
    const pieces = (level: Level) => frame(level, ["confetti"], 1).filter((c) => c.startsWith("translate")).length; // prettier-ignore
    expect(pieces("calm")).toBeLessThan(pieces("lively"));
    expect(pieces("lively")).toBeLessThan(pieces("party"));
  });

  it("are the same frame on every screen at the same time", () => {
    expect(frame("party", ALL, 7.25)).toEqual(frame("party", ALL, 7.25));
  });
});

describe("the layer", () => {
  it("names its effects in its class", () => {
    const el = {
      className: "lanstage-widget__fx lanstage-widget__fx--confetti-sparkles",
    } as Element;
    expect(effectsOf(el)).toEqual(["confetti", "sparkles"]);
  });

  it("adds the fireworks of a `party` token only at motion party (food: decision 6)", () => {
    const el = { className: "lanstage-widget__fx lanstage-widget__fx--confetti-sparkles-party" } as Element; // prettier-ignore
    expect(effectsOf(el, "lively")).toEqual(["confetti", "sparkles"]);
    expect(effectsOf(el, "none")).toEqual(["confetti", "sparkles"]);
    expect(effectsOf(el, "party")).toEqual(["confetti", "fireworks", "sparkles"]);
  });

  it("adds no CSS motion of its own", () => {
    const css = readFileSync(new URL("../player/src/fx.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""); // prettier-ignore
    expect(css).not.toMatch(/animation|transition|@keyframes/);
  });
});
