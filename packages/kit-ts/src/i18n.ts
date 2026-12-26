/**
 * Texts per language (#1601; D13 A of docs/briefs/step-14-hardening.md): each module keeps its
 * texts in one JSON file per language (`en.json`, `fi.json`, keys by page), and this reads them.
 * The twin of kit-py's lanstage_kit.i18n: the same file shape, plural forms and formats.
 *
 * A message is plain text with `{name}` for a value, or an ICU plural:
 * `{n, plural, =0 {none} one {# seat} other {# seats}}`, `#` being the number in the language's
 * format. English is the floor: a text missing in Finnish reads in English, logged once, never as
 * its key (E13 A); a key with no English text throws, a bug the module's tests catch.
 */

/** What admin's `language` setting offers, English first (contracts/admin.md). */
export const LANGUAGES = ["en", "fi"] as const;
export type Language = (typeof LANGUAGES)[number];
/** A browser's own choice (D15 A): every module's attendee pages read it; Notify's Language
 * page sets it, and keeps a member's choice with the person too, for their alerts. */
export const LANGUAGE_COOKIE = "lanstage_lang";

export type Texts = Readonly<Record<string, string>>;
export type Values = Readonly<Record<string, string | number>>;

/** A language someone chose, or null for "follow the event" or anything else. */
export const choiceOf = (value: unknown): Language | null =>
  (LANGUAGES as readonly unknown[]).includes(value) ? (value as Language) : null;

/** The event's language as admin's setting holds it; English for anything else. */
export const languageOf = (value: unknown): Language => choiceOf(value) ?? "en";

/** The language a person reads the attendee pages in: their own choice, else the event's. */
export const pageLanguage = (event: unknown, own?: unknown): Language =>
  choiceOf(own) ?? languageOf(event);

/** The browser's own choice from a Cookie header, or null. */
export function languageFromCookie(header: string | undefined): Language | null {
  for (const part of (header ?? "").split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === LANGUAGE_COOKIE) return choiceOf(value);
  }
  return null;
}

function local(value: Date, zone: string): Record<string, string> {
  let format: Intl.DateTimeFormat;
  const options: Intl.DateTimeFormatOptions = {
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    day: "numeric",
    month: "numeric",
  };
  try {
    format = new Intl.DateTimeFormat("en-GB", { ...options, timeZone: zone });
  } catch {
    format = new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
  }
  return Object.fromEntries(format.formatToParts(value).map((p) => [p.type, p.value]));
}

const FI_DAYS: Record<string, string> = {
  Mon: "ma",
  Tue: "ti",
  Wed: "ke",
  Thu: "to",
  Fri: "pe",
  Sat: "la",
  Sun: "su",
};
const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"].concat([
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
]);

/** The time of day: "20.30" in Finnish, "20:30" in English. Texts add Finnish "klo". */
export function clock(value: Date, zone: string, lang: string): string {
  const p = local(value, zone);
  return `${p.hour}${lang === "fi" ? "." : ":"}${p.minute}`;
}

/** The day: "la 14.11." in Finnish, "Sat 14 Nov" in English. */
export function day(value: Date, zone: string, lang: string): string {
  const p = local(value, zone);
  const weekday = p.weekday ?? "";
  // en-GB pads a day and month it writes beside an hour ("01"); a day is written without.
  const date = Number(p.day);
  if (lang === "fi") return `${FI_DAYS[weekday] ?? weekday} ${date}.${Number(p.month)}.`;
  return `${weekday} ${date} ${EN_MONTHS[Number(p.month) - 1]}`;
}

/** A number: "1 234,5" in Finnish (a no-break space between thousands), "1,234.5" in English. */
export function number(value: number, lang: string): string {
  const text = new Intl.NumberFormat("en-US", { maximumFractionDigits: 10 }).format(value);
  return lang === "fi" ? text.replace(/,/g, "\u00a0").replace(".", ",") : text;
}

// Names are ASCII in both kits (kit-py's \w would match ä).
const PLURAL = /\{([A-Za-z0-9_]+), plural,/g;
const VALUE = /\{([A-Za-z0-9_]+)\}/g;
const FORM = /\s*(=\d+|zero|one|two|few|many|other)\s*\{/y;

function closing(text: string, start: number): number {
  let depth = 1;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return i;
  }
  throw new Error(`unclosed brace in ${JSON.stringify(text)}`);
}

function plural(body: string, n: string | number | undefined, lang: string): string {
  const forms: Record<string, string> = {};
  let at = 0;
  for (;;) {
    FORM.lastIndex = at;
    const m = FORM.exec(body);
    if (!m) break;
    const end = closing(body, FORM.lastIndex);
    forms[m[1] ?? ""] = body.slice(FORM.lastIndex, end);
    at = end + 1;
  }
  // English and Finnish both tell one from many, and nothing else.
  const form = forms[`=${n}`] ?? forms[n === 1 ? "one" : "other"] ?? "";
  return form.replace(/#/g, typeof n === "number" ? number(n, lang) : String(n ?? 0));
}

/** `message` with its values filled in, plurals first. */
export function render(message: string, values: Values, lang: string): string {
  let out = "";
  let at = 0;
  PLURAL.lastIndex = 0;
  for (let m = PLURAL.exec(message); m; m = PLURAL.exec(message)) {
    out += message.slice(at, m.index);
    const end = closing(message, PLURAL.lastIndex);
    out += plural(message.slice(PLURAL.lastIndex, end), values[m[1] ?? ""], lang);
    at = end + 1;
    PLURAL.lastIndex = at;
  }
  out += message.slice(at);
  return out.replace(VALUE, (whole, name: string) =>
    name in values ? String(values[name]) : whole,
  );
}

/** The values `message` takes: each plural's number and every `{name}`, inside its forms too. A
 * form itself (`=0 {none}`) is text, so one word there is no placeholder (#1604). */
function holes(message: string, found: Set<string>): Set<string> {
  let rest = "";
  let at = 0;
  const plural = new RegExp(PLURAL.source, "g");
  for (let m = plural.exec(message); m; m = plural.exec(message)) {
    rest += message.slice(at, m.index);
    found.add(m[1] ?? "");
    const end = closing(message, plural.lastIndex);
    const body = message.slice(plural.lastIndex, end);
    const form = new RegExp(FORM.source, "y");
    for (let f = form.exec(body); f; f = form.exec(body)) {
      const close = closing(body, form.lastIndex);
      holes(body.slice(form.lastIndex, close), found);
      form.lastIndex = close + 1;
    }
    at = end + 1;
    plural.lastIndex = at;
  }
  rest += message.slice(at);
  for (const m of rest.matchAll(VALUE)) found.add(m[1] ?? "");
  return found;
}

const placeholders = (message: string): string[] => [...holes(message, new Set())].sort();

/** What the coverage check refuses in `own` against `en`: a missing or empty text, a text
 * English does not have, or other placeholders than the English one's. */
export function problems(en: Texts, own: Texts): string[] {
  const out: string[] = [];
  for (const key of Object.keys(en)) if (!(key in own)) out.push(`${key}: no text`);
  for (const [key, text] of Object.entries(own)) {
    if (!text.trim()) out.push(`${key}: empty`);
    if (!(key in en)) out.push(`${key}: not an English text`);
    else if (placeholders(text).join() !== placeholders(en[key] ?? "").join())
      out.push(
        `${key}: placeholders ${placeholders(text).join()}, English has ${placeholders(en[key] ?? "").join()}`,
      );
  }
  return out;
}

export interface Words<K extends string = string> {
  (key: K, values?: Values): string;
  readonly lang: Language;
}

export interface Catalog<K extends string = string> {
  words(lang: unknown): Words<K>;
}

/** Where a missing text is logged: the module's logger (pino's `warn(object, message)`). */
export interface MissingLog {
  warn(object: object, message: string): void;
}

const said = new Set<string>();

/** A module's or package's texts, by language: `en` all of them, any other some. */
export function catalog<E extends Texts>(
  name: string,
  texts: { en: E } & Partial<Record<Language, Texts>>,
  log: MissingLog = {
    warn: (o, m) => {
      console.warn(m, o);
    },
  },
): Catalog<Extract<keyof E, string>> {
  return {
    words(value) {
      const lang = languageOf(value);
      const all: Partial<Record<Language, Texts>> = texts;
      const english: Texts = texts.en;
      const own: Texts = all[lang] ?? {};
      const say = (key: string, values: Values = {}): string => {
        let text = own[key];
        if (text === undefined) {
          text = english[key];
          if (text === undefined) throw new Error(`no text ${key} in ${name}`);
          if (lang !== "en" && !said.has(`${name} ${lang} ${key}`)) {
            said.add(`${name} ${lang} ${key}`);
            log.warn(
              { catalog: name, language: lang, key },
              `text ${key} has no ${lang}, shown in English`,
            );
          }
        }
        return render(text, values, lang);
      };
      return Object.assign(say, { lang });
    },
  };
}
