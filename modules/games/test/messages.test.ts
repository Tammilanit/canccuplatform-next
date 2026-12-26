/** The Games pages' catalogs: Finnish says what English says, with the same placeholders. */
import { describe, expect, it } from "vitest";
import { problems } from "@lanstage/kit";
import { EN, FI, translator } from "../src/pages/messages.js";

describe("the Games pages' messages", () => {
  it("has every English text in Finnish, each with the same placeholders (the coverage check)", () => {
    expect(problems(EN, FI)).toEqual([]);
  });

  it("never calls the event's pages an app (#1582)", () => {
    for (const [key, text] of Object.entries(EN)) {
      expect(text, key).not.toMatch(/\bapps?\b/i);
      expect((FI as Record<string, string>)[key], key).not.toMatch(/sovellu/i);
    }
  });

  it("fills placeholders and plurals, and falls back to English for a language without texts", () => {
    expect(translator("fi")("row.now", { n: 1234 })).toBe("1\u00a0234 pelaa nyt");
    expect(translator("fi")("game.players_more", { n: 2 })).toBe("ja 2 muuta");
    expect(translator("en")("game.players_more", { n: 2 })).toBe("and 2 more");
    expect(translator("sv")("row.now", { n: 3 })).toBe("3 playing now");
  });
});
