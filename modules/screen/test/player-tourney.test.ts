// @vitest-environment happy-dom
/**
 * The player's side of #948: the `tournament` template draws each phase's own section from the
 * claim compose builds (src/compose/tourney.ts), and `tournament_progress` its stepped bar.
 */
import { describe, expect, it } from "vitest";
import { drawWidget } from "../player/src/widget.js";
import { tourneyClaim, tourneyFields } from "../src/compose/tourney.js";
import type { TourneyFeed } from "../src/compose/tourney.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const SESSION = {
  id: "ts_1",
  name: "Demo Arena 5v5",
  game: { name: "Demo Game" },
  starts_at: "2026-11-21T17:00:00Z",
  tournament: { id: "t_1", name: "Demo Game Cup" },
};

function facts(phase: Record<string, unknown> | null, over: Partial<TourneyFeed> = {}): ZoneFacts {
  return {
    now: new Date("2026-11-21T17:30:00Z"),
    timeZone: "UTC",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    tourney: {
      phase:
        phase === null
          ? null
          : {
              kind: "live",
              hype: "live",
              purpose: "tournament_session",
              session: SESSION,
              ...phase,
            },
      bracket: null,
      leaderboard: null,
      progress: null,
      finalists: null,
      changes_at: null,
      ...over,
    },
  };
}

function drawn(phase: Record<string, unknown>): HTMLElement {
  const claim = tourneyClaim(facts(phase));
  if (claim === null) throw new Error("no claim");
  return drawWidget("tournament", null, { qr: null, stale: false, empty: false, ...claim.content }, []); // prettier-ignore
}

const texts = (el: HTMLElement, sel: string) =>
  [...el.querySelectorAll(sel)].map((n) => n.textContent.trim());

describe("the tournament's phases on the hero", () => {
  it("names the tournament and the session over the phase, its kind a class for the look", () => {
    const el = drawn({ kind: "lobby", present: [{ name: "Nova" }], missing: [{ name: "Pike" }] });
    expect(el.querySelector(".canccu-widget__tourney--lobby")).not.toBeNull();
    expect(texts(el, ".canccu-widget__tourney-over")).toEqual(["Demo Game Cup · Demo Arena 5v5"]);
    expect(el.querySelector(".canccu-widget__tourney-head")?.textContent).toContain("Lobby open");
    expect(texts(el, ".canccu-widget__tourney-big")).toEqual(["1 of 2 here"]);
    expect(texts(el, ".canccu-widget__tourney-names li")).toEqual(["Pike"]);
  });

  it("shows who is not in voice yet after Announce, with the room each joins", () => {
    const teams = [{ name: "Team Alpha", room: "Team Alpha", members: [{ name: "Pike" }] }];
    const el = drawn({ kind: "teams", teams, not_in_voice: [{ name: "Pike", team: "Team Alpha", room: "Team Alpha" }] }); // prettier-ignore
    expect(texts(el, ".canccu-widget__tourney-team-name")).toEqual(["Team Alpha"]);
    expect(texts(el, ".canccu-widget__tourney-voice li")).toEqual(["Pike: Team Alpha"]);
    const none = drawn({ kind: "teams", teams, not_in_voice: [] });
    expect(none.querySelector(".canccu-widget__tourney-voice")).toBeNull();
  });

  it("draws the bracket a column per round, the winner marked", () => {
    const matches = [
      { label: "Semi 1", round: 1, state: "scored", winner: "Team Alpha", teams: [{ name: "Team Alpha" }, { name: "Team Bravo" }] }, // prettier-ignore
      { label: "Final", round: 2, state: "waiting", winner: null, teams: [] },
    ];
    const el = drawn({ mode: "bracket", round: 1, rounds: 2, matches, not_in_voice: [] });
    expect(texts(el, ".canccu-widget__tourney-round-label")).toEqual(["Round 1", "Round 2"]);
    expect(texts(el, ".canccu-widget__tourney-side-row--won")).toEqual(["Team Alpha"]);
    expect(texts(el, ".canccu-widget__tourney-line")[0]).toBe("Round 1 of 2 · 1 of 2 matches done");
  });

  it("never draws the lobby's room as a side's room in a single match", () => {
    const match = { label: "Demo Arena", sides: [{ name: "Nova", names: ["Nova"], members: [] }] };
    const el = drawn({ mode: "match", match, room: "Tournament lobby" });
    expect(el.querySelector(".canccu-widget__tourney-room")).toBeNull();
    expect(texts(el, ".canccu-widget__tourney-line")).toContain("Lobby: Tournament lobby");
  });

  it("draws the champion in two columns: the 3:4 portrait, then the title and the card", () => {
    const card = {
      name: "Nova",
      initial: "N",
      badges: [{ text: "MVP ×1" }, { text: "3 podiums" }],
      points: 14,
      best: { place: "1st", session: "Demo Arena 5v5" },
      photo_url: null,
    };
    const el = drawn({ kind: "champion", hype: "after", card, photo_url: "/api/tournament/photos/p1" }); // prettier-ignore
    const body = el.querySelector(".canccu-widget__tourney-body");
    expect([...(body?.children ?? [])].map((c) => c.className)).toEqual([
      "canccu-widget__tourney-portrait",
      "canccu-widget__tourney-champ",
    ]);
    expect(el.querySelector(".canccu-widget__tourney-portrait img")?.getAttribute("src")).toBe(
      "/api/tournament/photos/p1",
    );
    expect(texts(el, ".canccu-widget__tourney-champ-title")).toEqual(["Champion"]);
    expect(texts(el, ".canccu-widget__tourney-champ .canccu-widget__tourney-badges li")).toEqual([
      "MVP ×1",
      "3 podiums",
    ]);
    expect(texts(el, ".canccu-widget__tourney-best")).toEqual(["Best: 1st · Demo Arena 5v5"]);
    expect(texts(el, ".canccu-widget__tourney-points strong")).toEqual(["14"]);
  });

  it("puts the sign-up QR on the last call, its kind a class with a hyphen", () => {
    const el = drawn({ kind: "last_call", closes_at: "2026-11-21T18:00:00Z", registered_count: 12, places: 16, join_path: "/tournament/" }); // prettier-ignore
    expect(el.querySelector(".canccu-widget__tourney--last-call")).not.toBeNull();
    expect(el.querySelector(".canccu-widget__qr img")).not.toBeNull();
    expect(texts(el, ".canccu-widget__tourney-line")).toEqual(["12 signed up · 16 places"]);
  });
});

describe("tournament_progress", () => {
  it("lights as many of the ten steps as matches are done", () => {
    const f = facts(null, { progress: { title: "Demo Arena 5v5", text: "Round 2 of 4 · 2 of 6 matches done", matches_done: 2, matches_total: 6 } }); // prettier-ignore
    const view = tourneyFields("tournament_progress", f) ?? {};
    const el = drawWidget("tournament_progress", null, { qr: null, stale: false, empty: false, ...view }, []); // prettier-ignore
    expect(el.querySelector(".canccu-widget__tourney-bar--3")).not.toBeNull();
    expect(el.querySelector(".canccu-widget__big")?.textContent).toBe("Round 2 of 4 · 2 of 6 matches done"); // prettier-ignore
  });
});
