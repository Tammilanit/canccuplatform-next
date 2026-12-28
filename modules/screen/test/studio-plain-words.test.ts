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

  // Screen's own inner words (#1699): the renderer, an asset, a hero's idle view, the playlist
  // widget, the grid's size and a player version are what the code calls them, not the crew.
  // Kept here, not in the shared check: other modules' pages may say "assets" of their own.
  it("has none of Screen's own inner words in any message", () => {
    const t = translator("en");
    const inner =
      /\brenderer\b|\bassets?\b|\bidle view\b|\bplaylist widget\b|\bgrid\b|\bplayer versions?\b/i;
    // The Devices page's mixed-version note is not one of #1699's rows; a placeholder is filled.
    const found = MESSAGE_KEYS.filter(
      (key) => !key.startsWith("devices.bundle") && inner.test(t(key).replace(/\{[a-z_]+\}/g, "…")),
    );
    expect(found.map((key) => `${key}: ${t(key)}`)).toEqual([]);
  });

  it("says the rows of #1699 in plain words", () => {
    const t = translator("en");
    expect(t("content.search")).toBe("Search files and links");
    expect(t("render.font_missing.one", { font: "Brand Sans", slides: "2" })).toBe(
      "Brand Sans is not installed for slides: slide 2 uses a stand-in font.",
    );
    expect(t("schedule.breaks_desc")).toBe(
      "A break pauses the zone's playlist and picks it up again where it left off.",
    );
    expect(t("schedule.idle")).toBe("Nothing scheduled: the hero picks from the zone's pool");
  });
});
