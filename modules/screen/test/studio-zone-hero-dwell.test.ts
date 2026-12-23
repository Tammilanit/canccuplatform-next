// @vitest-environment happy-dom
/**
 * The hero's turn as chips (#787 D4) when the turn is none of 30, 45 and 60 s: a theme layout's
 * own (15 s without `rotate_seconds`) or a stored one of another length is a chip too, pressed,
 * and the layout's own clears the field (#1327).
 */
import type { HTMLButtonElement, HTMLElement } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";
import { BUILT_IN_LAYOUTS, builtInLayouts } from "../src/compose/layouts.js";
import { NO_LIVE } from "../src/studio/zone-live.js";
import { document, open, win, zone } from "./studio-zone-page.js";

afterEach(() => {
  document.body.innerHTML = "";
  win.sessionStorage.clear();
});

describe("the hero's turn when it is no chip", () => {
  const pressed = (region: HTMLElement) =>
    [...region.querySelectorAll("[data-dwell-chip]")]
      .filter((c) => c.getAttribute("aria-pressed") === "true")
      .map((c) => c.textContent.trim());
  const chip = (region: HTMLElement, s: string) =>
    region.querySelector(`[data-dwell-chip="${s}"]`) as HTMLButtonElement;

  it("shows a stored turn of another length pressed, and the layout's own puts the default back", async () => {
    const { region, submit, calls, changes } = await open(zone({ regions: { hero: { dwell_seconds: 90 } } })); // prettier-ignore
    expect(pressed(region("hero"))).toEqual(["90 s"]);
    chip(region("hero"), "45").click();
    expect(pressed(region("hero"))).toEqual(["45 s"]);
    expect(changes().join(" ")).toContain("45");
    await submit();
    const saved = (calls.at(-1)?.body.regions as Record<string, Record<string, unknown>>).hero;
    expect(saved?.dwell_seconds).toBeUndefined();
  });

  // #1491: the event's `hero_turn_seconds` and `box_turn_seconds` are the layout's own, not the
  // code's 45 s and 15 s: with a 90 s hero, the 45 s chip is a choice of its own, saved.
  it("names the event's own turns as the layout's, and saves another chip picked", async () => {
    const { region, form, submit, calls } = await open(
      zone(),
      null,
      builtInLayouts(90),
      NO_LIVE,
      20,
    );
    expect(pressed(region("hero"))).toEqual(["90 s"]);
    expect(region("hero").textContent).toContain("90 s");
    expect(region("ticker").dataset.layoutDwell).toBe("20");
    const row = form.querySelector("template[data-widget-row]")?.innerHTML ?? "";
    expect(row).toContain("20 s");
    chip(region("hero"), "45").click();
    expect(pressed(region("hero"))).toEqual(["45 s"]);
    await submit();
    const saved = (calls.at(-1)?.body.regions as Record<string, Record<string, unknown>>).hero;
    expect(saved?.dwell_seconds).toBe(45);
  });

  it("offers a layout's own turn that is no chip, so it can be picked again", async () => {
    const layouts = BUILT_IN_LAYOUTS.map((l) =>
      l.id !== "pulse"
        ? l
        : { ...l, regions: l.regions.map((r) => (r.id === "hero" ? { ...r, rotate_seconds: undefined } : r)) },
    ); // prettier-ignore
    const { region, submit, calls } = await open(zone(), null, layouts as typeof BUILT_IN_LAYOUTS);
    expect(pressed(region("hero"))).toEqual(["15 s"]);
    chip(region("hero"), "60").click();
    chip(region("hero"), "15").click();
    expect(pressed(region("hero"))).toEqual(["15 s"]);
    await submit();
    const saved = (calls.at(-1)?.body.regions as Record<string, Record<string, unknown>> | undefined)?.hero; // prettier-ignore
    expect(saved?.dwell_seconds).toBeUndefined();
  });
});
