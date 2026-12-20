// screen.css against its recurring traps (#994; the README's "Editing screen.css"): each was a rule
// written for one box that reached further than meant, found in review and fixed once in its own
// PR (#832, #988). These are the two a reading of the sheet can catch; the others need a browser.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { colorMixOutsideSupports, cssWalk, fadeSelectorsHidingArt } from "./css-traps.js";

const SCREEN_CSS = readFileSync(new URL("../src/screen.css", import.meta.url), "utf8");

describe("the trap checks", () => {
  it("flag a color-mix() outside an @supports that tests it, at any depth", () => {
    const css = `
      a { background: color-mix(in srgb, red 50%, transparent); }
      @layer base {
        b { color: color-mix(in srgb, red, blue); }
        @supports (display: grid) { c { color: color-mix(in srgb, red, blue); } }
      }`;
    expect(colorMixOutsideSupports(css).map((f) => f.selector)).toEqual(["a", "b", "c"]);
  });

  it("let a color-mix() inside an @supports that tests color-mix() pass", () => {
    const css = `
      @layer base {
        /* a { color: color-mix(in srgb, red, blue) } in a comment is not a rule */
        a { background: red; }
        @supports (background: color-mix(in srgb, red 50%, transparent)) {
          a { background: color-mix(in srgb, var(--x) calc(var(--o, 1) * 100%), transparent); }
        }
      }`;
    expect(colorMixOutsideSupports(css)).toEqual([]);
  });

  it("flag a selector that reaches any child of a slot without excluding the art", () => {
    const css = `
      .lanstage-region > .lanstage-slot--out > * { opacity: 0; }
      .lanstage-region > .lanstage-slot--hold > :not(.lanstage-widget__kicker) { opacity: 0; }
      @layer base { .lanstage-slot--show :first-child, .lanstage-slot--out > .x { opacity: 1; } }`;
    expect(fadeSelectorsHidingArt(css)).toEqual([
      ".lanstage-region > .lanstage-slot--out > *",
      ".lanstage-region > .lanstage-slot--hold > :not(.lanstage-widget__kicker)",
      ".lanstage-slot--show :first-child",
    ]);
  });

  it("let a slot rule pass that excludes the art, names its child or styles the slot itself", () => {
    const css = `
      .lanstage-region > .lanstage-slot--out > :not(.lanstage-widget__art),
      .lanstage-region > .lanstage-slot--hold > :not(.lanstage-widget__kicker, .lanstage-widget__art),
      .lanstage-region > .lanstage-slot--show > .lanstage-widget__headline,
      .lanstage-region > .lanstage-slot--in,
      :is(.lanstage-slot--out, .lanstage-slot--in) { opacity: 0; }`;
    expect(fadeSelectorsHidingArt(css)).toEqual([]);
  });
});

describe("screen.css", () => {
  it("has a color-mix() only inside an @supports that tests it", () => {
    expect(colorMixOutsideSupports(SCREEN_CSS)).toEqual([]);
    // Not vacuous: the sheet does mix the box's ground, and the walk sees it.
    expect(cssWalk(SCREEN_CSS).declarations.some((d) => d.text.includes("color-mix("))).toBe(true);
  });

  it("never fades a card's art with its text", () => {
    expect(fadeSelectorsHidingArt(SCREEN_CSS)).toEqual([]);
    const slotChildren = cssWalk(SCREEN_CSS).selectors.filter((s) =>
      /\.lanstage-slot--[\w-]+\s*>/.test(s),
    );
    expect(slotChildren.length).toBeGreaterThan(0);
  });
});
