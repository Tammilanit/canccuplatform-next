// @vitest-environment happy-dom
/**
 * Hour by day's weekday column (#1585), against a stubbed layout: the weekday's size follows the
 * box's unit, which an overlay band changes without changing the grid's width, so the column is
 * measured again when the size changes (#1644: "Wed" ran into its first hour after the band).
 */
import { afterEach, describe, expect, it } from "vitest";
import { fitHeatDays } from "../src/graph-axis.js";

afterEach(() => {
  document.body.replaceChildren();
});

describe("hour by day's weekday column", () => {
  it("measures the weekdays again when their size changes at the same width", () => {
    const heat = document.createElement("div");
    heat.className = "lanstage-widget__heat";
    heat.innerHTML = '<b class="lanstage-widget__day-name">Wed</b>';
    document.body.append(heat);
    Object.defineProperty(heat, "clientWidth", { value: 800, configurable: true });
    const name = heat.querySelector<HTMLElement>(".lanstage-widget__day-name") as HTMLElement;
    // Three letters at 0.6 em each.
    Object.defineProperty(name, "offsetWidth", {
      get: () => Math.round(3 * 0.6 * parseFloat(name.style.fontSize)),
      configurable: true,
    });
    name.style.fontSize = "20px";
    fitHeatDays(document);
    expect(heat.style.getPropertyValue("--lanstage-heat-name")).toBe("37px");
    name.style.fontSize = "30px";
    fitHeatDays(document);
    expect(heat.style.getPropertyValue("--lanstage-heat-name")).toBe("55px");
  });
});
