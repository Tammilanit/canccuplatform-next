// @vitest-environment happy-dom
/**
 * The test pattern (#783) in the screen's language (#1606): its kicker and a portrait screen's
 * size say Finnish on a Finnish screen; the screen's name stays as the crew wrote it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { testPattern } from "../player/src/test-pattern.js";
import { setLanguage } from "../player/src/words.js";

const text = (el: HTMLElement, part: string) =>
  el.querySelector(`.lanstage-test-pattern__${part}`)?.textContent;

describe("the test pattern's words", () => {
  afterEach(() => setLanguage("en"));

  it("says Testikuva and pysty on a Finnish screen", () => {
    setLanguage("fi");
    const fi = testPattern("Salin vasen", 1080, 1920);
    expect([text(fi, "kicker"), text(fi, "name"), text(fi, "size")]).toEqual(["Testikuva", "Salin vasen", "1080×1920 · pysty"]); // prettier-ignore
  });

  it("says Test pattern and portrait on an English one", () => {
    const en = testPattern("Hall left", 1080, 1920);
    expect([text(en, "kicker"), text(en, "size")]).toEqual([
      "Test pattern",
      "1080×1920 · portrait",
    ]);
    expect(text(testPattern("Hall left", 1920, 1080), "size")).toBe("1920×1080");
  });
});
