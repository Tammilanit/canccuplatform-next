/**
 * The event's language (#1606): admin's `language` setting (contracts/admin.md), the language of
 * the event's screens. English while admin's settings are unknown or unreadable, so a blip never
 * leaves a screen without words.
 */
import { currentTenant } from "@lanstage/kit";
import { languageOf } from "@lanstage/kit/i18n";
import type { Language } from "@lanstage/kit/i18n";
import type { Settings } from "./health.js";

/** How long an event whose settings could not be read answers English before admin is asked again. */
export const RETRY_MS = 30_000;

/** When each event may ask admin again, per settings client. */
const failed = new WeakMap<Settings, Map<string, number>>();

/**
 * Every zone compose, page load and unplaced screen's state asks this (#1643): a read that failed
 * is not tried again for `RETRY_MS`, so while admin hangs none of them waits for the client's
 * timeout more than once in 30 s per event. The same rule as Moments' `languageReader`.
 */
export async function eventLanguage(
  admin: Settings | undefined,
  now: () => number = Date.now,
): Promise<Language> {
  if (admin === undefined) return "en";
  const tenant = currentTenant() ?? "";
  let until = failed.get(admin);
  if (now() < (until?.get(tenant) ?? Number.NEGATIVE_INFINITY)) return "en";
  try {
    await admin.ensure();
  } catch {
    if (until === undefined) failed.set(admin, (until = new Map<string, number>()));
    until.set(tenant, now() + RETRY_MS);
    return "en";
  }
  until?.delete(tenant);
  return languageOf(admin.get("language", "en"));
}
