/** The Finnish coverage of Matches' catalog (docs/i18n/README.md): every English text has its Finnish one. */
import { problems } from "@lanstage/kit";
import { describe, expect, it } from "vitest";
import { EN, FI } from "../src/i18n/catalog.js";

describe("Matches' texts", () => {
  it("has every English text in Finnish, with the same placeholders", () => {
    expect(problems(EN, FI)).toEqual([]);
  });
});
