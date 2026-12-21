// @vitest-environment happy-dom
/**
 * The food strip's frames (stack/living-moments.mjs): CI's still of each food moment, and since
 * #1331 one of the open order's "Join the order" view with its QR, which the frames 2.5 s into
 * each stage never showed. The player turns the views by the step's half (food-views.ts).
 */
import { describe, expect, it } from "vitest";
import { turnFoodViews } from "../player/src/food-views.js";
import { frameLate, MOMENTS_FRAMES_MS, withMoments } from "./stack/living-moments.mjs";

interface Claim {
  starts_at: string;
  steps: { duration_ms: number; content: { join?: unknown } }[];
}

const STATE = {
  tenant: { time_zone: "UTC" },
  regions: [
    { role: "hero", widgets: [{ widget: "qr", view: { image_url: "/qr.svg" } }], order: [0] },
  ],
};

/** The hero's food box at `ms` into the strip: whether it shows its join view. */
function joinAt(claim: Claim, ms: number): boolean {
  const start = Date.parse(claim.starts_at);
  let from = 0;
  const step = claim.steps.find((s) => (from += s.duration_ms) > ms);
  if (step === undefined) throw new Error(`no step at ${String(ms)} ms`);
  const begins = from - step.duration_ms;
  document.body.innerHTML = `<div class="lanstage-region" data-role="hero"><div class="lanstage-widget lanstage-widget--food_status">${step.content.join ? '<div class="lanstage-widget__join"></div>' : ""}</div></div>`; // prettier-ignore
  const box = document.querySelector<HTMLElement>(".lanstage-widget") as HTMLElement;
  box.dataset.lanstageStepFrom = String(start + begins);
  box.dataset.lanstageStepUntil = String(start + from);
  // Past the 400 ms cross-fade (food.css): the still shows one view, not both.
  turnFoodViews(document, start + ms - 400);
  const before = box.classList.contains("lanstage-food--join");
  turnFoodViews(document, start + ms);
  const now = box.classList.contains("lanstage-food--join");
  if (before !== now) throw new Error(`the views turn within 400 ms of ${String(ms)} ms`);
  return now;
}

describe("the food strip's frames", () => {
  it("show the open order's info, then its join QR, then each later stage's info", () => {
    const s = withMoments("living-food")(STATE) as unknown as { regions: { claim: Claim }[] };
    const claim = s.regions[0]?.claim as Claim;
    const frames = MOMENTS_FRAMES_MS["living-food"] ?? [];
    expect(frames.map((ms) => joinAt(claim, ms))).toEqual([false, true, false, false, false]);
  });
});

// #1413: f2 comes 2 s after f1; a busy runner whose f1 shot and checks took over 3.5 s shot the
// next step's info view as f2, quietly. A frame that can no longer land in its view fails.
describe("a food strip frame that comes late", () => {
  const T = Date.parse("2026-06-01T20:00:00Z");

  it("is shot while its view still shows", () => {
    expect(frameLate("f2", 4500, T, T + 4500)).toBeNull();
    expect(frameLate("f2", 4500, T, T + 5700)).toBeNull();
  });

  it("fails once its view turns before the shot can land", () => {
    expect(frameLate("f2", 4500, T, T + 5900)).toMatch(/f2 .*1400 ms late/);
    expect(frameLate("f1", 2500, T, T + 2900)).toMatch(/f1 .*400 ms late/);
  });
});
