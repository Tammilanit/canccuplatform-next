import { describe, expect, it } from "vitest";
import { problems } from "@lanstage/kit/i18n";
import EN from "../src/i18n/en.json" with { type: "json" };
import FI from "../src/i18n/fi.json" with { type: "json" };

// The coverage check (#1601, D16 A): CI refuses an English screen text without its Finnish one.
describe("the screens' catalog", () => {
  it("has a Finnish text for every English one, with the same placeholders", () => {
    expect(problems(EN, FI)).toEqual([]);
  });

  it("never has a key that is also another key's prefix, so templates can read say.<key>", () => {
    const keys = Object.keys(EN);
    const clashes = keys.filter((k) => keys.some((o) => o.startsWith(`${k}.`)));
    expect(clashes).toEqual([]);
  });
});
