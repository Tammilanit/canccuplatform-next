/**
 * The polish's tint in the readability check (#1644; contracts/theming.md, Box looks): Tint Strong
 * doubles the primary's wash at a box's top corner, so a theme that sets a tint above the default
 * is warned when the box's text falls under the contrast rules there. The default look, and any
 * step at or under it, warns no theme anew.
 */
import { describe, expect, it } from "vitest";
import { checkManifest } from "../src/checks.js";
import type { Manifest } from "../src/checks.js";
import { tintContrastFailures } from "../src/contrast.js";
import { PRESETS, schemeColors } from "../src/presets.js";

const tintWarnings = (m: Manifest) =>
  checkManifest(m).filter((p) => p.path === "theme.yaml#/tokens/polish/tint");
const withTint = (tint: string | undefined): Manifest => ({
  name: "Tinted",
  tokens: tint === undefined ? {} : { polish: { tint } },
});

describe("the polish's tint in the readability check", () => {
  it("warns when Strong takes the boxes' muted text under 4.5:1 at the tinted corner", () => {
    const got = tintWarnings(withTint("strong"));
    expect(got.length).toBeGreaterThan(0);
    expect(got[0]).toMatchObject({ severity: "warning", code: "contrast_low" });
    expect(got.map((p) => p.message).join("\n")).toMatch(/text_muted on a box's primary tint/);
  });

  it("warns at no step that keeps the text readable, nor for a theme that sets no tint", () => {
    for (const tint of [undefined, "none", "soft", "normal"])
      expect(tintWarnings(withTint(tint)), String(tint)).toEqual([]);
  });

  it("counts the tint at its strength, over the box's opacity", () => {
    // The Default preset's Night: readable at the default tint, not at Strong's double.
    const night = PRESETS.get("default")?.schemes.find((s) => s.id === "night");
    if (night === undefined) throw new Error("no Default Night");
    const colors = schemeColors(night);
    expect(tintContrastFailures(colors, 0.9, 0)).toEqual([]);
    expect(tintContrastFailures(colors, 0.9, 1)).toEqual([]);
    expect(tintContrastFailures(colors, 0.9, 2)).toContain("text_muted on a box's primary tint");
  });

});
