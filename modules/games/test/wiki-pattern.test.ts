/**
 * The wiki link's pattern from an example page and a name in wiki style (contracts/games.md, The
 * wiki link): pure, so it needs no database.
 */
import { describe, expect, it } from "vitest";
import { derivePattern, wikiName } from "../src/wiki.js";

describe("the wiki pattern", () => {
  it("writes a name in wiki style and finds it in an example page", () => {
    expect(wikiName("racing league: 2 – Turbo")).toBe(
      `Racing_league${encodeURIComponent(":")}_2_${encodeURIComponent("–")}_Turbo`,
    );
    expect(wikiName("über Kart")).toBe(`${encodeURIComponent("Ü")}ber_Kart`);
    expect(derivePattern("https://wiki.example.org/wiki/Racing_League", "Racing League")).toBe(
      "https://wiki.example.org/wiki/{Game_Name}",
    );
    expect(
      derivePattern("https://wiki.example.org/index.php?title=Space_Pilots&x=1", "Space Pilots"),
    ).toBe("https://wiki.example.org/index.php?title={Game_Name}&x=1");
    expect(derivePattern("https://wiki.example.org/wiki/Main_Page", "Racing League")).toBeNull();
  });

  it("finds a pattern only when its link for the example game is the example page", () => {
    // The links are always written `_` and capitalised: another form would never be found.
    expect(
      derivePattern("https://wiki.example.org/games/counter-strike-2", "Counter-Strike 2"),
    ).toBeNull();
    expect(
      derivePattern("https://wiki.example.org/index.php?title=Space%20Pilots&x=1", "Space Pilots"),
    ).toBeNull();
    expect(derivePattern("https://wiki.example.org/wiki/racing_league", "Racing League")).toBe(
      null,
    );
  });

  it("finds a name whose address writes `:` or `,` as it is or encoded (#1590)", () => {
    const pattern = "https://wiki.example.org/wiki/{Game_Name}";
    expect(derivePattern("https://wiki.example.org/wiki/Racing_League:_Turbo", "Racing League: Turbo")).toBe(pattern); // prettier-ignore
    expect(derivePattern("https://wiki.example.org/wiki/Racing_League%3A_Turbo", "Racing League: Turbo")).toBe(pattern); // prettier-ignore
    expect(derivePattern("https://wiki.example.org/wiki/Pilots,_Space", "Pilots, Space")).toBe(pattern); // prettier-ignore
    expect(derivePattern("https://wiki.example.org/wiki/%C3%9Cber_Kart", "über Kart")).toBe(pattern); // prettier-ignore
    // A name right after another escape (an encoded namespace colon) is found as well.
    expect(derivePattern("https://wiki.example.org/wiki/Games%3A%C3%9Cber_Kart", "über Kart")).toBe("https://wiki.example.org/wiki/Games%3A{Game_Name}"); // prettier-ignore
    expect(
      derivePattern(
        "https://wiki.example.org/index.php?title=Racing_League:_Turbo&x=1",
        "Racing League: Turbo",
      ),
    ).toBe(
      // prettier-ignore
      "https://wiki.example.org/index.php?title={Game_Name}&x=1",
    );
    // Decoding does not make another spelling the same page.
    expect(derivePattern("https://wiki.example.org/wiki/racing_league:_turbo", "Racing League: Turbo")).toBeNull(); // prettier-ignore
    expect(derivePattern("https://wiki.example.org/wiki/Pilots%2C%20Space", "Pilots, Space")).toBeNull(); // prettier-ignore
  });

  it("puts the name where the example page has it, not inside an earlier part", () => {
    expect(derivePattern("https://wiki.example.org/trusted/Rust", "Rust")).toBe(
      "https://wiki.example.org/trusted/{Game_Name}",
    );
    expect(derivePattern("https://wiki.example.org/Rust_wiki/Rust", "Rust")).toBe(
      "https://wiki.example.org/Rust_wiki/{Game_Name}",
    );
    expect(derivePattern("https://wiki.example.org/Rust/index.php?title=Rust", "Rust")).toBe(
      "https://wiki.example.org/Rust/index.php?title={Game_Name}",
    );
  });

  it("a name a path writes as nothing (`.`, `..`) is looked for only where it stands", () => {
    for (const name of [".", ".."]) {
      expect(derivePattern(`https://wiki.example.org/wiki/${name}`, name)).toBeNull();
      expect(derivePattern(`https://wiki.example.org/index.php?title=${name}`, name)).toBe(
        "https://wiki.example.org/index.php?title={Game_Name}",
      );
    }
  });
});
