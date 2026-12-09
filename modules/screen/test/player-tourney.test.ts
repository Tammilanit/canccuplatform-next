// @vitest-environment happy-dom
/**
 * The player's side of #948: the `tournament` template draws each phase's own section from the
 * claim compose builds (src/compose/tourney.ts) as the plan's frames draw it, the finalists are
 * dealt one at a time (tourney-motion.ts), and `tournament_progress` draws its stepped bar.
 */
import { describe, expect, it } from "vitest";
import { drawWidget } from "../player/src/widget.js";
import { DEAL_MS, countUps, dealFinalists } from "../player/src/tourney-motion.js";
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

describe("the tournament's phases on the whole stage", () => {
  it("names the tournament and the session over the phase, its kind a class for the look", () => {
    const el = drawn({ kind: "lobby", present: [{ name: "Nova" }], missing: [{ name: "Pike" }] });
    expect(el.querySelector(".canccu-widget__tourney--lobby")).not.toBeNull();
    expect(texts(el, ".canccu-widget__tourney-over")).toEqual(["Demo Game Cup · Demo Arena 5v5"]);
    expect(texts(el, ".canccu-widget__tourney-title")).toEqual(["Lobby open"]);
    expect(texts(el, ".canccu-widget__tourney-here")).toEqual(["1 of 2 here"]);
    expect(el.querySelector(".canccu-widget__tourney-fill--10")).not.toBeNull();
    // "Teams in …": the hub's chip countdown to the session's start (widget.ts).
    const soon = el.querySelector(".canccu-widget__tourney-soon time");
    expect(soon?.className).toBe("canccu-widget__chip-time");
    expect(soon?.getAttribute("datetime")).toBe(SESSION.starts_at);
    expect(texts(el, ".canccu-widget__tourney-names li")).toEqual(["Pike"]);
  });

  it("shows who is not in voice yet after Announce, with the room each joins", () => {
    const teams = [{ name: "Team Alpha", room: "Team Alpha", members: [{ name: "Pike" }] }];
    const el = drawn({ kind: "teams", teams, not_in_voice: [{ name: "Pike", team: "Team Alpha", room: "Team Alpha" }] }); // prettier-ignore
    expect(texts(el, ".canccu-widget__tourney-team-name")).toEqual(["Team Alpha"]);
    expect(el.querySelector(".canccu-widget__tourney-team--1")).not.toBeNull();
    expect(texts(el, ".canccu-widget__tourney-voice li")).toEqual(["Pike: Team Alpha"]);
    const none = drawn({ kind: "teams", teams, not_in_voice: [] });
    expect(none.querySelector(".canccu-widget__tourney-voice")).toBeNull();
  });

  it("draws the live bracket: the stepped rounds, scores, LIVE, and the final with its best of", () => {
    const matches = [
      { label: "Semi 1", round: 1, state: "scored", live: false, winner: "Team Alpha", teams: [{ name: "Team Alpha", score: 13 }, { name: "Team Bravo", score: 9 }] }, // prettier-ignore
      { label: "Semi 2", round: 1, state: "playing", live: true, winner: null, teams: [{ name: "Team Charlie", score: null }, { name: "Team Delta", score: null }] }, // prettier-ignore
      { label: "Final", round: 2, state: "waiting", live: false, winner: null, teams: [] },
    ];
    const el = drawn({ mode: "bracket", round: 1, rounds: 2, matches, final: { best_of: 3, at: "2026-11-21T19:10:00Z" }, not_in_voice: [] }); // prettier-ignore
    expect(texts(el, ".canccu-widget__tourney-title")).toEqual(["Live · round 1 of 2"]);
    expect([...el.querySelectorAll(".canccu-widget__tourney-step")].map((s) => s.className.split("--")[1])).toEqual(["now", "next"]); // prettier-ignore
    expect(texts(el, ".canccu-widget__tourney-round-label")).toEqual(["Round 1"]);
    expect(texts(el, ".canccu-widget__tourney-side-row--won")).toEqual(["Team Alpha13"]);
    expect(texts(el, ".canccu-widget__tourney-live")).toEqual(["Live"]);
    expect(texts(el, ".canccu-widget__tourney-final-line")).toEqual(["best of 3 · 19:10"]);
    expect(texts(el, ".canccu-widget__tourney-line")).toEqual(["1 of 3 matches done"]);
  });

  it("never draws the lobby's room as a side's room in a single match", () => {
    const match = { label: "Demo Arena", sides: [{ name: "Nova", names: ["Nova"], members: [] }] };
    const el = drawn({ mode: "match", match, room: "Tournament lobby" });
    expect(el.querySelector(".canccu-widget__tourney-room")).toBeNull();
    expect(texts(el, ".canccu-widget__tourney-line")).toContain("Lobby: Tournament lobby");
  });

  it("says Match over while the round is scored, each match tagged, the standings beside", () => {
    const el = drawn({ kind: "scoring", matches: [{ label: "M1", state: "scoring", sides: [{ name: "Team Alpha" }, { name: "Team Delta" }] }] }); // prettier-ignore
    expect(texts(el, ".canccu-widget__tourney-title")).toEqual(["Match over"]);
    expect(texts(el, ".canccu-widget__tourney-scoring-match")).toEqual([
      "Team Alpha vs Team Delta",
    ]);
    expect(texts(el, ".canccu-widget__tourney-tag--scoring")).toEqual(["scoring"]);
  });

  it("plays the approved footage behind the scores: a photo, a clip muted unless allowed (#951)", () => {
    const url = "/api/tournament/footage/ft_1/file";
    const photo = drawn({ kind: "scoring", matches: [], footage: { kind: "photo", url, muted: true, volume: 0, name: "Nova", tagged: [] } }); // prettier-ignore
    expect(photo.classList.contains("canccu-has-footage")).toBe(true);
    expect(photo.querySelector(".canccu-widget__footage img")?.getAttribute("src")).toBe(url);
    expect(texts(photo, ".canccu-widget__tourney-footage-by")).toEqual(["From Nova"]);
    const phase = { kind: "scoring", matches: [], footage: { kind: "clip", url, muted: false, volume: 0.3, name: "Nova", tagged: [] } }; // prettier-ignore
    const claim = tourneyClaim(facts(phase));
    const view = { qr: null, stale: false, empty: false, ...claim?.content };
    const quiet = drawWidget("tournament", null, view, [], { sound: false, nowMs: 0 });
    expect(quiet.querySelector<HTMLVideoElement>(".canccu-widget__footage video")?.muted).toBe(
      true,
    );
    const loud = drawWidget("tournament", null, view, [], { sound: true, nowMs: 0 });
    const video = loud.querySelector<HTMLVideoElement>(".canccu-widget__footage video");
    expect(video?.muted).toBe(false);
    expect(video?.volume).toBe(0.3);
    const plain = drawn({ kind: "scoring", matches: [] });
    expect(plain.querySelector(".canccu-widget__footage")).toBeNull();
  });

  it("reveals the winner in gold with the score, the MVP with a star and stat, and the moves", () => {
    const el = drawn({
      kind: "reveal",
      hype: "after",
      results: [{ rank: 1, name: "Team Alpha" }],
      score: { winner: 13, other: 9 },
      advances_to: "the final",
      awards: [{ name: "Nova", award: "MVP", points: 1, stat: "24 kills" }],
      moves: [{ name: "Nova", before: 3, after: 1, move: "up" }],
    });
    expect(texts(el, ".canccu-widget__tourney-winner")).toEqual(["Team Alpha wins"]);
    expect(texts(el, ".canccu-widget__tourney-lead")).toEqual(["13 to 9 · into the final"]);
    expect(texts(el, ".canccu-widget__tourney-mvp-name")).toEqual(["Nova★ +1"]);
    expect(texts(el, ".canccu-widget__tourney-mvp-stat")).toEqual(["24 kills"]);
    expect(texts(el, ".canccu-widget__tourney-move--up")).toEqual(["Nova 3rd → 1st2"]);
    expect(el.querySelectorAll(".canccu-widget__tourney-moves")).toHaveLength(1);
    expect(el.querySelector(".canccu-widget__tourney-confetti")).not.toBeNull();
  });

  it("races to the final: avatars, bars, the cut's label on the first row out, who needs what", () => {
    const rows = [
      { rank: 1, name: "Player Five", points: 14, in_final: true },
      { rank: 2, name: "Player Nine", points: 7, in_final: false, points_to_cut: 2 },
    ];
    const el = drawn({ kind: "race", hype: "building", final_size: 1, rows });
    expect(texts(el, ".canccu-widget__tourney-avatar")).toEqual(["P", "P"]);
    expect(el.querySelector(".canccu-widget__tourney-race-bar--20")?.textContent).toBe(
      "Player Five",
    );
    expect(texts(el, ".canccu-widget__tourney-race-row--cut .canccu-widget__tourney-cut")).toEqual(["The cut · top 1"]); // prettier-ignore
    expect(texts(el, ".canccu-widget__tourney-callout")).toEqual(["Player Nine needs 2 points to take 1st"]); // prettier-ignore
  });

  it("deals the finalists one card at a time, by the server's clock, and counts the points up", () => {
    const cards = ["Nova", "Kestrel"].map((name, i) => ({ name, initial: name[0], badges: [], points: 14 - i, best: null, photo_url: null })); // prettier-ignore
    const el = drawn({ kind: "finalists", hype: "building", cards });
    document.body.append(el);
    dealFinalists(el, DEAL_MS * 7);
    const on = () => texts(el, ".canccu-is-on .canccu-widget__tourney-deal-place");
    expect(on()).toEqual(["2 of 2"]);
    dealFinalists(el, DEAL_MS * 8);
    expect(on()).toEqual(["1 of 2"]);
    countUps(el, true);
    // At the `none` level the number stands; a card waiting for its deal is not counted yet.
    const counts = [...el.querySelectorAll<HTMLElement>(".canccu-widget__tourney-count")];
    expect(counts.map((c) => [c.textContent, c.dataset.canccuCounted ?? null])).toEqual([
      ["14", "14"],
      ["14", "14"],
      ["13", null],
      ["13", null],
    ]);
    dealFinalists(el, DEAL_MS * 9);
    expect(counts[0]?.dataset.canccuCounted).toBeUndefined();
    el.remove();
  });

  it("draws the champion in two columns: the 3:4 portrait, then the crowned title and the card", () => {
    const card = {
      name: "Nova",
      initial: "N",
      badges: [{ text: "MVP ×1" }, { text: "3 podiums" }],
      points: 14,
      best: { place: "1st", session: "Demo Arena 5v5" },
      photo_url: "/api/tournament/photos/card",
    };
    const podium = [{ place: "2nd", name: "Kestrel", initial: "K" }, { place: "3rd", name: "Juno", initial: "J" }]; // prettier-ignore
    const el = drawn({ kind: "champion", hype: "after", card, podium, photo_url: "/api/tournament/photos/p1" }); // prettier-ignore
    const body = el.querySelector(".canccu-widget__tourney-body");
    expect([...(body?.children ?? [])].map((c) => c.className)).toEqual([
      "canccu-widget__tourney-portrait",
      "canccu-widget__tourney-champ",
      "canccu-widget__tourney-podium",
    ]);
    // The Winner photo wins over the card's own.
    expect(el.querySelector(".canccu-widget__tourney-portrait img")?.getAttribute("src")).toBe("/api/tournament/photos/p1"); // prettier-ignore
    const champ = ".canccu-widget__tourney-champ";
    expect(el.querySelector(`${champ} .canccu-widget__tourney-crown`)).not.toBeNull();
    expect(texts(el, `${champ} .canccu-widget__tourney-champ-title`)).toEqual(["Champion"]);
    expect(texts(el, `${champ} .canccu-widget__tourney-champ-name`)).toEqual(["Nova"]);
    expect(texts(el, `${champ} .canccu-widget__tourney-badges li`)).toEqual([
      "MVP ×1",
      "3 podiums",
    ]);
    expect(texts(el, `${champ} .canccu-widget__tourney-points strong`)).toEqual(["14"]);
    expect(texts(el, `${champ} .canccu-widget__tourney-best`)).toEqual(["Best: 1st · Demo Arena 5v5"]); // prettier-ignore
    expect(texts(el, ".canccu-widget__tourney-podium li")).toEqual([
      "K2nd · Kestrel",
      "J3rd · Juno",
    ]);
  });

  it("puts the champion's initial in the portrait when no photo was taken", () => {
    const card = {
      name: "Nova",
      initial: "N",
      badges: [],
      points: 14,
      best: null,
      photo_url: null,
    };
    const el = drawn({ kind: "champion", hype: "after", card, podium: [], photo_url: null });
    expect(el.querySelector(".canccu-widget__tourney-portrait img")).toBeNull();
    expect(texts(el, ".canccu-widget__tourney-portrait .canccu-widget__tourney-initial")).toEqual(["N"]); // prettier-ignore
  });

  it("puts the sign-up QR on the last call, its kind a class with a hyphen", () => {
    const el = drawn({ kind: "last_call", closes_at: "2026-11-21T18:00:00Z", registered_count: 12, places: 16, join_path: "/tournament/" }); // prettier-ignore
    expect(el.querySelector(".canccu-widget__tourney--last-call")).not.toBeNull();
    expect(el.querySelector(".canccu-widget__tourney-qr img")).not.toBeNull();
    expect(texts(el, ".canccu-widget__tourney-here")).toEqual(["12 of 16 places taken"]);
    expect(el.querySelector(".canccu-widget__tourney-fill--15")).not.toBeNull();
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
