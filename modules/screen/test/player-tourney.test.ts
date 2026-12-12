// @vitest-environment happy-dom
/**
 * The player's side of #948: the `tournament` template draws each phase's own section from the
 * claim compose builds (src/compose/tourney.ts) as the plan's frames draw it, the finalists are
 * dealt one at a time (tourney-motion.ts), and `tournament_progress` draws its stepped bar.
 */
import { describe, expect, it } from "vitest";
import { drawWidget, fillCountdowns } from "../player/src/widget.js";
import { DEAL_MS, countUps, dealFinalists, turnPages } from "../player/src/tourney-motion.js";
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
  it("heads a window phase with its chip, the cup line and the session's name, its kind a class", () => {
    const el = drawn({ kind: "lobby", present: [{ name: "Nova" }], missing: [{ name: "Pike" }, { name: "kestrel" }] }); // prettier-ignore
    expect(el.querySelector(".canccu-widget__tourney--lobby")).not.toBeNull();
    expect(texts(el, ".canccu-widget__tw-chip")).toEqual(["Lobby open"]);
    expect(texts(el, ".canccu-widget__tw-head .canccu-widget__tourney-over")[0]).toMatch(/^Demo Game Cup · /); // prettier-ignore
    expect(texts(el, ".canccu-widget__tw-heading")).toEqual(["Demo Arena 5v5"]);
    expect(texts(el, ".canccu-widget__tw-big-line")).toEqual(["1 of 3 here"]);
    // The start, then the countdown the player counts; "Teams in …" for a team game only.
    expect(el.querySelector(".canccu-widget__tw-when time")?.getAttribute("datetime")).toBe(SESSION.starts_at); // prettier-ignore
    expect(el.querySelector(".canccu-widget__tw-teams-at time")?.className).toBe("canccu-widget__chip-time"); // prettier-ignore
    // Still missing, alphabetical, a row each for the panel's fit cascade.
    expect(texts(el, ".canccu-widget__tourney-panel .canccu-widget__tourney-names li")).toEqual(["kestrel", "Pike"]); // prettier-ignore
    const solo = drawn({ kind: "lobby", session: { ...SESSION, team_size: 1 }, present: [], missing: [] }); // prettier-ignore
    expect(solo.querySelector(".canccu-widget__tw-teams-at")).toBeNull();
  });

  it('drops the countdowns of the lobby once the start has passed, never an empty "Teams in"', () => {
    const el = drawn({ kind: "lobby", present: [{ name: "Nova" }], missing: [] });
    const start = Date.parse(SESSION.starts_at);
    const teams = el.querySelector<HTMLElement>(".canccu-widget__tw-teams-at");
    const countdown = el.querySelector<HTMLElement>(".canccu-widget__tw-when .canccu-widget__tw-in"); // prettier-ignore
    fillCountdowns(el, start - 90_000);
    expect(teams?.hidden).toBe(false);
    expect(countdown?.hidden).toBe(false);
    expect(countdown?.textContent).toBe(" · in 00:01:30");
    fillCountdowns(el, start + 60_000);
    expect(teams?.hidden).toBe(true);
    expect(countdown?.hidden).toBe(true);
    // The start itself stays: "Starts 17:00".
    expect(el.querySelector(".canccu-widget__tw-when strong")?.textContent).toBe("17:00");
  });

  it("draws each team in its colour with a voice disc and the cup standing per player, no voice bar", () => {
    const members = [{ name: "Pike", voice: "out", standing: "3rd · 13 pts" }, { name: "Nova", voice: "in", standing: null }]; // prettier-ignore
    const teams = [
      { name: "Team Alpha", members },
      { name: "Team Bravo", members: [] },
    ];
    const el = drawn({ kind: "teams", teams, not_in_voice: [{ name: "Pike", team: "Team Alpha", room: "Team Alpha" }] }); // prettier-ignore
    expect(texts(el, ".canccu-widget__tw-team-name")).toEqual(["Team Alpha", "Team Bravo"]);
    expect(el.querySelector(".canccu-widget__tw-team--1")).not.toBeNull();
    expect(el.querySelector(".canccu-widget__tw-team--2")).not.toBeNull();
    const discs = [...el.querySelectorAll(".canccu-widget__tw-members .canccu-widget__tw-voice")];
    expect(discs.map((d) => d.className.split("--")[1])).toEqual(["out", "in"]);
    expect(texts(el, ".canccu-widget__tw-standing")).toEqual(["3rd · 13 pts"]);
    expect(el.querySelector(".canccu-widget__tourney-voice")).toBeNull();
    // The legend's discs in their own looks.
    expect(el.querySelector(".canccu-widget__tw-legend .canccu-widget__tw-voice--in")).not.toBeNull(); // prettier-ignore
    expect(el.querySelector(".canccu-widget__tw-legend .canccu-widget__tw-voice--out")).not.toBeNull(); // prettier-ignore
  });

  it("calls only the called matches, two to a frame, each side's room, and three steps", () => {
    const side = (name: string) => ({
      name,
      room: `${name} voice`,
      members: [{ name: `${name} 1` }],
    });
    const match = (label: string) => ({ label, teams: [side(`${label} A`), side(`${label} B`)] });
    const el = drawn({ kind: "called", matches: ["M1", "M2", "M3"].map(match) });
    expect(el.querySelectorAll(".canccu-widget__tw-frame")).toHaveLength(2);
    expect(texts(el, ".canccu-widget__tw-frame:first-child .canccu-widget__tw-match > .canccu-widget__tw-label")).toEqual(["M1", "M2"]); // prettier-ignore
    expect(texts(el, ".canccu-widget__tw-side-room")[0]).toBe("Voice: M1 A voice");
    expect(texts(el, ".canccu-widget__tw-steps li .canccu-widget__tw-step-n")).toEqual(["1", "2", "3"]); // prettier-ignore
    expect(texts(el, ".canccu-widget__tw-steps li strong")[1]).toBe("Open Demo Game");
    const told = drawn({ kind: "called", session: { ...SESSION, how_to_join: "Lobby code DEMO" }, matches: [match("M1")] }); // prettier-ignore
    expect(texts(told, ".canccu-widget__tw-steps li strong")[1]).toBe("Lobby code DEMO");
  });

  it("puts the head's time top right: the teams' first match, a called match's start counted", () => {
    const teams = drawn({ kind: "teams", teams: [], first_match_at: "2026-11-21T17:20:00Z" });
    expect(texts(teams, ".canccu-widget__tw-head .canccu-widget__tw-head-when")).toEqual(["First match 17:20"]); // prettier-ignore
    expect(teams.querySelector(".canccu-widget__tw-head-when time")).toBeNull();
    const called = drawn({ kind: "called", matches: [], starts_at: "2026-11-21T17:34:00Z" });
    const when = called.querySelector(".canccu-widget__tw-head .canccu-widget__tw-head-when");
    expect(when?.querySelector("strong")?.textContent).toBe("17:34");
    expect(when?.querySelector("time")?.getAttribute("datetime")).toBe("2026-11-21T17:34:00Z");
    expect(texts(called, ".canccu-widget__tw-steps li strong")[2]).toBe("Be in the lobby by 17:34");
  });

  it("heads the race page itself, with the tip under the bars (r4-06c)", () => {
    const rows = [{ rank: 4, name: "Pike", points: 12, in_final: true, move: null }, { rank: 5, name: "Juno", points: 11, in_final: false, move: { dir: "down", by: 1 }, points_to_cut: 2 }]; // prettier-ignore
    const el = drawn({ kind: "live", mode: "match", session: { ...SESSION, number: 4, of: 6 }, race: { final_size: 4, rows }, next_up: [], called: [] }); // prettier-ignore
    const page = ".canccu-widget__tw-page--race";
    expect(texts(el, `${page} .canccu-widget__tw-page-head .canccu-widget__tw-chip`)).toEqual(["Race to the final"]); // prettier-ignore
    expect(texts(el, `${page} .canccu-widget__tw-page-head .canccu-widget__tourney-over`)).toEqual(["Demo Game Cup · after 3 of 6 sessions · top 4 play the final"]); // prettier-ignore
    expect(texts(el, `${page} .canccu-widget__tw-tip`)).toEqual(["Juno needs 2 points to take 4th back · 3 sessions left"]); // prettier-ignore
  });

  it("cycles the live pages: now playing, the bracket, next up, each with its footer", () => {
    const matches = [
      { label: "Semi 1", round: 1, state: "scored", live: false, winner: "Team Alpha", teams: [{ name: "Team Alpha", score: 13 }, { name: "Team Bravo", score: 9 }] }, // prettier-ignore
      { label: "Final", round: 2, state: "waiting", live: false, winner: null, teams: [] },
    ];
    const now_playing = { started_at: "2026-11-21T17:20:00Z", ends_at: "2026-11-21T17:32:00Z", heat_minutes: 12, players: [{ name: "Nova", standing: { text: "3rd · 13 pts" } }] }; // prettier-ignore
    const next_up = [{ at: "2026-11-21T18:00:00Z", approx: true, title: "Heat 2", line: null, where: "Stage", note: null }]; // prettier-ignore
    const el = drawn({ mode: "bracket", round: 1, rounds: 2, matches, final: null, not_in_voice: [], now_playing, next_up, called: [] }); // prettier-ignore
    const pages = [...el.querySelectorAll(".canccu-widget__tw-page")];
    expect(pages.map((p) => p.className.split("--")[1])).toEqual(["now", "bracket", "next"]);
    expect(texts(el, ".canccu-widget__tw-footer .canccu-widget__tw-label")).toEqual(["1 / 3 · Now playing", "2 / 3 · Bracket", "3 / 3 · Next up"]); // prettier-ignore
    expect(el.querySelector(".canccu-widget__tw-elapsed")?.getAttribute("datetime")).toBe(now_playing.started_at); // prettier-ignore
    // Its own head (06a): the name beside the live chip, the heat's bar a heat long up to its end.
    expect(texts(el, ".canccu-widget__tw-now-title .canccu-widget__tw-heading")).toEqual([SESSION.name]); // prettier-ignore
    const bar = el.querySelector(".canccu-widget__tw-heat-bar");
    expect(bar?.classList.contains("canccu-widget__bar--720s")).toBe(true);
    expect(bar?.getAttribute("datetime")).toBe(now_playing.ends_at);
    expect(texts(el, ".canccu-widget__tw-players .canccu-widget__tw-nick")).toEqual(["Nova"]);
    expect(texts(el, ".canccu-widget__tourney-side-row--won")).toEqual(["Team Alpha13"]);
    expect(texts(el, ".canccu-widget__tw-next-at--approx")[0]).toMatch(/^≈ /);
  });

  it("draws the bracket's final round on its page, apart as the final's card (best of, its time)", () => {
    const matches = [
      { label: "Semi 1", round: 1, state: "scored", live: false, winner: "Team Alpha", teams: [{ name: "Team Alpha", score: 13 }, { name: "Team Bravo", score: 9 }] }, // prettier-ignore
      { label: "Semi 2", round: 1, state: "scored", live: false, winner: "Team Delta", teams: [{ name: "Team Charlie", score: 4 }, { name: "Team Delta", score: 13 }] }, // prettier-ignore
      { label: "Final", round: 2, state: "playing", live: true, winner: null, teams: [{ name: "Team Alpha" }, { name: "Team Delta" }] }, // prettier-ignore
    ];
    const final = { best_of: 3, at: "2026-11-21T19:10:00Z" };
    const el = drawn({ mode: "bracket", round: 2, rounds: 2, matches, final, not_in_voice: [], now_playing: null, next_up: [], called: [] }); // prettier-ignore
    const page = el.querySelector(".canccu-widget__tw-page--bracket") as HTMLElement;
    expect(texts(page, ".canccu-widget__tourney-round-label")).toEqual(["Round 1"]);
    expect(texts(page, ".canccu-widget__tourney-final-team")).toEqual(["Team Alpha", "Team Delta"]);
    expect(texts(page, ".canccu-widget__tourney-final-line")[0]).toMatch(/^best of 3 · /);
  });

  it("draws the evening's footage as a page of the live cycle, in its own card (q7)", () => {
    const url = "/api/tournament/footage/ft_1/file";
    const now_playing = { started_at: "2026-11-21T17:20:00Z", ends_at: null, heat_minutes: null, players: [{ name: "Nova", standing: null }] }; // prettier-ignore
    // Its slot: the first minute and a half of the clock, which holds its first turn.
    const slot = { since: new Date(0).toISOString(), until: new Date(90_000).toISOString() };
    const footage = { kind: "clip", url, muted: false, volume: 0.3, name: "Nova", tagged: [], ...slot }; // prettier-ignore
    const el = drawn({ mode: "match", now_playing, next_up: [], called: [], footage });
    const pages = [...el.querySelectorAll(".canccu-widget__tw-page")];
    expect(pages.map((p) => p.className.split("--")[1])).toEqual(["now", "footage"]);
    const page = el.querySelector(".canccu-widget__tw-page--footage");
    const video = page?.querySelector<HTMLVideoElement>(".canccu-widget__tw-shot .canccu-widget__footage video"); // prettier-ignore
    expect(video?.getAttribute("src")).toBe(url);
    expect(video?.muted).toBe(true);
    expect(texts(el, ".canccu-widget__tw-shot .canccu-widget__tourney-footage-by")).toEqual(["Clip sent by Nova"]); // prettier-ignore
    // In its page, never behind the whole phase.
    expect(el.classList.contains("canccu-has-footage")).toBe(false);
    // Its hold: ten seconds after now playing's twenty.
    turnPages(el, 25_000);
    expect(page?.classList.contains("canccu-is-on")).toBe(true);
    turnPages(el, 31_000);
    expect(page?.classList.contains("canccu-is-on")).toBe(false);
  });

  it("keeps the live cycle's clock across footage slots: a slot's item shows once, in full", () => {
    const now_playing = { started_at: "2026-11-21T17:20:00Z", ends_at: null, heat_minutes: null, players: [{ name: "Nova", standing: null }] }; // prettier-ignore
    const next_up = [{ at: "2026-11-21T19:00:00Z", approx: false, title: "The cup final", line: null, where: "Demo Game Cup", note: null }]; // prettier-ignore
    // Now (20 s), the footage's turn (10 s), next up (8 s): 38 s a round, with an item or without.
    const [round, since] = [38_000, 405_000];
    const iso = (ms: number) => new Date(ms).toISOString();
    const footage = { kind: "photo", url: "/api/tournament/footage/ft_1/file", muted: true, volume: 0, name: "Nova", tagged: [], since: iso(since), until: iso(since + 90_000) }; // prettier-ignore
    const base = { mode: "match", now_playing, next_up, called: [], footage_rotates: true };
    const without = drawn({ ...base, footage: null });
    const withItem = drawn({ ...base, footage });
    const on = (el: HTMLElement, at: number) => {
      turnPages(el, at);
      const page = el.querySelector<HTMLElement>(".canccu-widget__tw-page.canccu-is-on");
      const kind = page?.className.match(/tw-page--(\w+)/)?.[1];
      return [kind, page?.style.getPropertyValue("--canccu-tw-progress")];
    };
    for (const el of [without, withItem])
      expect(el.querySelectorAll(".canccu-widget__tw-page").length).toBe(3);
    // Now playing holds the same 20 s whether the slot has an item or not: nothing re-phases.
    for (const at of [10 * round + 5_000, 11 * round + 15_000])
      expect(on(withItem, at)).toEqual(on(without, at));
    // Before the slot: the footage's turn goes to next up, which holds on (18 s).
    expect(on(withItem, 10 * round + 23_000)).toEqual(["next", String(3_000 / 18_000)]);
    // The first turn inside the slot shows its item for the whole hold.
    for (const s of [0, 9_999])
      expect(on(withItem, 11 * round + 20_000 + s)).toEqual(["footage", String(s / 10_000)]);
    expect(on(withItem, 11 * round + 30_000)).toEqual(["next", "0"]);
    // Once only: the next turn in the same slot goes to next up again.
    expect(on(withItem, 12 * round + 21_000)[0]).toBe("next");
    expect(on(without, 11 * round + 25_000)[0]).toBe("next");
  });

  it("breaks the live cycle when a match is called: only the called frames play", () => {
    const called = [{ label: "Semi 2", teams: [{ name: "Team Charlie", room: "Team Charlie", members: [] }] }]; // prettier-ignore
    const el = drawn({ mode: "bracket", round: 1, rounds: 2, matches: [], not_in_voice: [], called }); // prettier-ignore
    expect(el.querySelector(".canccu-widget__tw-cycle")).toBeNull();
    expect(texts(el, ".canccu-widget__tw-match > .canccu-widget__tw-label")).toEqual(["Semi 2"]);
    // The lobby's room is never drawn as a side's room.
    expect(texts(el, ".canccu-widget__tw-side-room")).toEqual(["Voice: Team Charlie"]);
    const roomless = [{ label: "Solo 1", teams: [{ name: "Nova", members: [{ name: "Nova" }] }] }];
    const solo = drawn({ mode: "match", room: "Tournament lobby", matches: [], not_in_voice: [], called: roomless }); // prettier-ignore
    expect(solo.querySelector(".canccu-widget__tw-side-room")).toBeNull();
    expect(solo.querySelector(".canccu-widget__tw-standing")).toBeNull();
  });

  it("says Match over on one line while the round is scored, each match's state, the standings beside", () => {
    const standings = { final_size: 1, rows: [{ rank: 1, name: "Nova", points: 14, in_final: true }, { rank: 2, name: "Pike", points: 7, in_final: false }] }; // prettier-ignore
    const el = drawn({ kind: "scoring", standings, matches: [{ label: "M1", state: "scoring", sides: [{ name: "Team Alpha" }, { name: "Team Delta" }] }, { label: "M2", state: "scored", sides: [] }] }); // prettier-ignore
    expect(texts(el, ".canccu-widget__tw-over")).toEqual(["Match over"]);
    expect(texts(el, ".canccu-widget__tw-state-text")[0]).toBe("Team Alpha vs Team Delta");
    expect(texts(el, ".canccu-widget__tw-state--scoring")).toEqual(["being scored"]);
    expect(texts(el, ".canccu-widget__tw-state--done")).toEqual(["done"]);
    expect(texts(el, ".canccu-widget__tw-standings .canccu-widget__tw-bar-name")).toEqual(["Nova", "Pike"]); // prettier-ignore
    expect(texts(el, ".canccu-widget__tw-standings .canccu-widget__tw-cut")).toEqual(["The cut · top 1"]); // prettier-ignore
  });

  it("plays the approved footage in its card beside the scores: a photo, a clip muted unless allowed (#951)", () => {
    const url = "/api/tournament/footage/ft_1/file";
    const photo = drawn({ kind: "scoring", matches: [], footage: { kind: "photo", url, muted: true, volume: 0, name: "Nova", tagged: [] } }); // prettier-ignore
    expect(photo.querySelector(".canccu-widget__tw-footage .canccu-widget__footage img")?.getAttribute("src")).toBe(url); // prettier-ignore
    expect(texts(photo, ".canccu-widget__tourney-footage-by")).toEqual(["Photo sent by Nova"]);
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
    expect(plain.querySelector(".canccu-widget__tw-footage")).toBeNull();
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

  it("puts the last call's places a slot each, who is already in, and the QR on its card", () => {
    const el = drawn({ kind: "last_call", closes_at: "2026-11-21T18:00:00Z", registered_count: 3, places: 4, join_path: "/tournament/", already_in: [{ name: "Nova" }, { name: "Kestrel" }, { name: "Juno" }, { name: "Pike" }], already_more: 2 }); // prettier-ignore
    expect(el.querySelector(".canccu-widget__tourney--last-call")).not.toBeNull();
    expect(el.querySelector(".canccu-widget__tw-qr-card img")).not.toBeNull();
    const slots = [...el.querySelectorAll(".canccu-widget__tw-slot")];
    expect(slots.map((s) => s.className.split("--")[1])).toEqual(["filled", "filled", "filled", "open"]); // prettier-ignore
    expect(texts(el, ".canccu-widget__tw-left")).toEqual(["1 places left of 4"]);
    expect(texts(el, ".canccu-widget__tw-already-names")).toEqual(["Nova, Kestrel, Juno + 3"]);
    expect(texts(el, ".canccu-widget__tw-faces .canccu-widget__tw-avatar")).toEqual(["N", "K", "J", "P"]); // prettier-ignore
    expect(el.querySelector(".canccu-widget__tw-when time")?.getAttribute("datetime")).toBe("2026-11-21T18:00:00Z"); // prettier-ignore
  });
});

describe("an announcement beside the story (r2-01a)", () => {
  it("is the frame's card: its label, title, body and who sent it when, not the full block", () => {
    const view = { qr: null, stale: false, empty: false, title: "Lost a black headset?", body: "It is at the info desk.", level: "info", level_label: "Info", starts_at: "2026-11-21T17:00:00Z" }; // prettier-ignore
    const card = drawWidget("announcement", null, { ...view, beside_story: true, posted_text: "from the crew · 19:00" }, []); // prettier-ignore
    expect(texts(card, ".canccu-widget__ann-card > p")).toEqual(["Announcement", "Lost a black headset?", "It is at the info desk.", "from the crew · 19:00"]); // prettier-ignore
    expect(card.querySelector(".canccu-widget__level")).toBeNull();
    const block = drawWidget("announcement", null, view, []);
    expect(block.querySelector(".canccu-widget__ann-card")).toBeNull();
    expect(block.querySelector(".canccu-widget__level")).not.toBeNull();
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
