/**
 * The organiser pages' looks over the event's colours (#1600; contracts/theming.md, The looks of
 * organiser pages). A look has its own grounds (packages/ui's LOOK_COLORS); each of the event's
 * other colours stays where it reads on them and gives way to the look's own where it does not,
 * as the admin tokens already give way to the platform's. The look of the event's own scheme is
 * the event's theme as it was, so nobody's pages change until they pick another.
 */
import { LOOK_COLORS, lookRules, type ColorToken, type ShellLook } from "@lanstage/ui";
import { contrastRatio } from "./contrast.js";
import { schemeOf } from "./tokens.js";

// Filled admin colours, keyed as theming keeps them.
type Colors = Readonly<Record<string, string | undefined>>;

/** Colours read as text (inks): they need a text's contrast on both grounds. */
const INKS = ["primary", "status_ok", "status_degraded", "status_down"] as const;

// A translucent token sits on whatever the page has under it; a look judges solid colours only.
const solid = (hex: string | undefined): hex is string => hex?.length === 7;

function overLook(look: ShellLook, event: Colors): Record<ColorToken, string> {
  const own = LOOK_COLORS[look];
  const need = look === "contrast" ? 7 : 4.5;
  const reads = (hex: string | undefined, min: number, on: readonly string[]): hex is string =>
    solid(hex) && on.every((g) => contrastRatio(hex, g) >= min);
  const out: Record<ColorToken, string> = { ...own };
  for (const ink of INKS) {
    const given = event[ink];
    if (reads(given, need, [own.background, own.surface])) out[ink] = given;
  }
  const accent = event.accent;
  if (reads(accent, look === "contrast" ? 4.5 : 3, [own.background])) out.accent = accent;
  // The text on the primary and the danger buttons: the first that reads on both fills; if none
  // does, the look's own three, which always read together.
  const fills = [out.primary, out.status_down];
  const text = [event.primary_text, own.primary_text, "#ffffff", "#000000"].find((c): c is string =>
    reads(c, need, fills),
  );
  if (text === undefined) {
    out.primary = own.primary;
    out.status_down = own.status_down;
    out.primary_text = own.primary_text;
  } else {
    out.primary_text = text;
  }
  return out;
}

/** Each look's colours over these admin colours; none for the look of the event's own scheme. */
export function lookColors(event: Colors): Partial<Record<ShellLook, Record<ColorToken, string>>> {
  const scheme = schemeOf(event.background);
  const out: Partial<Record<ShellLook, Record<ColorToken, string>>> = {};
  for (const look of ["dark", "light", "contrast"] as const) {
    if (look !== scheme) out[look] = overLook(look, event);
  }
  return out;
}

/** The look rules after the admin tokens' `:root` block (`/theming/current/admin-tokens.css`). */
export const adminLooksCss = (event: Colors): string => lookRules(lookColors(event));
