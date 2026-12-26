/**
 * The evening's stories in the event's language (#1648): the tournament sends each story's English
 * with its parts beside it (contracts/tournament.md, The screens' read), and Screen words the
 * titles and lines from its catalog. A Finnish event's stories hold no English word of ours; an
 * English event's say what the tournament's English said.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return --
   a story's view is the template's free-form view-model. */
import { describe, expect, it } from "vitest";
import type { Language } from "@lanstage/kit/i18n";
import type { TourneyFeed } from "../src/compose/tourney.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { viewOf } from "../src/compose/widgets.js";
import { STORIES, STORIES_FI } from "./stack/handed-show.mjs";

const NOW = new Date("2026-11-21T21:30:00Z");

// As modules/tournament/src/show.ts writes them, the parts beside the English.
const CARD = {
  name: "Kestrel",
  initial: "K",
  badges: [{ text: "Podium ×5", kind: "podium", n: 5 }, { text: "First win", kind: "first_win", n: 1 }], // prettier-ignore
  points: 14,
  best: { place: "1st", rank: 1, session: "Demo Arena 5v5" },
  photo_url: null,
};
const SPOTLIGHTS = {
  title: "Spotlight",
  cards: [
    { ...CARD, headline: "3 podiums in a row", headline_kind: "podiums", headline_n: 3 },
    { ...CARD, name: "Nova", initial: "N", points: 1, headline: "2 wins in a row", headline_kind: "wins", headline_n: 2 }, // prettier-ignore
    { ...CARD, name: "Juno", initial: "J", headline: "Most MVPs tonight", headline_kind: "most_mvps", headline_n: null }, // prettier-ignore
    { ...CARD, name: "Pike", initial: "P", headline: "First win ever", headline_kind: "first_win", headline_n: null }, // prettier-ignore
  ],
};
const stat = (s: string, title: string, value: number, text: string) => ({ stat: s, title, name: "Nova", initial: "N", value, text, session: "Demo Arena 5v5" }); // prettier-ignore
const STATS = {
  title: "Tonight's numbers",
  cards: [
    stat("kills", "Most kills tonight", 24, "24 kills"),
    stat("score", "Highest score tonight", 3120, "3120 score"),
    stat("assists", "Most assists tonight", 1, "1 assists"),
    stat("deaths", "Most deaths tonight", 9, "9 deaths"),
  ],
};
const RIVALRY = { title: "Rivalry", a: { name: "Kestrel", initial: "K", wins: 2 }, b: { name: "Juno", initial: "J", wins: 1 }, played: 3, text: "2–1 tonight" }; // prettier-ignore
const CLIMBER = { title: "Biggest climber", name: "Pike", initial: "P", before: 9, after: 4, delta: 5, points: 9, text: "9th → 4th tonight" }; // prettier-ignore
const RECAP = {
  title: "Recap",
  session: { id: "ts_1", name: "Demo Arena 5v5" },
  winner: "Nova",
  podium: [
    { place: "1st", rank: 1, name: "Nova", initial: "N", points: 4 },
    { place: "2nd", rank: 2, name: "Juno", initial: "J", points: 3 },
    { place: "3rd", rank: 3, name: "Pike", initial: "P", points: 2 },
  ],
  awards: [{ text: "MVP · Nova +2" }],
  stat: { text: "Most kills: Nova · 24", kind: "kills", name: "Nova", value: 24 },
};
const MOMENTS = {
  title: "Best moments",
  photo_url: null,
  moments: [
    { kind: "winner", kicker: "Demo Arena 5v5", headline: "Nova takes 1st", name: "Nova", initial: "N" }, // prettier-ignore
    { kind: "stat", stat: "kills", value: 1, kicker: "Demo Arena 5v5", headline: "1 kills", name: "Nova", initial: "N" }, // prettier-ignore
    { kind: "stat", stat: "score", value: 3120, kicker: "Demo Arena 5v5", headline: "3120 score", name: "Nova", initial: "N" }, // prettier-ignore
    { kind: "award", kicker: "Demo Arena 2v2", headline: "MVP +2", name: "Juno", initial: "J" },
  ],
};
const FEED: TourneyFeed = { phase: null, bracket: null, leaderboard: null, progress: null, finalists: null, changes_at: null, spotlights: SPOTLIGHTS, stat_highlights: STATS, rivalry: RIVALRY, climber: CLIMBER, recap: RECAP, best_moments: MOMENTS }; // prettier-ignore

const facts = (lang: Language, tourney: TourneyFeed = FEED): ZoneFacts => ({
  now: NOW,
  timeZone: "Europe/Helsinki",
  origin: "https://demo.example",
  eventName: "Demo Event",
  lang,
  logoUrl: null,
  agenda: { current: [], next: [] },
  venue: null,
  ticker: { text: null, until: null, source: null },
  tourney,
});
const story = (type: string, lang: Language, feed?: TourneyFeed): any => viewOf(type, {}, facts(lang, feed)); // prettier-ignore

/** Every text a story's view holds, its parts' kinds left out: they are no words. */
function texts(v: unknown, key = ""): string[] {
  if (typeof v === "string") return ["kind", "stat", "headline_kind"].includes(key) ? [] : [v];
  if (Array.isArray(v)) return v.flatMap((x) => texts(x));
  if (v === null || typeof v !== "object") return [];
  return Object.entries(v).flatMap(([k, x]) => texts(x, k));
}

/** The tournament's and the stories' English (show.ts, player-card.ts). */
const ENGLISH = /\b(?:Spotlight|Tonight|tonight|numbers|Rivalry|Biggest|climber|Recap|Best|moments|wins?|podiums?|Podium|in a row|Most|MVPs|First|ever|kills?|score|Highest|assists?|deaths?|takes|\d+(?:st|nd|rd|th)|season|points?|player)\b/; // prettier-ignore

const TYPES = ["player_spotlight", "stat_highlight", "rivalry", "climber", "session_recap", "best_moments"]; // prettier-ignore

describe("the evening's stories in a Finnish event", () => {
  it.each(TYPES)("say no English word of ours in %s", (type) => {
    const view = story(type, "fi");
    expect(view.empty).toBe(false);
    // The organisers' and players' own words stay: names, sessions, an award's name ("MVP").
    expect(texts(view).filter((t) => ENGLISH.test(t))).toEqual([]);
  });

  it("words the spotlight's headlines, badges, best place and points", () => {
    const view = story("player_spotlight", "fi");
    expect(view.title).toBe("Valokeilassa");
    expect(view.cards.map((c: any) => c.headline)).toEqual(["3 palkintopallia putkeen", "2 voittoa putkeen", "Illan eniten MVP-palkintoja", "Ensimmäinen voitto koskaan"]); // prettier-ignore
    expect(view.cards[0]).toMatchObject({ badges: [{ text: "Palkintopalli ×5" }, { text: "Ensimmäinen voitto" }], best: { place: "1." }, points_word: "kauden pistettä" }); // prettier-ignore
    expect(view.cards[1].points_word).toBe("kauden piste");
  });

  it("words tonight's numbers, the number big and its word beside it", () => {
    const view = story("stat_highlight", "fi");
    expect(view.title).toBe("Illan luvut");
    expect(view.cards.map((c: any) => [c.title, c.lead, c.value, c.unit])).toEqual([
      ["Illan eniten tappoja", "", 24, "tappoa"],
      ["Illan paras tulos", "tulos", 3120, ""],
      ["Illan eniten avustuksia", "", 1, "avustus"],
      ["Illan eniten kuolemia", "", 9, "kuolemaa"],
    ]);
    expect(view.cards.map((c: any) => c.text)).toEqual(["24 tappoa", "tulos 3120", "1 avustus", "9 kuolemaa"]); // prettier-ignore
  });

  it("words the rivalry, the climber, the recap and the best moments", () => {
    expect(story("rivalry", "fi")).toMatchObject({ title: "Rivaalit", text: "2–1 tänä iltana" });
    expect(story("climber", "fi")).toMatchObject({ title: "Suurin nousija", text: "9. → 4. tänä iltana" }); // prettier-ignore
    const recap = story("session_recap", "fi");
    expect(recap.title).toBe("Kooste");
    expect(recap.podium.map((p: any) => p.place)).toEqual(["1.", "2.", "3."]);
    expect(recap.stat.text).toBe("Eniten tappoja: Nova · 24");
    expect(recap.awards).toEqual([{ text: "MVP · Nova +2" }]);
    const moments = story("best_moments", "fi");
    expect(moments.title).toBe("Parhaat hetket");
    expect(moments.moments.map((m: any) => m.headline)).toEqual(["Nova voitti", "1 tappo", "tulos 3120", "MVP +2"]); // prettier-ignore
  });

  it("keeps a read's own text where it has no parts (an older tournament)", () => {
    const old: TourneyFeed = { ...FEED, spotlights: { title: "Spotlight", cards: [{ ...CARD, headline: "3 podiums in a row" }] }, stat_highlights: { title: "Tonight's numbers", cards: [{ stat: "frags", title: "Most frags tonight", value: 3, text: "3 frags" }] }, best_moments: { ...MOMENTS, moments: [{ kicker: "Demo Arena", headline: "Nova takes 1st", name: "Nova", initial: "N" }] } }; // prettier-ignore
    expect(story("player_spotlight", "fi", old).cards[0].headline).toBe("3 podiums in a row");
    expect(story("stat_highlight", "fi", old).cards[0]).toMatchObject({ title: "Most frags tonight", text: "3 frags", lead: "", unit: "frags" }); // prettier-ignore
    expect(story("best_moments", "fi", old).moments[0].headline).toBe("Nova takes 1st");
  });
});

describe("the evening's stories in an English event", () => {
  it("say what the tournament's English said", () => {
    expect(story("player_spotlight", "en")).toMatchObject({ title: "Spotlight", cards: SPOTLIGHTS.cards.map((c) => ({ headline: c.headline })) }); // prettier-ignore
    expect(story("player_spotlight", "en").cards.map((c: any) => c.points_word)).toEqual(["season points", "season point", "season points", "season points"]); // prettier-ignore
    const stats = story("stat_highlight", "en");
    expect(stats.title).toBe("Tonight's numbers");
    expect(stats.cards.map((c: any) => [c.title, c.text, c.lead, c.unit])).toEqual([
      ["Most kills tonight", "24 kills", "", "kills"],
      ["Highest score tonight", "3120 score", "", "score"],
      // The one fix: a count of 1 reads as one.
      ["Most assists tonight", "1 assist", "", "assist"],
      ["Most deaths tonight", "9 deaths", "", "deaths"],
    ]);
    expect(story("rivalry", "en")).toMatchObject({ title: "Rivalry", text: RIVALRY.text });
    expect(story("climber", "en")).toMatchObject({ title: "Biggest climber", text: CLIMBER.text });
    expect(story("session_recap", "en")).toMatchObject({ title: "Recap", podium: RECAP.podium.map((p) => ({ place: p.place })), stat: { text: RECAP.stat.text } }); // prettier-ignore
    expect(story("best_moments", "en").moments.map((m: any) => m.headline)).toEqual(["Nova takes 1st", "1 kill", "3120 score", "MVP +2"]); // prettier-ignore
  });
});

// The stack's handed stories (test/stack/handed-show.mjs) are what compose hands from this read.
const HANDED_READ: TourneyFeed = {
  ...FEED,
  spotlights: { title: "Spotlight", cards: [{ ...CARD, best: { place: "1st", rank: 1, session: "Demo Racer" }, badges: [{ text: "Podium ×5", kind: "podium", n: 5 }, { text: "First win", kind: "first_win", n: 1 }, { text: "Win streak ×2", kind: "streak", n: 2 }], headline: "3 podiums in a row", headline_kind: "podiums", headline_n: 3 }] }, // prettier-ignore
  stat_highlights: { title: "Tonight's numbers", cards: [stat("kills", "Most kills tonight", 24, "24 kills")] }, // prettier-ignore
  rivalry: { ...RIVALRY, b: { ...RIVALRY.b, wins: 2 }, played: 4, text: "2–2 tonight" },
  climber: { ...CLIMBER, name: "Player Nine" },
  recap: { ...RECAP, session: { id: "ts_demo", name: "Demo Arena 5v5" }, podium: [{ place: "1st", rank: 1, name: "Nova", initial: "N", points: 6 }, { place: "2nd", rank: 2, name: "Kestrel", initial: "K", points: 4 }, { place: "3rd", rank: 3, name: "Juno", initial: "J", points: 3 }] }, // prettier-ignore
  best_moments: { ...MOMENTS, moments: [MOMENTS.moments[0]] },
};

describe("the stack's handed stories", () => {
  it.each(TYPES)("hand %s as compose says it, in English and in Finnish", (type) => {
    expect(story(type, "en", HANDED_READ)).toMatchObject(STORIES[type] ?? {});
    expect(story(type, "fi", HANDED_READ)).toMatchObject(STORIES_FI[type] ?? {});
  });
});
