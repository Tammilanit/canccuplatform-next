/**
 * A removed player and a winner card's points in the event's language (#1648): the tournament and
 * the matches module write a person removed for privacy as "Removed player", into the screens' read
 * and into the events Moments makes claims of; Screen says it in its event's language wherever it
 * stands, and a winner card's word after its points reads right with 1.
 */
import { describe, expect, it } from "vitest";
import type { Override } from "../src/compose/claims.js";
import { removedIn, spokenClaim } from "../src/compose/spoken.js";
import { words } from "../src/compose/words.js";

// The read as the tournament writes it after a privacy delete (screen-feed.ts, screen-window.ts).
const FEED = {
  leaderboard: { rows: [{ rank: 1, name: "Nova", initial: "N", points: 16 }, { rank: 2, name: "Removed player", initial: "R", points: 14 }] }, // prettier-ignore
  phase: { kind: "reveal", results: [{ rank: 1, name: "Removed player 2", points: 3 }], line: "· and Removed player drop below the cut" }, // prettier-ignore
};

const claim = (template: string, content: Record<string, unknown>): Override => ({ id: "o1", kind: "block", zones: ["main"], rank: 40, template, content, starts_at: "2026-11-21T20:00:00Z", ends_at: null, regions: ["hero"], expires_at: null, sound: null, steps: null, on_end: "resume" }) as Override; // prettier-ignore

describe("a removed player on a Finnish screen", () => {
  it("is said in Finnish wherever the read names one, the initial with the name", () => {
    expect(removedIn(FEED, "fi")).toEqual({
      leaderboard: { rows: [FEED.leaderboard.rows[0], { rank: 2, name: "Poistettu pelaaja", initial: "P", points: 14 }] }, // prettier-ignore
      phase: { kind: "reveal", results: [{ rank: 1, name: "Poistettu pelaaja 2", points: 3 }], line: "· and Poistettu pelaaja drop below the cut" }, // prettier-ignore
    });
  });

  it("is said in a claim Moments made of a tournament event", () => {
    const called = claim("match_called", { label: "Final", teams: [{ name: "Nova" }, { name: "Removed player" }] }); // prettier-ignore
    expect(spokenClaim(called, "fi").content).toEqual({ label: "Final", teams: [{ name: "Nova" }, { name: "Poistettu pelaaja" }] }); // prettier-ignore
  });

  it("is said in a storyboard claim's steps, and a winner card step gets its points word", () => {
    const steps = [
      { template: "match_called", content: { label: "Final", teams: "Nova · Removed player" }, duration_ms: 4000 },
      { template: "winner_card", content: { name: "Removed player", initial: "R", points: 1 }, duration_ms: 6000 },
    ]; // prettier-ignore
    const story = { ...claim("match_called", { label: "Final" }), steps } as Override;
    const shown = spokenClaim(story, "fi").steps;
    expect(shown?.[0]).toEqual({ ...steps[0], content: { label: "Final", teams: "Nova · Poistettu pelaaja" } }); // prettier-ignore
    expect(shown?.[1]?.content).toEqual({ name: "Poistettu pelaaja", initial: "P", points: 1, points_word: "piste" }); // prettier-ignore
    expect(spokenClaim(story, "en").steps?.[1]?.content.points_word).toBe("point");
    expect(spokenClaim(story, "en").steps?.[0]).toBe(steps[0]);
  });

  it("stays as it is on an English screen, nothing copied", () => {
    expect(removedIn(FEED, "en")).toBe(FEED);
    const called = claim("match_called", { teams: [{ name: "Removed player" }] });
    expect(spokenClaim(called, "en")).toBe(called);
  });
});

describe("a winner card's points", () => {
  it("has its word one or many, in the event's language", () => {
    const card = (points: number) => claim("winner_card", { title: "Demo Arena", points });
    expect(spokenClaim(card(1), "en").content.points_word).toBe("point");
    expect(spokenClaim(card(12), "en").content.points_word).toBe("points");
    expect(spokenClaim(card(1), "fi").content.points_word).toBe("piste");
    expect(spokenClaim(card(12), "fi").content.points_word).toBe("pistettä");
    // Without points the card draws none, and needs no word.
    expect(spokenClaim(claim("winner_card", { title: "X", points: null }), "fi").content).not.toHaveProperty("points_word"); // prettier-ignore
  });
});

describe("a count with 1 in the tournament's lines", () => {
  it("reads as one, in Finnish and in English", () => {
    const [fi, en] = [words("fi"), words("en")];
    expect(fi("tourney.reveal.level", { name: "Juno", points: 1, why: "" })).toBe("tasan: Juno, 1 piste"); // prettier-ignore
    expect(fi("tourney.reveal.level", { name: "Juno", points: 12, why: "" })).toBe("tasan: Juno, 12 pistettä"); // prettier-ignore
    expect(fi("tourney.reveal.rest", { n: 1 })).toBe("· ja 1 muu osallistuja");
    expect(fi("tourney.reveal.rest", { n: 2 })).toBe("· ja 2 muuta osallistujaa");
    expect(fi("tourney.up_to", { n: 1 })).toBe("enintään 1 pelaaja");
    expect(en("tourney.up_to", { n: 1 })).toBe("up to 1 player");
    expect(en("tourney.up_to", { n: 16 })).toBe("up to 16 players");
    expect(en("tourney.places_left", { left: 1, places: 16 })).toBe("1 place left of 16");
    expect(en("tourney.places_left", { left: 7, places: 16 })).toBe("7 places left of 16");
  });
});
