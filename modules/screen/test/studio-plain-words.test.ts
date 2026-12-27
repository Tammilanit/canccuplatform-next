/**
 * The Screen studio says things in plain words (#1672): no Studio text has one of the platform's
 * inner words (a bundle for the player version, prio for priority), checked on every English
 * message, as the organiser pages' page check reads drawn pages.
 */
import { describe, expect, it } from "vitest";
import { innerWordProblems } from "@lanstage/ui";
import { MESSAGE_KEYS, translator } from "../src/studio/messages.js";

describe("Studio texts in plain words (#1672)", () => {
  it("has no inner word in any message", () => {
    const t = translator("en");
    const found = MESSAGE_KEYS.flatMap((key) =>
      // A placeholder (`{bundle}`) is filled in before anyone reads it.
      innerWordProblems(t(key).replace(/\{[a-z_]+\}/g, "…")).map((problem) => `${key}: ${problem}`),
    );
    expect(found).toEqual([]);
  });

  it("names the player version, the theme version and a window's priority in words", () => {
    const t = translator("en");
    expect(t("devices.bundles", { versions: "0.3.9, 0.4.0" })).toBe("player versions 0.3.9, 0.4.0");
    expect(t("pins.theme_value", { revision: 8 })).toBe("Theme version 8");
    expect(t("schedule.priority", { n: 10 })).toBe("priority 10");
  });
});
