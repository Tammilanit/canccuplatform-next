import { describe, expect, it } from "vitest";
import { SECONDS, legOf } from "./browser-legs.js";

const files = [
  "/r/test/player-hero-items.browser.test.ts",
  "/r/test/player-chips.browser.test.ts",
  "/r/test/player-portrait-type.browser.test.ts",
  "/r/test/player-layout.browser.test.ts",
  "/r/test/player-new.browser.test.ts",
  "/r/test/player-top-games.browser.test.ts",
];
const legs = (count: number) =>
  Array.from({ length: count }, (_, i) => files.filter((f) => legOf(f, files, i + 1, count)));

describe("the browser legs (scripts/check-module, #1093)", () => {
  it("puts every file in exactly one leg", () => {
    for (const count of [1, 2, 3]) {
      const all = legs(count).flat();
      expect(all.toSorted()).toEqual(files.toSorted());
    }
  });

  it("keeps the two slowest files apart, unlike vitest's own cut by hash", () => {
    const [one, two] = legs(2);
    expect(one).toContain("/r/test/player-hero-items.browser.test.ts");
    expect(two).toContain("/r/test/player-chips.browser.test.ts");
  });

  it("weighs a file the table does not name as a short one, so a new file still runs", () => {
    expect(SECONDS["player-new.browser.test.ts"]).toBeUndefined();
    expect(legs(2).flat()).toContain("/r/test/player-new.browser.test.ts");
  });

  it("cuts the same way on every leg, whatever order the files come in", () => {
    const reversed = files.toReversed();
    for (const f of files) expect(legOf(f, reversed, 1, 2)).toBe(legOf(f, files, 1, 2));
  });
});
