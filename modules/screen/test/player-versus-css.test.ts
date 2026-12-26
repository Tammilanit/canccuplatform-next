/**
 * The called match's mark between its two sides (#1606): "VS" on an English screen, an en dash on
 * a Finnish one, as the hub's Finnish cards set the sides. The mark is the grid's ::before, so it
 * follows `<html lang>`, which the player keeps to the state's language (player/src/words.ts).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../player/src/tourney-window-teams.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""); // prettier-ignore

/** The body of the rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    if ((m[1] ?? "").replace(/\s+/g, " ").trim() === selector) return m[2] ?? "";
  return "";
}

describe("the called match's mark between its sides", () => {
  it("says VS in English and an en dash in Finnish", () => {
    expect(rule(".lanstage-widget__tw-versus::before")).toMatch(/content:\s*"VS"/);
    expect(rule(".lanstage-widget__tw-versus:lang(fi)::before")).toMatch(/content:\s*"–"/);
  });
});
