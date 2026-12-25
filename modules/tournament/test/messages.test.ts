/** The visitors' pages' catalogs (#1604): Finnish says what English says, with the same placeholders. */
import { describe, expect, it } from "vitest";
import { problems } from "@lanstage/kit";
import { EN, FI, translator } from "../src/pages/messages.js";

describe("the tournament's messages", () => {
  it("has every English text in Finnish, each with the same placeholders (the coverage check)", () => {
    expect(problems(EN, FI)).toEqual([]);
  });

  it("never calls the event's pages an app (#1582)", () => {
    for (const [key, text] of Object.entries(EN)) {
      expect(text, key).not.toMatch(/\bapps?\b/i);
      expect((FI as Record<string, string>)[key], key).not.toMatch(/sovellu/i);
    }
  });

  it("counts places in both languages, and falls back to English without a catalogue", () => {
    expect(translator("en")("mine.places", { n: 1 })).toBe("1 place");
    expect(translator("en")("mine.places", { n: 3 })).toBe("3 places");
    expect(translator("fi")("mine.places", { n: 1 })).toBe("1 paikka");
    expect(translator("fi")("mine.places", { n: 3 })).toBe("3 paikkaa");
    expect(translator("sv")("mine.places", { n: 3 })).toBe("3 places");
  });
});
