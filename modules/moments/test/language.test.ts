/**
 * What Moments puts on the screens in the event's language (#1606): the catalog's coverage, the
 * built-in stories' and announcement templates' words kept with the code that has them, and the
 * event's language read from admin's settings.
 */
import { describe, expect, it } from "vitest";
import { withTenant } from "@lanstage/kit";
import { problems } from "@lanstage/kit/i18n";
import { BUILTINS } from "../src/announce/templates.js";
import { startsIn } from "../src/announce/text.js";
import { EN, FI, words } from "../src/i18n/catalog.js";
import { eventLanguage, languageReader } from "../src/language.js";
import { leaderboardView } from "../src/sources.js";
import { domainFacts, fillText } from "../src/story/fill.js";
import type { FillContext } from "../src/story/fill.js";
import { presetWords } from "../src/story/preset-words.js";
import { PRESETS } from "../src/story/presets.js";

/** A text's placeholders by name, a fallback after `|` aside: `{item.location|the stage}`. */
const names = (text: string): string[] =>
  [...text.matchAll(/\{([\w.]+)(?:\|[^{}]*)?\}/g)].map((m) => m[1] ?? "").sort();
/** Words outside its placeholders or in a fallback: placeholders alone have nothing to translate. */
const worded = (text: string): boolean =>
  /\p{L}/u.test(text.replace(/\{[^{}|]*\|([^{}]*)\}/g, "$1").replace(/\{[^{}]*\}/g, ""));

/** Every text a preset's steps and finale show, by the catalog key it reads. */
function presetTexts(): [string, string][] {
  const out: [string, string][] = [];
  const walk = (key: string, v: unknown): void => {
    if (typeof v === "string") {
      if (worded(v)) out.push([key, v]);
    } else if (typeof v === "object" && v !== null)
      for (const [k, x] of Object.entries(v))
        if (!["image_url", "path", "url", "asset_id", "target_at"].includes(k))
          walk(`${key}.${k}`, x);
  };
  for (const p of PRESETS) {
    p.round.steps.forEach((s, i) => {
      walk(`story.${p.key}.${String(i)}`, s.content);
    });
    (p.finale ?? []).forEach((s, i) => {
      walk(`story.${p.key}.finale.${String(i)}`, s.content);
    });
  }
  return out;
}

const EN_TEXTS: Readonly<Record<string, string>> = EN;
const FI_TEXTS: Readonly<Record<string, string>> = FI;

describe("Moments' screen words", () => {
  it("has every English text in Finnish, each with the same placeholders (the coverage check)", () => {
    expect(problems(EN, FI)).toEqual([]);
    // The kit's check reads `{name}` only; the stories' `{item.title}` and fallbacks count too.
    for (const key of Object.keys(EN_TEXTS))
      expect(names(FI_TEXTS[key] ?? ""), key).toEqual(names(EN_TEXTS[key] ?? ""));
  });

  it("has the words of every preset text a screen shows, as the preset writes them", () => {
    const texts = presetTexts();
    expect(texts.length).toBeGreaterThan(60);
    for (const [key, text] of texts) expect(EN_TEXTS[key], key).toBe(text);
    const story = Object.keys(EN_TEXTS).filter((k) => k.startsWith("story."));
    expect(story.sort()).toEqual(texts.map(([k]) => k).sort());
  });

  it("has the words of every built-in announcement template", () => {
    for (const t of BUILTINS)
      for (const field of ["title", "body"] as const)
        if (worded(t[field]))
          expect(EN_TEXTS[`announce.template.${t.key}.${field}`], `${t.key} ${field}`).toBe(
            t[field],
          );
  });
});

describe("the event's language", () => {
  const admin = (values: Record<string, unknown>, fails = false) => ({
    ensure: () => (fails ? Promise.reject(new Error("admin is down")) : Promise.resolve()),
    get: (key: string, fallback: string | number | boolean) =>
      (values[key] ?? fallback) as string | number | boolean,
  });

  it("is admin's `language` setting, English without one, unreadable or unknown", async () => {
    expect(await eventLanguage(admin({ language: "fi" }))).toBe("fi");
    expect(await eventLanguage(admin({}))).toBe("en");
    expect(await eventLanguage(admin({ language: "sv" }))).toBe("en");
    expect(await eventLanguage(admin({ language: "fi" }, true))).toBe("en");
    expect(await eventLanguage(undefined)).toBe("en");
  });

  it("answers English for a while after a failed read, so a down admin never holds the tick", async () => {
    let asked = 0;
    let down = true;
    let clock = 0;
    const settings = {
      ensure: () => {
        asked += 1;
        return down ? Promise.reject(new Error("admin is down")) : Promise.resolve();
      },
      get: () => "fi",
    };
    const read = languageReader(settings, () => clock);
    const inDemo = () => withTenant("demo", read);
    expect(await inDemo()).toBe("en");
    down = false;
    clock = 29_000;
    expect(await inDemo()).toBe("en");
    expect(asked).toBe(1);
    clock = 30_000;
    expect(await inDemo()).toBe("fi");
    expect(asked).toBe(2);
  });
});

describe("a built-in story's words", () => {
  const meal = PRESETS.find((p) => p.key === "meal_served");
  const served = meal?.round.steps[1]?.content ?? {};

  it("shows the preset's own text in the event's language, and leaves a changed one as written", () => {
    expect(presetWords(meal ?? { preset: null }, false, 1, served, "fi")).toMatchObject({
      title: "{item.title} on tarjolla",
      subtitle: "{item.location|Tule syömään}",
    });
    const changed = { ...served, title: "{item.title} is ready" };
    expect(presetWords(meal ?? { preset: null }, false, 1, changed, "fi")).toMatchObject({
      title: "{item.title} is ready",
      subtitle: "{item.location|Tule syömään}",
    });
    expect(presetWords(meal ?? { preset: null }, false, 1, served, "en")).toEqual(served);
    // An own story, or a step moved to another place, is the organiser's: as written.
    expect(presetWords({ preset: null }, false, 1, served, "fi")).toEqual(served);
    expect(presetWords(meal ?? { preset: null }, false, 0, served, "fi")).toEqual(served);
  });

  it("switches a finale's texts and a QR's label too", () => {
    const quiet = PRESETS.find((p) => p.key === "quiet_hours_soon");
    const finale = quiet?.finale?.[0]?.content ?? {};
    expect(presetWords(quiet ?? { preset: null }, true, 0, finale, "fi")).toMatchObject({
      title: "Hyvää yötä",
    });
    const doors = PRESETS.find((p) => p.key === "doors_open");
    const qr = doors?.round.steps[3]?.content ?? {};
    expect(presetWords(doors ?? { preset: null }, false, 3, qr, "fi")).toEqual({
      qr: { path: "/notify/", label: "Ilmoittaudu paikalle ovella" },
    });
  });
});

describe("times and counts by the language", () => {
  const ctx = (lang: "en" | "fi"): FillContext => ({
    facts: {
      "item.starts_at": "21:00",
      "@item.starts_at": "2026-01-01T21:00:00Z",
      "order.closes_at": "19:00",
    },
    now: Date.parse("2026-01-01T20:45:00Z"),
    t: 0,
    timeZone: "UTC",
    eventName: "Demo Event",
    eventStartsAt: null,
    eventEndsAt: "2026-01-02T02:00:00Z",
    hostname: null,
    lang,
  });

  it("fills a story's times and its starts-in in the event's language", () => {
    const text =
      "{item.starts_at} · {order.closes_at} · {event.ends_at} · {now.time} · {item.starts_in}";
    expect(fillText(text, ctx("en"))).toBe("21:00 · 19:00 · 02:00 · 20:45 · 15 minutes");
    expect(fillText(text, ctx("fi"))).toBe("21.00 · 19.00 · 02.00 · 20.45 · 15 minuutin");
  });

  it("sets a match's sides with an en dash in Finnish, as the hub's Finnish cards (#1606)", () => {
    const facts = domainFacts("tournament.match.called", { match: { label: "M1", teams: [{ name: "Team Red" }, { name: "Team vs Blue" }] } }, "UTC"); // prettier-ignore
    expect(fillText("{match.teams}", { ...ctx("en"), facts })).toBe("Team Red vs Team vs Blue");
    expect(fillText("{match.teams}", { ...ctx("fi"), facts })).toBe("Team Red – Team vs Blue");
    // A run written before the names were kept apart keeps its text.
    expect(fillText("{match.teams}", { ...ctx("fi"), facts: { "match.teams": "A vs B" } })).toBe("A vs B"); // prettier-ignore
  });

  it("says how long until a start in either language", () => {
    const now = new Date("2026-01-01T20:00:00Z");
    expect(startsIn("2026-01-01T20:01:00Z", now)).toBe("1 minute");
    expect(startsIn("2026-01-01T20:01:00Z", now, "fi")).toBe("1 minuutin");
    expect(startsIn("2026-01-01T21:05:00Z", now, "fi")).toBe("1 h 5 min");
    expect(startsIn("2026-01-01T19:00:00Z", now)).toBe("now");
    expect(startsIn("2026-01-01T19:00:00Z", now, "fi")).toBe("hetken");
  });

  it("titles the standings in the event's language", () => {
    expect(leaderboardView([]).title).toBe("Collecting standings…");
    expect(leaderboardView([], "fi").title).toBe(words("fi")("rule.standings.collecting"));
    const top = [{ rank: 1, person: { name: "Alex" }, points: 3 }];
    expect(leaderboardView(top, "fi").title).toBe("Tilanne");
  });
});
