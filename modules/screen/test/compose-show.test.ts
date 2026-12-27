/**
 * The evening's stories on the screens (#950): the tournament's read feeds `player_spotlight`,
 * `stat_highlight`, `rivalry`, `climber`, `session_recap` and `best_moments`, each empty (and
 * skipped in its box's rotation) while the read has nothing for it.
 */
import { describe, expect, it } from "vitest";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { viewOf } from "../src/compose/widgets.js";
import type { TourneyFeed } from "../src/compose/tourney.js";
import { SHOW_TYPES } from "../src/compose/show.js";

const NOW = new Date("2026-11-21T21:30:00Z");

function facts(over: Partial<TourneyFeed> | null): ZoneFacts {
  return {
    now: NOW,
    timeZone: "Europe/Helsinki",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    tourney:
      over === null
        ? null
        : {
            phase: null,
            bracket: null,
            leaderboard: null,
            progress: null,
            finalists: null,
            changes_at: null,
            ...over,
          },
  };
}

const CARD = {
  name: "Kestrel",
  initial: "K",
  headline: "3 podiums in a row",
  badges: [
    { text: "Podium ×5" },
    { text: "First win" },
    { text: "Win streak ×2" },
    { text: "MVP" },
  ],
  points: 14,
  best: { place: "1st", session: "Demo Arena 5v5" },
  photo_url: null,
};

const fed = facts({
  spotlights: { title: "Spotlight", cards: [CARD] },
  stat_highlights: { title: "Tonight's numbers", cards: [{ stat: "kills", text: "24 kills" }] },
  rivalry: { title: "Rivalry", a: { name: "Kestrel", wins: 2 }, b: { name: "Juno", wins: 2 } },
  climber: { title: "Biggest climber", name: "Pike", delta: 5, text: "9th → 4th tonight" },
  recap: { title: "Recap", session: { id: "ts_1", name: "Demo Arena 5v5" }, podium: [] },
  best_moments: { title: "Best moments", photo_url: null, moments: [{ headline: "MVP +2" }] },
});

describe("the evening's stories", () => {
  it("are the six show widgets", () => {
    expect(SHOW_TYPES).toEqual([
      "player_spotlight",
      "stat_highlight",
      "rivalry",
      "climber",
      "session_recap",
      "best_moments",
    ]);
  });

  it("feeds the spotlight with the player card, its first three badges in one row", () => {
    const view = viewOf("player_spotlight", {}, fed);
    expect(view).toMatchObject({ empty: false, title: "Spotlight" });
    // Its points' word beside the number, one or many (#1648).
    expect(view.cards).toEqual([{ ...CARD, badges: CARD.badges.slice(0, 3), points_word: "season points" }]); // prettier-ignore
  });

  it("feeds each story from its own part of the read", () => {
    expect(viewOf("stat_highlight", {}, fed)).toMatchObject({ cards: [{ text: "24 kills" }] });
    expect(viewOf("rivalry", {}, fed)).toMatchObject({ a: { name: "Kestrel" }, b: { name: "Juno" } }); // prettier-ignore
    expect(viewOf("climber", {}, fed)).toMatchObject({ name: "Pike", text: "9th → 4th tonight" });
    expect(viewOf("session_recap", {}, fed)).toMatchObject({ session: { name: "Demo Arena 5v5" } });
    expect(viewOf("best_moments", {}, fed)).toMatchObject({ moments: [{ headline: "MVP +2" }] });
  });

  it("has nothing to show without the read or before the evening's first result", () => {
    for (const type of SHOW_TYPES) {
      expect(viewOf(type, {}, facts(null)).empty).toBe(true);
      // A tournament that does not send the stories yet: as empty as one with none.
      expect(viewOf(type, {}, facts({})).empty).toBe(true);
    }
  });
});
