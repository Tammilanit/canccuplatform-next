/**
 * The event's language (#1606): admin's `language` setting (contracts/admin.md), the language of
 * the event's screens. English while admin's settings are unknown or unreadable, so a blip never
 * leaves a screen without words.
 */
import { languageOf } from "@lanstage/kit/i18n";
import type { Language } from "@lanstage/kit/i18n";
import type { Settings } from "./health.js";

export async function eventLanguage(admin: Settings | undefined): Promise<Language> {
  if (admin === undefined) return "en";
  try {
    await admin.ensure();
    return languageOf(admin.get("language", "en"));
  } catch {
    return "en";
  }
}
