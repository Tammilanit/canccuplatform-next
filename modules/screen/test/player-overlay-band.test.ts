// @vitest-environment happy-dom
/**
 * The overlay band's row (overlay-room.ts, fitBand) is measured again when the fonts or sheets
 * change (#1331): a band grown while a fallback font was wider stayed grown after the web font
 * loaded, until its text or the screen's size changed.
 */
import { describe, expect, it } from "vitest";
import { restyled } from "../player/src/fit.js";
import { fitBand } from "../player/src/overlay-room.js";

function band(height: number): { root: HTMLElement; bar: HTMLElement } {
  const root = document.createElement("main");
  root.setAttribute("data-bar-room", "");
  root.innerHTML = `<section class="lanstage-region--_overlay"><div class="lanstage-widget">Next up: the final</div></section>`; // prettier-ignore
  const bar = root.querySelector<HTMLElement>(".lanstage-widget") as HTMLElement;
  Object.defineProperty(bar, "clientHeight", { value: 60 });
  Object.defineProperty(bar, "offsetHeight", { value: 60 });
  Object.defineProperty(bar, "scrollHeight", { value: height, configurable: true });
  return { root, bar };
}

describe("the overlay band's row", () => {
  it("falls back to its floor when the fonts or sheets change and the text fits again", () => {
    const { root, bar } = band(90);
    fitBand(root);
    expect(root.style.getPropertyValue("--lanstage-overlay-grow")).toBe("90px");
    Object.defineProperty(bar, "scrollHeight", { value: 60 });
    restyled();
    fitBand(root);
    expect(root.style.getPropertyValue("--lanstage-overlay-grow")).toBe("");
  });
});
