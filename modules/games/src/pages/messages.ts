/**
 * Every text of the visitors' Games pages behind a key, kept in src/i18n/<language>.json (#1604,
 * as Food's, #1601) and read by the kit's catalog: the page's language (the person's own, else the
 * event's) picks the file, and a text missing in Finnish reads in English, logged once. The
 * organiser's pages (crew*.ts, game.ts, hot.ts, wiki-panel.ts) stay English (contracts/notify.md).
 * Game names, nicks and the crew's note are what people typed: never translated.
 */
import type { FastifyRequest } from "fastify";
import { catalog, languageFromCookie, pageLanguage } from "@lanstage/kit";
import EN from "../i18n/en.json" with { type: "json" };
import FI from "../i18n/fi.json" with { type: "json" };
import type { AppDeps } from "../http.js";

export { EN, FI };
export type MessageKey = keyof typeof EN;
export type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

const TEXTS = catalog("games", { en: EN, fi: FI });

/** `t(key, values)` in `language`: `{name}` in a message takes `values.name`. */
export const translator = (language: string): Translate => TEXTS.words(language);

/** A page's language and its words. */
export interface Words {
  lang: string;
  t: Translate;
}

/** Read once per request: the page's parts and its frame (hubPage) say the same language. */
const read = new WeakMap<FastifyRequest, Promise<Words>>();

/**
 * The page's language: the browser's own choice (Notify's Language page), else the event's
 * (admin's `language` setting), English while admin does not answer or without an event.
 */
export function wordsOf(deps: AppDeps, request: FastifyRequest): Promise<Words> {
  let words = read.get(request);
  if (words === undefined) {
    const tenant = request.tenant?.tenant_id;
    const event =
      tenant === undefined ? Promise.resolve("en") : deps.language(tenant).catch(() => "en");
    words = event.then((e) => {
      const lang = pageLanguage(e, languageFromCookie(request.headers.cookie));
      return { lang, t: translator(lang) };
    });
    read.set(request, words);
  }
  return words;
}
