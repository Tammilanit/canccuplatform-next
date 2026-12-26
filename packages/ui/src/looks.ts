/**
 * The organiser pages' looks (#1600; step 14's plan, L6): each person picks one for themselves, at
 * every event; until they do, their pages stay as they were. ui.css holds the same values (its
 * tests hold the two equal); theming writes them into the admin tokens with the event's colours
 * on top where they stay readable (contracts/theming.md, The looks of organiser pages). The
 * screens and the visitors' pages never take a look: they keep the event's theme.
 */
import { COLOR_TOKENS, cssVar, type ColorToken } from "./tokens.js";

/** The choices, in the Look page's order; `device` follows the device's light or dark. */
export const LOOKS = ["device", "dark", "light", "contrast"] as const;
export type Look = (typeof LOOKS)[number];
/** The looks that have colours of their own; `device` takes light's or dark's. */
export type ShellLook = Exclude<Look, "device">;

/** A stored or sent look, or null for none or anything else. */
export function lookOf(value: unknown): Look | null {
  return typeof value === "string" && (LOOKS as readonly string[]).includes(value)
    ? (value as Look)
    : null;
}

/**
 * Each look's own colours (light-1280, hc-390): the grounds and the colours the event's replace
 * where theirs read on these grounds. Every colour read as text (an ink) reaches a text's contrast
 * on both grounds, 7:1 in high contrast. Dark's are the platform defaults, the colours admin
 * pages already fall back to.
 */
export const LOOK_COLORS: Record<ShellLook, Record<ColorToken, string>> = {
  dark: { ...COLOR_TOKENS },
  light: {
    background: "#f4f6fb",
    surface: "#ffffff",
    border: "#d3d9ea",
    text: "#161b33",
    text_muted: "#525c80",
    primary: "#0b7285",
    primary_text: "#ffffff",
    accent: "#7c3aed",
    status_ok: "#157a4b",
    status_degraded: "#975700",
    status_down: "#c2253b",
  },
  contrast: {
    background: "#ffffff",
    surface: "#ffffff",
    border: "#000000",
    text: "#000000",
    text_muted: "#262626",
    primary: "#003a9b",
    primary_text: "#ffffff",
    accent: "#5b2192",
    status_ok: "#00572e",
    status_degraded: "#7a3f00",
    status_down: "#9b0018",
  },
};

/** High contrast's thicker lines. */
export const LOOK_BORDER_WIDTH = "2px";

/** The scheme the browser's own controls (a date field, scrollbars) take in each look. */
const SCHEME: Record<ShellLook, "dark" | "light"> = {
  dark: "dark",
  light: "light",
  contrast: "light",
};

function declarations(look: ShellLook, colors: Partial<Record<ColorToken, string>>): string[] {
  const lines = Object.entries(colors).map(
    ([name, value]) => `${cssVar("color", name)}: ${value};`,
  );
  if (look === "contrast") lines.push(`--lanstage-border-width: ${LOOK_BORDER_WIDTH};`);
  lines.push(`color-scheme: ${SCHEME[look]};`);
  return lines;
}

const rule = (selector: string, lines: string[], indent = ""): string =>
  `${indent}${selector} {\n${lines.map((l) => `${indent}  ${l}`).join("\n")}\n${indent}}\n`;

/**
 * The look rules over a page's own tokens: per look the colours to set, and `device` as light or
 * dark by the device's scheme. A look given no colours writes nothing, so the tokens before it
 * apply as they are (theming leaves the event's own theme in the look of its scheme).
 */
export function lookRules(
  sets: Partial<Record<ShellLook, Partial<Record<ColorToken, string>>>>,
): string {
  const out: string[] = [];
  for (const look of ["dark", "light", "contrast"] as const) {
    const colors = sets[look];
    if (colors === undefined || Object.keys(colors).length === 0) continue;
    out.push(rule(`:root[data-lanstage-look="${look}"]`, declarations(look, colors)));
  }
  for (const look of ["light", "dark"] as const) {
    const colors = sets[look];
    if (colors === undefined || Object.keys(colors).length === 0) continue;
    const inner = rule(`:root[data-lanstage-look="device"]`, declarations(look, colors), "  ");
    out.push(`@media (prefers-color-scheme: ${look}) {\n${inner}}\n`);
  }
  return out.join("");
}
