// Texts per language (#1601, D13 A): the twin of kit-py's tests/test_i18n.py.
import { describe, expect, it, vi } from "vitest";
import {
  catalog,
  choiceOf,
  clock,
  day,
  languageFromCookie,
  number,
  pageLanguage,
  problems,
} from "../src/i18n.js";

const EN = {
  "now.title": "Now",
  "now.until": "until {time}",
  "now.people": "{n, plural, one {# person} other {# people}}",
  "now.only_en": "Only in English",
  "now.seats": "{n, plural, =0 {No seats} one {One seat} other {# seats}} left",
};
const FI = {
  "now.title": "Nyt",
  "now.until": "klo {time} asti",
  "now.people": "{n, plural, one {# henkilö} other {# henkilöä}}",
  "now.seats": "{n, plural, =0 {Ei paikkoja} one {Yksi paikka} other {# paikkaa}} jäljellä",
};

describe("catalog", () => {
  it("says each text in its language, English for any other", () => {
    const texts = catalog("test", { en: EN, fi: FI });
    expect(texts.words("en")("now.title")).toBe("Now");
    expect(texts.words("fi")("now.until", { time: "20.55" })).toBe("klo 20.55 asti");
    expect(texts.words("sv")("now.title")).toBe("Now");
    expect(texts.words("sv").lang).toBe("en");
  });

  it("counts in each language's plural forms", () => {
    const texts = catalog("test", { en: EN, fi: FI });
    expect(texts.words("en")("now.people", { n: 1 })).toBe("1 person");
    expect(texts.words("en")("now.people", { n: 5 })).toBe("5 people");
    expect(texts.words("fi")("now.people", { n: 1500 })).toBe("1\u00a0500 henkilöä");
    expect(texts.words("fi")("now.seats", { n: 0 })).toBe("Ei paikkoja jäljellä");
    expect(texts.words("en")("now.seats", { n: 3 })).toBe("3 seats left");
  });

  it("shows a missing Finnish text in English and logs it once", () => {
    const warn = vi.fn();
    const texts = catalog("test", { en: EN, fi: FI }, { warn });
    expect(texts.words("fi")("now.only_en")).toBe("Only in English");
    expect(texts.words("fi")("now.only_en")).toBe("Only in English");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[1])).toContain("now.only_en");
  });

  it("names the coverage check's problems", () => {
    const found = problems(
      { "a.b": "until {time}", "a.c": "x" },
      { "a.b": "klo {aika}", "a.d": "y" },
    );
    expect(found.some((p) => p.includes("a.b") && p.includes("time"))).toBe(true);
    expect(found.some((p) => p.startsWith("a.c"))).toBe(true);
    expect(found.some((p) => p.startsWith("a.d"))).toBe(true);
    expect(problems(EN, { ...FI, "now.only_en": "Vain englanniksi" })).toEqual([]);
  });

  it("takes a one-word plural form for no placeholder (#1604)", () => {
    const en = { a: "{n, plural, =0 {none} one {# seat} other {# seats}} for {who}" };
    expect(problems(en, { a: "{n, plural, =0 {ei yhtään} one {# paikka} other {# paikkaa}} {who}" })).toEqual([]); // prettier-ignore
    expect(problems(en, { a: "{n, plural, =0 {nolla} other {# paikkaa}}" })).toHaveLength(1);
    expect(problems({ a: "{n, plural, one {{who} and # more} other {x}}" }, { a: "{n, plural, other {{who} +#}}" })).toEqual([]); // prettier-ignore
  });
});

const SAT = new Date("2026-11-14T18:30:00Z"); // 20.30 in Helsinki

describe("formats", () => {
  it("writes times, days and numbers by language", () => {
    expect(clock(SAT, "Europe/Helsinki", "fi")).toBe("20.30");
    expect(clock(SAT, "Europe/Helsinki", "en")).toBe("20:30");
    expect(day(SAT, "Europe/Helsinki", "fi")).toBe("la 14.11.");
    // A one-digit day and month keep one digit: "to 1.1.", never "to 01.01." (#1606).
    expect(day(new Date("2026-01-01T12:00:00Z"), "UTC", "fi")).toBe("to 1.1.");
    expect(day(new Date("2026-01-01T12:00:00Z"), "UTC", "en")).toBe("Thu 1 Jan");
    expect(day(SAT, "Europe/Helsinki", "en")).toBe("Sat 14 Nov");
    expect(number(1234.5, "fi")).toBe("1\u00a0234,5");
    expect(number(1234.5, "en")).toBe("1,234.5");
  });
});

describe("whose language", () => {
  it("takes the person's own choice over the event's", () => {
    expect(pageLanguage("fi")).toBe("fi");
    expect(pageLanguage(undefined)).toBe("en");
    expect(pageLanguage("de")).toBe("en");
    expect(pageLanguage("fi", "en")).toBe("en");
    expect(pageLanguage("en", "fi")).toBe("fi");
    expect(pageLanguage("fi", "follow")).toBe("fi");
    expect(choiceOf("")).toBeNull();
  });

  it("reads the browser's choice from its cookie", () => {
    expect(languageFromCookie("a=1; lanstage_lang=fi; b=2")).toBe("fi");
    expect(languageFromCookie("lanstage_lang=xx")).toBeNull();
    expect(languageFromCookie(undefined)).toBeNull();
  });
});
