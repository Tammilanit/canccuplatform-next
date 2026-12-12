/**
 * The window's phases as the redesigned frames draw them (#1089): the shared head, the last call's
 * places and who is in, the lobby's list in alphabetical order, the teams' standings and voice
 * discs, the called matches two to a frame with three steps, the live cycle's pages and the
 * standings with the cut while scoring.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return --
   a claim's content is the template's free-form view-model. */
import { describe, expect, it } from "vitest";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { tourneyClaim } from "../src/compose/tourney.js";
import { place } from "../src/compose/tourney-window.js";

const NOW = new Date("2026-12-11T20:55:11Z");
const SESSION: Record<string, unknown> = {
  id: "ts_1",
  name: "Demo Game Warm-up",
  game: { id: "g_1", name: "Demo Game" },
  starts_at: "2026-12-11T21:00:00Z",
  is_final: false,
  tournament: { id: "t_1", name: "Demo Game Cup" },
  team_size: 1,
  template: "heat",
  places: 16,
  place: null,
  number: 3,
  of: 6,
  how_to_join: null,
};

function content(kind: string, fields: Record<string, unknown>, session = SESSION): any {
  const facts: ZoneFacts = {
    now: NOW,
    timeZone: "Europe/Helsinki",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    tourney: {
      phase: { kind, hype: "live", purpose: "tournament_session", session, since: null, ...fields },
      bracket: null,
      leaderboard: null,
      progress: null,
      finalists: null,
      changes_at: null,
    },
  };
  return tourneyClaim(facts)?.content;
}

const POINTS = { ranks: [3, 2], rest: 1, no_show: 0 };

describe("the window's frames (#1089)", () => {
  it("heads every phase with the cup, the session's place in it, its format and its name", () => {
    const c = content("last_call", { closes_at: "2026-12-11T20:58:00Z", registered_count: 9, places: 16 }); // prettier-ignore
    expect(c.over_text).toBe("Demo Game Cup · Session 3 of 6 · Solo heat");
    expect(c.heading).toBe("Demo Game Warm-up");
    expect(c.kicker).toBe("Last call");
  });

  it("draws the last call's places one slot each, who is already in and the points rule", () => {
    const c = content("last_call", {
      closes_at: "2026-12-11T20:58:00Z",
      registered_count: 9,
      places: 16,
      already_in: [{ name: "Nova" }, { name: "Kestrel" }, { name: "Juno" }, { name: "Pike" }, { name: "Player Five" }], // prettier-ignore
      already_more: 4,
      points: POINTS,
    }).last_call;
    expect(c.line).toBe("Solo heat · up to 16 players · starts 23:00");
    expect(c.closes_text).toBe("22:58");
    expect(c.slots).toHaveLength(16);
    expect(c.slots.filter((s: any) => s.state === "filled")).toHaveLength(9);
    expect(c.left_text).toBe("7 places left of 16");
    expect(c.already.text).toBe("Nova, Kestrel, Juno + 6");
    expect(c.already.people.map((p: any) => p.initial)).toEqual(["N", "K", "J", "P", "P"]);
    expect(c.points_text).toBe("1st 3 · 2nd 2 · took part 1");
  });

  it("names the hub's page under the last call's QR (r2-02)", () => {
    const c = content("last_call", { closes_at: "2026-12-11T20:58:00Z", registered_count: 9, places: 16, join_path: "/tournament/" }); // prettier-ignore
    expect(c.qr).toMatchObject({ label: "Scan to sign up", hub: "Play" });
  });

  it("names a place only when the session has one", () => {
    const c = content("last_call", { closes_at: "2026-12-11T20:58:00Z", registered_count: 1, places: null }, { ...SESSION, places: null, place: "The stage" }); // prettier-ignore
    expect(c.last_call.line).toBe("Solo heat · starts 23:00 · The stage");
    expect(c.last_call.slots).toBeNull();
  });

  it("lists who is still missing alphabetically, and never counts a solo lobby down to teams", () => {
    const c = content("lobby", { present: [{ name: "A" }], missing: [{ name: "wren" }, { name: "Pike" }, { name: "Echo" }] }).lobby; // prettier-ignore
    expect(c.missing.map((m: any) => m.name)).toEqual(["Echo", "Pike", "wren"]);
    expect(c.teams_at).toBeNull();
    expect(c.starts_text).toBe("23:00");
  });

  it("gives each team its colour and each player a voice disc; no Not-in-voice bar", () => {
    const c = content("teams", {
      teams: [{ name: "Team Alpha", members: [{ name: "Nova", standing: "1st · 16 pts", voice: "in" }, { name: "Pike", standing: null, voice: null }] }], // prettier-ignore
      not_in_voice: [{ name: "Pike", team: "Team Alpha", room: "Team Alpha" }],
    }).teams;
    expect(c.teams[0].color).toBe(1);
    expect(c.teams[0].members.map((m: any) => m.voice)).toEqual(["in", "none"]);
    expect(c.voice).toBeNull();
  });

  it("puts two called matches on a frame, with three steps and the session's how-to-join line", () => {
    const m = (n: number) => ({ label: `Match ${String(n)}`, teams: [{ name: "A", members: [] }, { name: "B", members: [] }] }); // prettier-ignore
    const c = content("called", { matches: [m(1), m(2), m(3)] }, { ...SESSION, how_to_join: "Open Demo Game, then Custom game" }).called; // prettier-ignore
    expect(c.frames.map((f: any) => f.matches.length)).toEqual([2, 1]);
    expect(c.steps.map((s: any) => s.text)).toEqual(["Join your team's voice room", "Open Demo Game, then Custom game", "Be in the lobby now"]); // prettier-ignore
  });

  it("splits the how-to-join line at its first dot: the action bold, the rest its thin detail (05)", () => {
    const c = content("called", { matches: [] }, { ...SESSION, how_to_join: "Open Demo Game → Custom game · lobby CUP-1 · rules in the hub" }).called; // prettier-ignore
    expect(c.steps[1]).toMatchObject({ text: "Open Demo Game → Custom game", hint: "lobby CUP-1 · rules in the hub" }); // prettier-ignore
  });

  it("names the first match's time top right on the teams (r2-04)", () => {
    const c = content("teams", { teams: [], first_match_at: "2026-12-11T21:20:00Z" });
    expect(c.head_when).toEqual({ label: "First match", text: "23:20", at: null });
    expect(content("teams", { teams: [], first_match_at: null }).head_when).toBeNull();
  });

  it("counts a called match down top right, and step 3 says by when (05)", () => {
    const c = content("called", { matches: [], starts_at: "2026-12-11T21:24:00Z" });
    expect(c.head_when).toEqual({ label: "Starts", text: "23:24", at: "2026-12-11T21:24:00Z" });
    expect(c.called.steps[2].text).toBe("Be in the lobby by 23:24");
    // A planned start that has passed: the time stays, step 3 says now.
    const late = content("called", { matches: [], starts_at: "2026-12-11T20:50:00Z" });
    expect(late.head_when.text).toBe("22:50");
    expect(late.called.steps[2].text).toBe("Be in the lobby now");
  });

  it("cycles the live pages that have something, and a called match breaks in", () => {
    const fields = {
      mode: "match",
      now_playing: { started_at: "2026-12-11T20:47:29Z", ends_at: "2026-12-11T21:12:00Z", heat_minutes: 12, players: [{ name: "Nova", standing: "2nd · 13 pts" }] }, // prettier-ignore
      points: POINTS,
      race: { final_size: 4, rows: [{ rank: 1, name: "Nova", points: 16, in_final: true, move: { dir: "up", by: 1 } }, { rank: 5, name: "Juno", points: 11, in_final: false, move: null }] }, // prettier-ignore
      next_up: [{ at: "2026-12-12T11:00:00Z", approx: false, title: "The cup final", line: "top 4 of the standings", where: "Demo Game Cup", note: "the final" }], // prettier-ignore
      called: [],
    };
    const c = content("live", fields).live;
    expect(c.cycle.map((p: any) => p.kind)).toEqual(["now", "race", "next"]);
    expect(c.cycle[0].footer).toBe("1 / 3 · Now playing");
    expect(c.cycle[0].now.ends_text).toBe("about 12 min · ends ≈ 23:12");
    expect(c.cycle[0].now.stake_text).toBe("1st +3 · 2nd +2 · took part +1");
    expect(c.cycle[1].race.in_rows[0]).toMatchObject({ bar: 20, trend: { dir: "up", by: 1 } });
    expect(c.cycle[1].race.out_rows[0].trend).toBeNull();
    expect(c.cycle[2].next.rows[0].at_text).toBe("Sat 13:00");
    const breaking = content("live", { ...fields, called: [{ label: "Match 3", teams: [] }] }).live;
    expect(breaking.cycle).toBeNull();
    expect(breaking.breaking.frames).toHaveLength(1);
  });

  it("heads now playing itself: the name, the cup line with the heat's bar, who a win puts on top (06a)", () => {
    const players = [{ name: "Nova", standing: "2nd · 13 pts" }, { name: "Kestrel", standing: "3rd · 12 pts" }]; // prettier-ignore
    const row = (rank: number, name: string, points: number) => ({ rank, name, points, in_final: rank <= 4, move: null }); // prettier-ignore
    const race = { final_size: 4, rows: [row(1, "Pike", 16), row(2, "Nova", 13), row(3, "Kestrel", 12)] }; // prettier-ignore
    const fields = { mode: "match", now_playing: { started_at: "2026-12-11T20:47:29Z", ends_at: "2026-12-11T21:12:00Z", heat_minutes: 12, players }, points: POINTS, race, next_up: [], called: [] }; // prettier-ignore
    const now = content("live", fields).live.cycle[0].now;
    expect(now).toMatchObject({ heading: "Demo Game Warm-up", over_text: "Demo Game Cup · Solo heat · 2 racing", ends_at: "2026-12-11T21:12:00Z", bar_span: "720s" }); // prettier-ignore
    expect(now.ends_text).toBe("about 12 min · ends ≈ 23:12");
    expect(now.stake_tail).toBe("a win puts Nova top of the cup");
    // The leader plays, or a win is not enough: no tail. No heat length: no bar.
    const leads = { ...race, rows: [row(1, "Nova", 16), row(2, "Kestrel", 12)] };
    expect(content("live", { ...fields, race: leads }).live.cycle[0].now.stake_tail).toBeNull();
    const far = { ...race, rows: [row(1, "Pike", 30), row(2, "Nova", 13)] };
    expect(content("live", { ...fields, race: far }).live.cycle[0].now.stake_tail).toBeNull();
    const open = { ...fields, now_playing: { ...fields.now_playing, ends_at: null, heat_minutes: null } }; // prettier-ignore
    expect(content("live", open).live.cycle[0].now).toMatchObject({ ends_at: null, bar_span: null, ends_text: null }); // prettier-ignore
  });

  it("heads the race and next up with their own lines, and tips who is closest to the cut (r4-06c, 06d)", () => {
    const row = (rank: number, name: string, points: number, move: unknown = null, cut?: number) => ({ rank, name, points, in_final: rank <= 4, move, ...(cut === undefined ? {} : { points_to_cut: cut }) }); // prettier-ignore
    const race = { final_size: 4, rows: [row(1, "Nova", 16), row(4, "Pike", 12, { dir: "up", by: 1 }), row(5, "Juno", 11, { dir: "down", by: 1 }, 2), row(6, "Player Six", 10, null, 3)] }; // prettier-ignore
    const next_up = [{ at: "2026-12-12T11:00:00Z", approx: false, title: "The cup final", line: "top 4", where: "Demo Game Cup", note: "the final" }]; // prettier-ignore
    const fields = { mode: "match", race, next_up, called: [], points: POINTS };
    const [racePage, nextPage] = content("live", fields, { ...SESSION, number: 4 }).live.cycle;
    expect(racePage.race.over_text).toBe("Demo Game Cup · after 3 of 6 sessions · top 4 play the final"); // prettier-ignore
    expect(racePage.race.tip).toEqual({ name: "Juno", points_text: "2 points", goal: "to take 4th back", left_text: "3 sessions left" }); // prettier-ignore
    expect(nextPage.next.over_text).toBe("Demo Game Cup tonight");
    // Never in the cup before: no "back"; one point; the session's place unknown, no count left.
    const fresh = { ...race, rows: [row(1, "Nova", 16), row(5, "Juno", 11, null, 1)] };
    const tip = content("live", { ...fields, race: fresh }, { ...SESSION, number: null, of: null }).live.cycle[0].race; // prettier-ignore
    expect(tip.over_text).toBe("Demo Game Cup · top 4 play the final");
    expect(tip.tip).toEqual({ name: "Juno", points_text: "1 point", goal: "to take 4th", left_text: null }); // prettier-ignore
  });

  it("writes a place past 3rd as English does: 11th to 13th, 21st, 22nd, 23rd", () => {
    const far = [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 112];
    expect(far.map(place)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "112th"]); // prettier-ignore
  });

  it("takes the evening's footage around the live cycle, muted, never while a match breaks in (q7)", () => {
    const url = "/api/tournament/footage/ft_1/file";
    const footage = { id: "ft_1", kind: "clip", url, muted: false, volume: 0.3, name: "Nova", tagged: ["Juno"] }; // prettier-ignore
    const fields = {
      mode: "match",
      now_playing: { started_at: "2026-12-11T20:47:29Z", ends_at: null, heat_minutes: null, players: [{ name: "Nova", standing: null }] }, // prettier-ignore
      race: null,
      next_up: [{ at: "2026-12-12T11:00:00Z", approx: false, title: "The cup final", line: null, where: "Demo Game Cup", note: null }], // prettier-ignore
      called: [],
      footage,
    };
    const c = content("live", fields);
    expect(c.live.cycle.map((p: any) => p.kind)).toEqual(["now", "footage", "next"]);
    expect(c.live.cycle[1].footer).toBe("2 / 3 · From the hall");
    // Its slot, for the player's turns: none in the read, so the page is never shown.
    expect(c.live.cycle[1].footage).toEqual({ by: "Clip sent by Nova, with Juno", since: null, until: null }); // prettier-ignore
    const slot = { since: "2026-12-11T20:48:00Z", until: "2026-12-11T20:49:30Z" };
    expect(content("live", { ...fields, footage: { ...footage, ...slot } }).live.cycle[1].footage).toMatchObject(slot); // prettier-ignore
    // A page of a few seconds: the clip never sounds under the other pages.
    expect(c.footage).toEqual({ kind: "clip", url, muted: true, volume: 0 });
    const none = content("live", { ...fields, footage: null });
    expect(none.live.cycle.map((p: any) => p.kind)).toEqual(["now", "next"]);
    expect(none.footage).toBeNull();
    // While the evening's footage rotates the page keeps its turn, item or not: a stable round.
    const rotates = content("live", { ...fields, footage: null, footage_rotates: true });
    expect(rotates.live.cycle.map((p: any) => p.kind)).toEqual(["now", "footage", "next"]);
    expect(rotates.live.cycle[1].footage).toEqual({ by: null, since: null, until: null });
    expect(rotates.footage).toBeNull();
    // A called match breaks in: no cycle, so nothing to draw the footage in.
    const breaking = content("live", { ...fields, called: [{ label: "Match 3", teams: [] }] });
    expect(breaking.footage).toBeNull();
  });

  it("says each match's state while scoring, and the standings so far with the cut", () => {
    const c = content("scoring", {
      matches: [{ label: "Match 1", state: "scoring", sides: [{ name: "Alpha" }, { name: "Charlie" }] }, { label: "Match 2", state: "scored", sides: [{ name: "Echo" }, { name: "Bravo" }] }], // prettier-ignore
      standings: { final_size: 4, rows: [{ rank: 1, name: "Nova", points: 16, in_final: true }] },
    }).scoring;
    expect(c.states.map((s: any) => s.state_text)).toEqual(["being scored", "done"]);
    expect(c.states[0].text).toBe("Alpha vs Charlie");
    expect(c.standings.in_rows).toHaveLength(1);
  });
});
