// @vitest-environment happy-dom
/**
 * The food box's two views in the hero (#1183, clip 27): a storyboard step shows the info, then the
 * QR; once the step is over and the claim outlasts it, the two views turn on rather than stay on
 * the QR.
 */
import { afterEach, describe, expect, it } from "vitest";
import { turnFoodViews } from "../player/src/food-views.js";

const JOIN = "lanstage-food--join";

function hero(step?: { from: number; until: number }): HTMLElement {
  const region = document.createElement("div");
  region.className = "lanstage-region";
  region.dataset.role = "hero";
  const box = document.createElement("div");
  box.className = "lanstage-widget--food_status";
  const join = document.createElement("div");
  join.className = "lanstage-widget__join";
  box.append(join);
  if (step !== undefined) {
    box.dataset.lanstageStepFrom = String(step.from);
    box.dataset.lanstageStepUntil = String(step.until);
  }
  region.append(box);
  document.body.append(region);
  return box;
}

const views = (box: HTMLElement, times: number[]) =>
  times.map((t) => {
    turnFoodViews(document, t);
    return box.classList.contains(JOIN) ? "qr" : "info";
  });

afterEach(() => {
  document.body.replaceChildren();
});

describe("the food box's views", () => {
  it("shows the info for a step's first half and the QR for its second", () => {
    const box = hero({ from: 160_000, until: 180_000 });
    expect(views(box, [160_000, 169_999, 170_000, 179_999])).toEqual(["info", "info", "qr", "qr"]);
  });

  it("keeps turning the two views when the claim outlasts its last step", () => {
    const box = hero({ from: 160_000, until: 180_000 });
    expect(views(box, [180_000, 188_000, 196_000, 204_000])).toEqual(["info", "qr", "info", "qr"]);
  });

  it("turns them every 8 s on a box that is no step", () => {
    const box = hero();
    expect(views(box, [0, 8_000, 16_000])).toEqual(["info", "qr", "info"]);
  });
});
