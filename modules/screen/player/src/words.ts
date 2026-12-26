/**
 * The screen's words in the event's language (#1606; D13 A, D14 B of docs/briefs/step-14-hardening.md):
 * Screen's one catalog (src/i18n/<language>.json), the same the server says its texts from. The
 * page starts in the language its HTML names (`<html lang>`, src/player.ts) and follows the
 * state's `tenant.language` from then on, so a change reaches a running screen with its next state.
 */
import { catalog, LANGUAGES } from "@lanstage/kit/i18n";
import type { Language, Values, Words } from "@lanstage/kit/i18n";
import EN from "../../src/i18n/en.json" with { type: "json" };
import FI from "../../src/i18n/fi.json" with { type: "json" };

export type ScreenKey = keyof typeof EN;

const SCREEN = catalog("screen", { en: EN, fi: FI });
let current: Words<ScreenKey> = SCREEN.words("en");
const scopes = new Map<Language, Record<string, unknown>>();

/** The language the screen speaks now. */
export const language = (): Language => current.lang;

/** Speak `value` from now on (English for a language without words); true when that changed. */
export function setLanguage(value: unknown): boolean {
  const lang: Language = (LANGUAGES as readonly unknown[]).includes(value) ? (value as Language) : "en"; // prettier-ignore
  if (lang === current.lang) return false;
  current = SCREEN.words(lang);
  return true;
}

/**
 * A state's `tenant.language`: speak it, and say it in `<html lang>` for the browser's own
 * hyphenation and a screen reader. Absent (an older server), the page keeps the language it has.
 */
export function speak(value: unknown): boolean {
  if (value === undefined) return false;
  const changed = setLanguage(value);
  if (typeof document !== "undefined") document.documentElement.lang = current.lang;
  return changed;
}

/** A text in the screen's language. */
export const say = (key: ScreenKey, values?: Values): string => current(key, values);

/**
 * The words as templates read them, `{{say.<key>}}` (contracts/theming.md, Widget templates):
 * each dotted key a path, so `frame.identify` is `say.frame.identify`.
 */
export function sayScope(): Record<string, unknown> {
  const lang = current.lang;
  let scope = scopes.get(lang);
  if (scope === undefined) {
    scope = {};
    for (const key of Object.keys(EN) as ScreenKey[]) {
      const parts = key.split(".");
      let at = scope;
      for (const part of parts.slice(0, -1)) at = (at[part] ??= {}) as Record<string, unknown>;
      at[parts[parts.length - 1] ?? key] = current(key);
    }
    scopes.set(lang, scope);
  }
  return scope;
}
