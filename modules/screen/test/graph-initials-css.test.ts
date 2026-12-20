/**
 * The by-top-game initials stay inside the marks' box (#987): centred on a one-unit bar, the first
 * ran into the scale's labels and the last into the box's padding. A stylesheet check, as no
 * layout engine runs in unit tests; the graph shots look at the result.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../player/src/graphs.css", import.meta.url), "utf8");
const rule = (selector: string) =>
  css.match(new RegExp(`${selector.replace(/[.:>()-]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

describe("the graph initials' anchors", () => {
  it("hang the first initial from the marks' left edge", () => {
    expect(rule(".lanstage-widget__mark:first-child > .lanstage-widget__initial")).toMatch(
      /left:\s*0/,
    );
  });
  it("hang the last initial from the marks' right edge", () => {
    expect(rule(".lanstage-widget__mark:last-child > .lanstage-widget__initial")).toMatch(
      /right:\s*0/,
    );
  });
});
