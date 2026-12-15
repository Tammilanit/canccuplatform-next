/**
 * The champion's frame (#1184, decision 4; frame r5-06): the Winner photo the crew took is the
 * frame's hero, a big landscape picture beside the text column; without one the initial keeps the
 * 3:4 portrait.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../player/src/tourney-finale.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""); // prettier-ignore

/** The body of the rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    if ((m[1] ?? "").replace(/\s+/g, " ").trim() === selector) return m[2] ?? "";
  return "";
}

describe("the champion's Winner photo", () => {
  const PHOTO = ".canccu-widget__tourney-portrait:has(> .canccu-widget__tourney-photo)";

  it("takes a landscape hero picture when the crew took one", () => {
    const body = rule(PHOTO);
    expect(body).toMatch(/aspect-ratio:\s*4\s*\/\s*3/);
    // As tall as the portrait (the stage's height), so the landscape is wider, never taller.
    expect(body).not.toMatch(/height:/);
  });

  it("leaves the initial's portrait at 3:4", () => {
    expect(rule(".canccu-widget__tourney-portrait")).toMatch(/aspect-ratio:\s*3\s*\/\s*4/);
  });
});
