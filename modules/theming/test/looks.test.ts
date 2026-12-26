import { LOOK_COLORS } from "@lanstage/ui";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../src/contrast.js";
import { adminLooksCss, lookColors } from "../src/looks.js";
import { adminTokens, fillTokens } from "../src/tokens.js";

const night = fillTokens({ colors: { primary: "#3ddcff", accent: "#b98cff" } }).colors;
const daylight = fillTokens({
  colors: {
    background: "#f6f7fb",
    surface: "#ffffff",
    border: "#d0d4e0",
    text: "#14161f",
    text_muted: "#4b5165",
    primary: "#1d4ed8",
    primary_text: "#ffffff",
    status_down: "#b91c1c",
  },
}).colors;

describe("the looks over the event's colours (#1600)", () => {
  it("the look of the event's own scheme is the event's theme, as before", () => {
    expect(lookColors(night).dark).toBeUndefined();
    expect(lookColors(daylight).light).toBeUndefined();
  });

  it("another look takes its own grounds and keeps each event colour that reads on them", () => {
    const dark = lookColors(daylight).dark;
    expect(dark?.background).toBe(LOOK_COLORS.dark.background);
    expect(dark?.text).toBe(LOOK_COLORS.dark.text);
    // Daylight's dark blue does not read on the dark grounds, so the look's own takes its place.
    expect(dark?.primary).toBe(LOOK_COLORS.dark.primary);
    const onLight = lookColors(night).light;
    expect(onLight?.background).toBe(LOOK_COLORS.light.background);
    // Cyan and the pale violet are unreadable on white: the light look's own teal and violet.
    expect(onLight?.primary).toBe(LOOK_COLORS.light.primary);
    expect(onLight?.accent).toBe(LOOK_COLORS.light.accent);
  });

  it("an event colour that reads stays, and the button text is the first that reads on it", () => {
    const blue = fillTokens({ colors: { primary: "#1d4ed8", primary_text: "#0f172a" } }).colors;
    const light = lookColors(blue).light;
    expect(light?.primary).toBe("#1d4ed8");
    // The event's own dark text fails on its blue, so the look's white is used.
    expect(light?.primary_text).toBe("#ffffff");
  });

  it("high contrast keeps only what reaches 7:1, and always replaces the grounds", () => {
    const hc = lookColors(daylight).contrast;
    expect(hc?.background).toBe("#ffffff");
    expect(hc?.border).toBe("#000000");
    expect(hc?.primary).toBe(LOOK_COLORS.contrast.primary);
    const deep = fillTokens({ colors: { primary: "#1e3a8a" } }).colors;
    expect(lookColors(deep).contrast?.primary).toBe("#1e3a8a");
  });

  it("every look's colours pass its rules, for the demo-like palettes", () => {
    for (const colors of [night, daylight, adminTokens(fillTokens({})).colors]) {
      for (const [look, set] of Object.entries(lookColors(colors))) {
        const need = look === "contrast" ? 7 : 4.5;
        for (const ink of ["text", "text_muted", "primary", "status_ok", "status_down"] as const) {
          expect(contrastRatio(set[ink], set.background), `${look} ${ink}`).toBeGreaterThanOrEqual(need); // prettier-ignore
        }
        expect(contrastRatio(set.primary_text, set.primary)).toBeGreaterThanOrEqual(need); // prettier-ignore
        expect(contrastRatio(set.primary_text, set.status_down)).toBeGreaterThanOrEqual(need); // prettier-ignore
      }
    }
  });

  it("the admin tokens' look rules: a block per look and Follow this device's media queries", () => {
    const css = adminLooksCss(night);
    expect(css).toContain(':root[data-lanstage-look="light"] {');
    expect(css).toContain(':root[data-lanstage-look="contrast"] {');
    expect(css).not.toContain(':root[data-lanstage-look="dark"] {');
    expect(css).toContain("@media (prefers-color-scheme: light)");
    expect(css).toContain("--lanstage-border-width: 2px;");
  });
});
