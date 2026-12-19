/**
 * The simple mode's colour generation (contracts/theming.md, Brand kit; plan D5, D6): from a brand's
 * `primary`, `accent` and `scheme` to every colour token, under the contrast rules. Deterministic:
 * the golden tests pin its output, since a change here changes every simple theme's screenshots.
 */
import { COLOR_TOKENS } from "@lanstage/ui";
import { contrastRatio } from "./contrast.js";
import { FONT_PAIRS, pairFonts } from "./font-pairs.js";
import type { LogoPlate } from "./logo-plate.js";

/**
 * The radius each roundness generates (plan issue-784 D7); `soft` is the platform's default, and
 * `pill` the really round corners of the Cozy LAN preset (plan issue-785 D12).
 */
export const ROUNDNESS = { square: "0", soft: "0.5rem", round: "1rem", pill: "2.5rem" } as const;

/**
 * The looks of the screen's background cycle (plan issue-784 D8, #787's D10), with the hearth and
 * the sky the simple presets' signatures bring (plan issue-785 D12).
 */
export const LOOKS = ["glows", "gradient", "particles", "waves", "hearth", "sky"] as const;
/** The cycle of a theme that names none: the four looks from before D12, so no theme changes. */
export const DEFAULT_LOOKS = ["glows", "gradient", "particles", "waves"] as const;

export interface Backdrop {
  looks?: (typeof LOOKS)[number][];
  game_art?: boolean;
  daylight?: boolean;
  hype?: boolean;
  image?: string;
  /** Over `image`, its poster (plan issue-784 D19). */
  video?: string;
}

export interface Brand {
  primary: string;
  accent: string;
  scheme: "dark" | "light";
  embed_color?: string;
  logo_plate?: LogoPlate;
  font_pair?: string;
  roundness?: keyof typeof ROUNDNESS;
  backdrop?: Backdrop;
  /** The screen's boxes, 0.5 to 1 (plan issue-785 D11); the platform's 0.9 when absent. */
  box_opacity?: number;
}

/**
 * The tokens a brand's choices generate besides the colours: the pair's families and the radius.
 * A pair this platform does not hold generates nothing, so its text falls back to the system font
 * (the draft warns, checks.ts). Never stored as tokens: a simple theme keeps no font or size tokens.
 */
export function brandTokens(brand: Partial<Brand>): {
  fonts?: Record<string, string>;
  sizes?: Record<string, string>;
} {
  const pair = brand.font_pair === undefined ? undefined : FONT_PAIRS.get(brand.font_pair);
  const radius = brand.roundness === undefined ? undefined : ROUNDNESS[brand.roundness];
  return {
    ...(pair === undefined ? {} : { fonts: pairFonts(pair) }),
    ...(radius === undefined ? {} : { sizes: { radius } }),
  };
}

export type Colors = Record<keyof typeof COLOR_TOKENS, string>;

export interface Generated {
  colors: Colors;
  /** The given colours (`primary`, `accent`) that had to be shaded to meet the rules. */
  adjusted: string[];
}

type Neutral = "background" | "surface" | "border" | "text" | "text_muted";

/**
 * The neutral tokens per scheme (D6). Dark is the platform's own, so the default brand gives the
 * platform defaults back exactly; light is its counterpart from the same slate family.
 */
const PALETTES: Record<Brand["scheme"], Record<Neutral, string>> = {
  dark: {
    background: COLOR_TOKENS.background,
    surface: COLOR_TOKENS.surface,
    border: COLOR_TOKENS.border,
    text: COLOR_TOKENS.text,
    text_muted: COLOR_TOKENS.text_muted,
  },
  light: {
    background: "#f8fafc",
    surface: "#ffffff",
    border: "#cbd5e1",
    text: "#0f172a",
    text_muted: "#475569",
  },
};

const WHITE = "#ffffff";
const BLACK = "#000000";
/** One step of the shade search in OKLCH lightness: small enough to stay close to the given colour. */
const STEP = 0.005;

type Lab = [number, number, number];

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number): number =>
  c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;

/** `#rrggbb[aa]` → OKLab (Björn Ottosson's matrices); the alpha is dropped. */
function oklab(hex: string): Lab {
  const [r, g, b] = [1, 3, 5].map((at) => toLinear(parseInt(hex.slice(at, at + 2), 16) / 255)) as [
    number,
    number,
    number,
  ];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function linearRgb([L, a, b]: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const EPSILON = 1e-7;
const inGamut = (rgb: number[]): boolean => rgb.every((c) => c >= -EPSILON && c <= 1 + EPSILON);

/**
 * The sRGB colour of lightness `L` with the hue of `a`, `b`: where that leaves sRGB, the chroma is
 * reduced (a fixed bisection) rather than the channels clipped, which would shift the hue.
 */
function hexAt(L: number, a: number, b: number): string {
  let rgb = linearRgb([L, a, b]);
  if (!inGamut(rgb)) {
    let [lo, hi] = [0, 1];
    for (let i = 0; i < 24; i++) {
      const k = (lo + hi) / 2;
      if (inGamut(linearRgb([L, a * k, b * k]))) lo = k;
      else hi = k;
    }
    rgb = linearRgb([L, a * lo, b * lo]);
  }
  return `#${rgb
    .map((c) =>
      Math.round(Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, c))))) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

const opaque = (hex: string): string => hex.slice(0, 7).toLowerCase();

/** `#rrggbb` → OKLCH: lightness, chroma and the hue in degrees (0–360). */
export function oklch(hex: string): [number, number, number] {
  const [L, a, b] = oklab(opaque(hex));
  return [L, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360];
}

/** `hex` with its OKLCH hue turned by `degrees`, its lightness kept and its chroma where sRGB allows. */
export function turnHue(hex: string, degrees: number): string {
  const [L, C, h] = oklch(hex);
  const at = ((h + degrees) * Math.PI) / 180;
  return hexAt(L, C * Math.cos(at), C * Math.sin(at));
}

/**
 * The first shade of `hex` that `ok` accepts, moving its lightness in fixed steps towards white
 * (`dir` 1) or black (-1); `hex` itself when it passes, undefined when no shade does.
 */
function shade(hex: string, ok: (c: string) => boolean, dir: 1 | -1): string | undefined {
  const start = opaque(hex);
  if (ok(start)) return start;
  const [L, a, b] = oklab(start);
  for (let i = 1; ; i++) {
    const at = Math.min(1, Math.max(0, L + dir * i * STEP));
    const c = hexAt(at, a, b);
    if (ok(c)) return c;
    if (at === 0 || at === 1) return undefined;
  }
}

/**
 * The first shade of `hex` that reads as a fill on `background` (3:1), moving away from it as the
 * generation shades a failing colour: the matches the Studio suggests always pass the rules.
 */
export function fillOn(hex: string, background: string): string {
  const dir = contrastRatio(background, WHITE) < contrastRatio(background, BLACK) ? -1 : 1;
  return found(
    shade(hex, (c) => contrastRatio(c, background) >= 3, dir),
    hex,
  );
}

/** Lighter or darker than `ref`, whichever moves away from it. */
const awayFrom = (hex: string, ref: string): 1 | -1 =>
  contrastRatio(hex, WHITE) > contrastRatio(ref, WHITE) ? -1 : 1;

/** A search that must end with a colour; a palette change that breaks that fails loudly. */
function found(colour: string | undefined, what: string): string {
  if (colour === undefined) throw new Error(`brand generation found no colour for ${what}`);
  return colour;
}

export function generateColors(brand: Brand): Generated {
  const neutral = PALETTES[brand.scheme];
  const { background, surface } = neutral;
  // Fills move away from the page: lighter on dark, darker on light. The extreme (white or black)
  // passes every rule against either palette, so these searches always end with a colour.
  const away = brand.scheme === "dark" ? 1 : -1;
  const fill = (hex: string, on: string): string =>
    found(
      shade(hex, (c) => contrastRatio(c, on) >= 3, away),
      hex,
    );

  const primary = fill(brand.primary, background);
  const accent = fill(brand.accent, background);
  const statusOk = fill(COLOR_TOKENS.status_ok, surface);
  const statusDegraded = fill(COLOR_TOKENS.status_degraded, surface);

  // primary_text must read on primary and on status_down: the first of background, white and
  // black that reads on both, status_down being the platform's red as the other status colours
  // are. Many primaries leave no such text (white and black each fall short on the red or the
  // primary); then the text is the first that reads on primary (white or black always does) and
  // the red is shaded until it reads too. That red depends only on the scheme and the text, and
  // each of those six pairs has one (the golden tests hold them all).
  const red = fill(COLOR_TOKENS.status_down, surface);
  const texts = [background, WHITE, BLACK];
  const onPrimary = (text: string): boolean => contrastRatio(text, primary) >= 4.5;
  const primaryText =
    texts.find((text) => onPrimary(text) && contrastRatio(text, red) >= 4.5) ??
    found(texts.find(onPrimary), "primary_text");
  const statusDown =
    contrastRatio(primaryText, red) >= 4.5
      ? red
      : found(
          shade(
            COLOR_TOKENS.status_down,
            (c) => contrastRatio(c, surface) >= 3 && contrastRatio(primaryText, c) >= 4.5,
            awayFrom(COLOR_TOKENS.status_down, primaryText),
          ),
          "status_down",
        );

  const colors: Colors = {
    ...neutral,
    primary,
    primary_text: primaryText,
    accent,
    status_ok: statusOk,
    status_degraded: statusDegraded,
    status_down: statusDown,
  };
  const adjusted = (["primary", "accent"] as const).filter((t) => colors[t] !== opaque(brand[t]));
  return { colors: orderLike(colors), adjusted };
}

/** The tokens in the platform's order, so stored and served token CSS reads the same each time. */
function orderLike(colors: Colors): Colors {
  return Object.fromEntries(
    Object.keys(COLOR_TOKENS).map((k) => [k, colors[k as keyof Colors]]),
  ) as Colors;
}
