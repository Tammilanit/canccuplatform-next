/**
 * The words the server composes into the screens' view-models, in the event's language (#1606):
 * Screen's one catalog (src/i18n/<language>.json), the player's too. Only the platform's own
 * words go through it; an organiser's text (a title, an announcement, a pizzeria) stays as written.
 */
import { catalog, day, number } from "@lanstage/kit/i18n";
import type { Language, Words } from "@lanstage/kit/i18n";
import EN from "../i18n/en.json" with { type: "json" };
import FI from "../i18n/fi.json" with { type: "json" };

export type ScreenKey = keyof typeof EN;
export type Say = Words<ScreenKey>;

const SCREEN = catalog("screen", { en: EN, fi: FI });
const spoken = new Map<Language, Say>();

/** The words in `lang`; English when the event's language is unknown. */
export function words(lang: Language = "en"): Say {
  let say = spoken.get(lang);
  if (say === undefined) {
    say = SCREEN.words(lang);
    spoken.set(lang, say);
  }
  return say;
}

// Building an Intl formatter costs far more than using one, and a build says every box's times in
// both orientations: one formatter per time zone, or a living zone's moment came late (#1496).
const clocks = new Map<string, Intl.DateTimeFormat>();

/**
 * The time of day in the event's zone, as the kit's `clock` says it ("20.30" in Finnish, "20:30"
 * in English), from one cached formatter: the kit's builds one per call.
 */
export function timeText(at: Date | number, timeZone: string, lang: Language = "en"): string {
  let format = clocks.get(timeZone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }); // prettier-ignore
    clocks.set(timeZone, format);
  }
  return localTime(format.format(at), lang);
}

/** An English `HH:MM` the way `lang` writes a time: Finnish puts a dot between (glossary). */
export const localTime = (text: string, lang: Language = "en"): string =>
  lang === "fi" ? text.replace(/\b(\d{1,2}):(\d{2})\b/g, "$1.$2") : text;

/** The short weekday, "Fri" or "pe" (the kit's day without its date). */
export const weekday = (at: number, timeZone: string, lang: Language = "en"): string =>
  day(new Date(at), timeZone, lang).split(" ")[0] ?? "";

/** A count with its thousands, "1,234" or "1 234". */
export const count = (n: number, lang: Language = "en"): string => number(n, lang);

/** A graph's bars with their hours as `lang` writes a time (graph.ts reckons in `HH:MM`). */
export function localGraph<
  G extends { points: readonly { time_text: string; tick_text?: string }[] },
>(graph: G, lang: Language = "en"): G {
  if (lang === "en") return graph;
  const points = graph.points.map((p) => ({
    ...p,
    time_text: localTime(p.time_text, lang),
    ...(p.tick_text === undefined ? {} : { tick_text: localTime(p.tick_text, lang) }),
  }));
  return { ...graph, points };
}

/** A peak (`{ count, at, time_text }`, stats.ts) with its time as `lang` writes it. */
export function localPeak(peak: unknown, lang: Language = "en"): unknown {
  if (lang === "en" || peak === null || typeof peak !== "object") return peak;
  const { time_text } = peak as { time_text?: unknown };
  return typeof time_text === "string" ? { ...peak, time_text: localTime(time_text, lang) } : peak;
}
