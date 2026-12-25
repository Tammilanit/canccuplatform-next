/**
 * Every Food page text behind a key, kept in src/i18n/<language>.json (#1601, D13 A) and read by
 * the kit's catalog: the page's language (the person's own, else the event's) picks the file, and
 * a text missing in Finnish reads in English, logged once. The status words are the plan's (L4):
 * open, closed (being called), called in, on the way, here.
 */
import { catalog, languageFromCookie, languageOf, pageLanguage } from "@lanstage/kit";
import EN from "../i18n/en.json" with { type: "json" };
import FI from "../i18n/fi.json" with { type: "json" };

export { EN, FI, languageOf };
export type MessageKey = keyof typeof EN;
export type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

const TEXTS = catalog("pizza", { en: EN, fi: FI });

export const isKey = (key: string): key is MessageKey => Object.hasOwn(EN, key);

/** `t(key, values)` in `language`: `{name}` in a message takes `values.name`. */
export const translator = (language: string): Translate => TEXTS.words(language);

/** The page's language: the browser's own choice (Notify's Language page), else the event's. */
export async function pageLanguageOf(
  event: () => Promise<string>,
  cookie: string | undefined,
): Promise<string> {
  return pageLanguage(await event().catch(() => "en"), languageFromCookie(cookie));
}
