/**
 * Every text a visitor reads on the tournament's pages, behind a key in src/i18n/<language>.json
 * (#1604, as Food's #1601), read by the kit's catalog: the page's language (the person's own, else
 * the event's) picks the file, and a text missing in Finnish reads in English, logged once. The
 * organisers' pages stay English and take none of these. Names people typed (sessions, teams,
 * nicks, games) are values, never translated.
 */
import { catalog, choiceOf, languageFromCookie, pageLanguage } from "@lanstage/kit";
import type { Words } from "@lanstage/kit";
import type { FastifyRequest } from "fastify";
import EN from "../i18n/en.json" with { type: "json" };
import FI from "../i18n/fi.json" with { type: "json" };
import type { AppDeps } from "../http.js";
import type { ApiAnswer } from "./kit.js";

export { EN, FI };
export type MessageKey = keyof typeof EN;
/** `t(key, values)` in its language, `t.lang`. */
export type Translate = Words<MessageKey>;

const TEXTS = catalog("tournament", { en: EN, fi: FI });

export const translator = (language: string): Translate => TEXTS.words(language);

/** The parts the crew's pages share with the visitors' read in English there. */
export const english = translator("en");

/**
 * The reader's language: the one a caller asks for (`?lang=`, the hub's For you), else the
 * browser's own choice (Notify's Language page), else the event's; English while admin does not
 * answer, so a page never fails for its language.
 */
export async function languageOf(
  deps: AppDeps,
  request: FastifyRequest,
  asked?: unknown,
): Promise<string> {
  const own = choiceOf(asked) ?? languageFromCookie(request.headers.cookie);
  if (own !== null) return own;
  const tenant = request.tenant?.tenant_id;
  const event = tenant === undefined ? "en" : await deps.language(tenant).catch(() => "en");
  return pageLanguage(event);
}

/** The visitor's words on this request. */
export const wordsFor = async (deps: AppDeps, request: FastifyRequest): Promise<Translate> =>
  translator(await languageOf(deps, request));

/** A place in a ranking: "2nd" in English, "2." in Finnish. */
export function placeIn(n: number, lang: string): string {
  if (lang === "fi") return `${String(n)}.`;
  return ["", "1st", "2nd", "3rd"][n] ?? `${String(n)}th`;
}

/** An API refusal in the visitor's words: by its code, else the API's own (English) text. */
export function refusalIn(t: Translate, a: ApiAnswer): ApiAnswer {
  if (t.lang === "en" || a.status < 400) return a;
  const e = (a.body.error ?? {}) as { code?: string; message?: string };
  const key = `refusal.${e.code ?? ""}`;
  const message = Object.hasOwn(EN, key)
    ? t(key as MessageKey)
    : (e.message ?? t("notice.failed_text"));
  return { ...a, body: { ...a.body, error: { ...e, message } } };
}
