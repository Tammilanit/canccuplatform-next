/** The token set of a theme, its defaults and its CSS (contracts/theming.md, Stable classes). */
import {
  COLOR_TOKENS,
  FONT_STACKS,
  MOTION_STYLE,
  cssVar,
  motionStyleOf,
  resolveTheme,
} from "@lanstage/ui";
import type { FontToken, MotionStyle } from "@lanstage/ui";
import { brandTokens, oklch } from "./brand.js";
import type { Brand } from "./brand.js";
import { isObject } from "./checks.js";
import type { Manifest } from "./checks.js";
import { boxOpacityFor, contrastFailures } from "./contrast.js";
import { FONT_PAIRS, pairFontFaces } from "./font-pairs.js";
import { plateOf, plateVars } from "./logo-plate.js";

export interface Tokens {
  colors: Record<string, string>;
  fonts: Record<string, string>;
  sizes: Record<string, string>;
}

export interface PartialTokens {
  colors?: Record<string, unknown>;
  fonts?: Record<string, unknown>;
  sizes?: Record<string, unknown>;
}

// The `motion_style` token's choices are the shared vocabulary's (packages/ui, motion.ts).
export { MOTION_STYLE, motionStyleOf };
export type { MotionStyle };
const SPEED_FACTOR = { slower: 1.4, normal: 1, faster: 0.75 } as const;
const INTENSITY_FACTOR = { subtle: 0.6, normal: 1, strong: 1.4 } as const;

/**
 * The polish's knobs (#1592; contracts/theming.md, Box looks), each step a factor of the default
 * look's alphas in the player's polish.css: `none` draws no glow or tint at all.
 */
export const POLISH = {
  glow: { none: 0, soft: 0.5, normal: 1, strong: 1.6 },
  tint: { none: 0, soft: 0.5, normal: 1, strong: 2 },
  boxes: { see_through: "see_through", opaque: "opaque" },
} as const;
export type Polish = { [K in keyof typeof POLISH]?: keyof (typeof POLISH)[K] };

/**
 * A theme's tokens as revisions keep them: every token filled in, plus `motion`, `motion_style`
 * and `polish` when set.
 */
export type ThemeTokens = Tokens & {
  motion?: string;
  motion_style?: Partial<MotionStyle>;
  polish?: Polish;
};

export function themeTokens(given: unknown): ThemeTokens {
  const g = (typeof given === "object" && given !== null ? given : {}) as PartialTokens & {
    motion?: unknown;
    motion_style?: unknown;
    polish?: unknown;
  };
  const tokens: ThemeTokens = fillTokens(g);
  if (typeof g.motion === "string") tokens.motion = g.motion;
  if (typeof g.motion_style === "object" && g.motion_style !== null) {
    tokens.motion_style = g.motion_style;
  }
  if (isObject(g.polish)) tokens.polish = g.polish;
  return tokens;
}

const brandOf = (manifest: Manifest): Partial<Brand> =>
  isObject(manifest.brand) ? manifest.brand : {};

/**
 * A manifest's tokens as a revision keeps them: the brand's choices (its font pair and roundness,
 * plan issue-784 D6, D7) under the tokens the theme sets, so an advanced token wins over a choice.
 */
export function manifestTokens(manifest: Manifest): ThemeTokens {
  const given = isObject(manifest.tokens) ? manifest.tokens : {};
  const generated = brandTokens(brandOf(manifest));
  const group = (name: "fonts" | "sizes"): Record<string, unknown> | undefined => {
    const own = isObject(given[name]) ? given[name] : undefined;
    const made = generated[name];
    return made === undefined ? own : { ...made, ...own };
  };
  const fonts = group("fonts");
  const sizes = group("sizes");
  return themeTokens({
    ...given,
    ...(fonts === undefined ? {} : { fonts }),
    ...(sizes === undefined ? {} : { sizes }),
  });
}

/**
 * The token CSS of a manifest: `tokensCss` of `tokens` (the theme's, or the admin pages' colours)
 * with the logo plate's custom properties and the font pair's `@font-face` rules. A theme without
 * those choices gets exactly the CSS it got before them.
 */
export function manifestCss(manifest: Manifest, tokens: ThemeTokens): string {
  const pairId = brandOf(manifest).font_pair;
  const pair = typeof pairId === "string" ? FONT_PAIRS.get(pairId) : undefined;
  return tokensCss(
    tokens,
    pair === undefined ? [] : pairFontFaces(pair),
    plateVars(plateOf(manifest)),
    brandOf(manifest).box_opacity,
  );
}

const GENERIC_FAMILIES = new Set(["system-ui", "ui-monospace", "sans-serif", "serif", "monospace"]);

/**
 * Every token, the given ones over the platform defaults; unknown names and bad values dropped.
 * Values land in CSS, so the check is packages/ui's, the one guard admin pages use as well.
 */
export function fillTokens(given: PartialTokens): Tokens {
  return resolveTheme({ theme: given });
}

export function platformTokens(): Tokens {
  return fillTokens({});
}

/** The family quoted unless generic, then the platform's fallback without repeating the family. */
export function fontValue(token: string, family: string): string {
  const stack = (
    Object.hasOwn(FONT_STACKS, token) ? FONT_STACKS[token as FontToken] : "system-ui, sans-serif"
  )
    .split(", ")
    .filter((f) => f !== family);
  const first = GENERIC_FAMILIES.has(family) ? family : `"${family}"`;
  return [first, ...stack].join(", ");
}

/**
 * A `:root` block of every token, then the `@font-face` rules; tokens must be filled. The motion
 * factors and the box opacity are always there, at their defaults when the theme sets none; the
 * opacity is raised to what the colours allow, so text on a screen's box reads over any ground.
 */
export function tokensCss(
  tokens: Tokens & { motion_style?: unknown; polish?: unknown },
  fontFaces: readonly string[] = [],
  extraVars: Readonly<Record<string, string>> = {},
  boxOpacity?: number,
): string {
  const lines = Object.entries(tokenVars(tokens, extraVars, boxOpacity)).map(
    ([name, value]) => `  ${name}: ${value};`,
  );
  lines.push(`  color-scheme: ${schemeOf(tokens.colors.background)};`);
  return [`:root {\n${lines.join("\n")}\n}\n`, ...fontFaces].join("\n");
}

/**
 * Token CSS as served: a revision published before #1522 stored it without `color-scheme`, and
 * ui.css's dark default would then give a light theme dark controls. The scheme is added from the
 * revision's tokens at serve time, so the stored file and its content hash stay as published.
 */
export function withScheme(css: string, tokens: Tokens): string {
  if (css.includes("color-scheme:")) return css;
  const scheme = `:root { color-scheme: ${schemeOf(tokens.colors.background)}; }\n`;
  return `${css}${css.endsWith("\n") ? "" : "\n"}${scheme}`;
}

/**
 * `dark` or `light` by the background's OKLCH lightness: the browser's own controls (a date
 * field's calendar icon and picker, scrollbars) then draw in the theme's scheme (#1522). Read from
 * the colour rather than the brand's `scheme`, so an advanced theme without a brand gets it too.
 */
export function schemeOf(background: string | undefined): "dark" | "light" {
  return background !== undefined && oklch(background.slice(0, 7))[0] >= 0.6 ? "light" : "dark";
}

/**
 * The polish's custom properties, only for the knobs a theme sets: a theme without them keeps
 * exactly its token CSS, and the player's polish.css takes 1 for a missing factor. Opaque boxes
 * override the box opacity the brand asks for.
 */
function polishVars(polish: unknown): Record<string, string> {
  if (!isObject(polish)) return {};
  const vars: Record<string, string> = {};
  for (const knob of ["glow", "tint"] as const) {
    const steps: Record<string, number> = POLISH[knob];
    const step = polish[knob];
    if (typeof step === "string" && Object.hasOwn(steps, step))
      vars[`--lanstage-polish-${knob}-strength`] = String(steps[step]);
  }
  if (polish.boxes === "opaque") vars["--lanstage-box-opacity"] = "1";
  return vars;
}

function tokenVars(
  tokens: Tokens & { motion_style?: unknown; polish?: unknown },
  extraVars: Readonly<Record<string, string>>,
  boxOpacity: number | undefined,
): Record<string, string> {
  const style = motionStyleOf(tokens.motion_style);
  return {
    ...Object.fromEntries(Object.entries(tokens.colors).map(([n, v]) => [cssVar("color", n), v])),
    ...Object.fromEntries(
      Object.entries(tokens.fonts).map(([n, v]) => [cssVar("font", n), fontValue(n, v)]),
    ),
    ...Object.fromEntries(Object.entries(tokens.sizes).map(([n, v]) => [cssVar("size", n), v])),
    "--lanstage-motion-speed": String(SPEED_FACTOR[style.speed]),
    "--lanstage-motion-intensity": String(INTENSITY_FACTOR[style.intensity]),
    "--lanstage-box-opacity": String(boxOpacityFor(tokens.colors, boxOpacity)),
    ...polishVars(tokens.polish),
    ...extraVars,
  };
}

/**
 * The tokens admin and sign-in pages use: the theme's own, unless its colours break a contrast
 * rule; then the platform colours with the theme's fonts and sizes, so look-alike or unreadable
 * controls never reach the pages where rights are granted (contracts/theming.md, What applies where).
 */
export function adminTokens(tokens: Tokens): Tokens {
  if (contrastFailures(tokens.colors).length === 0) return tokens;
  return { ...tokens, colors: { ...COLOR_TOKENS } };
}
