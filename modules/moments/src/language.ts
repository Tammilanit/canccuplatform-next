/**
 * The event's language (#1606): admin's `language` setting (contracts/admin.md), the language of
 * what Moments puts on the event's screens. English while admin's settings are unknown or
 * unreadable, so a blip never leaves a moment without words.
 */
import { requireTenant } from "@lanstage/kit";
import { languageOf } from "@lanstage/kit/i18n";
import type { Language } from "@lanstage/kit/i18n";

/** Admin's settings as the kit's SettingsClient for module "admin" holds them. */
export interface AdminSettings {
  ensure(): Promise<void>;
  get(key: string, fallback: string | number | boolean): unknown;
}

export async function eventLanguage(admin: AdminSettings | undefined): Promise<Language> {
  if (admin === undefined) return "en";
  try {
    await admin.ensure();
    return languageOf(admin.get("language", "en"));
  } catch {
    return "en";
  }
}

/** How long an event whose settings could not be read answers English before admin is asked again. */
export const RETRY_MS = 30_000;

/**
 * The current event's language, for the engine. The tick asks it for every event each second: a
 * read that failed is not tried again for `RETRY_MS`, so an admin that is down or slow never
 * holds the tick up, one read in each 30 s per event at most.
 */
export function languageReader(
  admin: AdminSettings,
  now: () => number = Date.now,
): () => Promise<Language> {
  const failed = new Map<string, number>();
  return async () => {
    const tenant = requireTenant();
    if (now() < (failed.get(tenant) ?? Number.NEGATIVE_INFINITY)) return "en";
    try {
      await admin.ensure();
    } catch {
      failed.set(tenant, now() + RETRY_MS);
      return "en";
    }
    failed.delete(tenant);
    return languageOf(admin.get("language", "en"));
  };
}
