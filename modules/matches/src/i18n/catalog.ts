/**
 * The words Matches itself puts in the event's Discord, in src/i18n/<language>.json (#1666;
 * docs/i18n/README.md): the lobby's room name, which the bot's lobby line and Play's room line
 * show as the room is named. Read in the event's language, admin's `language` setting.
 */
import { catalog } from "@lanstage/kit/i18n";
import type { Words } from "@lanstage/kit/i18n";
import EN from "./en.json" with { type: "json" };
import FI from "./fi.json" with { type: "json" };

export { EN, FI };

const TEXTS = catalog("matches", { en: EN, fi: FI });

/**
 * The event's words. `language` reads admin's setting; English when there is none or it cannot be
 * read, so an admin that is down never stops the lobby from opening.
 */
export async function eventWords(
  language: (() => Promise<unknown>) | undefined,
): Promise<Words<keyof typeof EN>> {
  const lang = await (language?.() ?? Promise.resolve("en")).catch(() => "en");
  return TEXTS.words(lang);
}
