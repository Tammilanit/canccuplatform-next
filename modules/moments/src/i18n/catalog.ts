/**
 * Every word Moments itself puts on a screen, behind a key, in src/i18n/<language>.json (#1606;
 * docs/i18n/README.md), read by the kit's catalog in the event's language: the built-in stories'
 * and announcement templates' texts, the rules' titles, the emergency's own words, and the times
 * the placeholders fill. Moments' own pages stay English (the product owner, 2026-12-25).
 */
import { catalog } from "@lanstage/kit/i18n";
import type { Words } from "@lanstage/kit/i18n";
import EN from "./en.json" with { type: "json" };
import FI from "./fi.json" with { type: "json" };

export { EN, FI };
export type TextKey = keyof typeof EN;

const TEXTS = catalog("moments", { en: EN, fi: FI });

export const words = (lang: unknown): Words<TextKey> => TEXTS.words(lang);

export const isTextKey = (key: string): key is TextKey => Object.hasOwn(EN, key);
