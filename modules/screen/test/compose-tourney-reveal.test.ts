/**
 * The reveal as full frames (#1090; s1-redesign 08s1, 08s2, r2-08a/b, r3-08s4, 08t1, 08t3, 09a,
 * r3-09b, 09c): its run plays full bleed over the header and the ticker for its length, each frame
 * with its own times, then hands the zone back with the recap and the standings taking turns.
 */
import { describe, expect, it } from "vitest";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { boardView, revealOwn } from "../src/compose/tourney-reveal.js";
import { tourneyChangeAt, tourneyClaim } from "../src/compose/tourney.js";
import type { TourneyFeed } from "../src/compose/tourney.js";

type Data = Record<string, unknown>;
const NOW = new Date("2026-12-11T21:40:00Z");
const ago = (s: number) => new Date(NOW.getTime() - s * 1000).toISOString();
const SESSION = {
  id: "ts_3",
  name: "Demo Game Warm-up",
  game: { id: "g_1", name: "Demo Game" },
  starts_at: "2026-12-11T21:00:00Z",
  is_final: false,
  team_size: 1,
  number: 3,
  of: 6,
  tournament: { id: "t_1", name: "Demo Game Cup" },
};
const HEAT = ["Nova", "Pike", "Kestrel", "Juno", "Player Six", "Player Seven", "Player Eight", "Player Nine"]; // prettier-ignore
const RESULTS = HEAT.map((name, i) => ({ rank: i + 1, name, points: [3, 2, 1][i] ?? 1, points_placing: [3, 2, 1][i] ?? 1, members: [] })); // prettier-ignore
const SEQUENCE = [
  { frame: "winner", seconds: 6 },
  { frame: "places", seconds: 10 },
  { frame: "awards", seconds: 10 },
  { frame: "standings", seconds: 15 },
];
const AWARDS = [
  { name: "Pike", award: "MVP", points: 1, icon: "star", reason: "24 overtakes, the most", stat: null },
  { name: "Player Six", award: "Best play", points: 1, icon: "crosshair", reason: null, stat: "9 kills" },
]; // prettier-ignore
const row = (rank: number, name: string, points: number, before: number | null, gained = 0, awards: Data[] = []) => ({ rank, name, points, before, gained, awards }); // prettier-ignore
const STANDINGS = {
  final_size: 4,
  final_at: "2026-12-12T11:00:00Z",
  tie: null,
  more: 0,
  rows: [
    row(1, "Nova", 16, 2, 3),
    row(2, "Player Five", 14, 1),
    row(3, "Kestrel", 13, 3, 1),
    row(4, "Pike", 12, 5, 3, [{ icon: "star", name: "MVP", fresh: true }]),
    row(5, "Juno", 11, 4, 1),
    row(6, "Player Six", 10, 6, 2, [{ icon: "crosshair", name: "Best play", fresh: true }]),
  ],
};
const REVEAL: Data = {
  sequence: SEQUENCE,
  results: RESULTS,
  awards: AWARDS,
  score: null,
  advances_to: null,
  standings: STANDINGS,
  recap: { stat: { label: "Most kills", name: "Nova", value: 24 }, clip: { url: "/api/tournament/footage/ft_1/file", name: "Juno", muted: true } }, // prettier-ignore
};

function facts(now: Date, tourney: TourneyFeed | null = null): ZoneFacts {
  return {
    now,
    timeZone: "Europe/Helsinki",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    tourney,
  };
}
const at = (s: number) => new Date(NOW.getTime() + s * 1000);
const since = NOW.toISOString();

function feed(reveal: Data = REVEAL): TourneyFeed {
  return {
    phase: { kind: "reveal", hype: "after", purpose: "tournament_session", session: SESSION, since: ago(0), ...reveal }, // prettier-ignore
    bracket: null,
    leaderboard: null,
    progress: null,
    finalists: null,
    changes_at: null,
  };
}

describe("the reveal's full frames (#1090)", () => {
  it("plays each frame in its own seconds from the reveal's start", () => {
    const own = revealOwn(REVEAL, SESSION, since, facts(at(3)));
    const frames = own.frames as Data[];
    expect(frames.map((f) => [f.kind, f.from, f.until])).toEqual([
      ["winner", since, at(6).toISOString()],
      ["places", at(6).toISOString(), at(16).toISOString()],
      ["awards", at(16).toISOString(), at(26).toISOString()],
      ["standings", at(26).toISOString(), at(41).toISOString()],
    ]);
    // Each frame holds only its own section: the others are null, never looked up outside it.
    expect(frames[0]).toMatchObject({ places: null, awards: null, standings: null });
    expect(frames[0]?.winner).toMatchObject({
      name: "Nova",
      place_text: "1st",
      points_text: "+3 cup points",
      kicker: "Demo Game Warm-up · result",
      line: { lead: "then", strong: "2nd Pike · 3rd Kestrel", to: null, tail: "· and 5 who took part" }, // prettier-ignore
    });
    expect(frames[1]?.places).toMatchObject({
      steps: [{ name: "Pike", step: "second" }, { name: "Nova", step: "first" }, { name: "Kestrel", step: "third" }], // prettier-ignore
      took_part: { label: "Took part, +1 each", names: "Juno, Player Six, Player Seven, Player Eight, Player Nine", more: null }, // prettier-ignore
    });
  });

  it("says what each one after the podium got only when their placing points are the same", () => {
    const took = (results: Data[]) => ((revealOwn({ ...REVEAL, results }, SESSION, since, facts(at(8))).frames as Data[]).find((f) => f.kind === "places")?.places as Data).took_part as Data; // prettier-ignore
    // 4th also won a 2-point award: its total is 3, its placing point still 1, as the others'.
    const award = RESULTS.map((r, i) => (i === 3 ? { ...r, points: 3 } : r));
    expect(took(award).label).toBe("Took part, +1 each");
    // A table with more than three ranks: 4th got 2 and the rest 1, so no "each".
    const ranks = RESULTS.map((r, i) => (i === 3 ? { ...r, points: 2, points_placing: 2 } : r));
    expect(took(ranks).label).toBe("Took part");
    // A read without the placing points never guesses from the totals.
    expect(took(RESULTS.map((r) => ({ ...r, points_placing: undefined }))).label).toBe("Took part");
  });

  it("draws one award big, two or three as cards, four in two frames", () => {
    const one = revealOwn({ ...REVEAL, awards: AWARDS.slice(0, 1) }, SESSION, since, facts(at(3)));
    const single = (one.frames as Data[]).find((f) => f.kind === "awards")?.awards as Data;
    expect(single.one).toMatchObject({ award: "MVP", icon: "star", name: "Pike", points_text: "+1 point", reason: "24 overtakes, the most" }); // prettier-ignore
    const two = revealOwn(REVEAL, SESSION, since, facts(at(3)));
    const cards = ((two.frames as Data[]).find((f) => f.kind === "awards")?.awards as Data).cards as Data[]; // prettier-ignore
    // No reason given: the score screens' stat is the line.
    expect(cards.map((c) => [c.award, c.reason])).toEqual([["MVP", "24 overtakes, the most"], ["Best play", "9 kills"]]); // prettier-ignore
    const four = revealOwn(
      { ...REVEAL, awards: [...AWARDS, ...AWARDS] },
      SESSION,
      since,
      facts(at(3)),
    );
    const split = (four.frames as Data[]).filter((f) => f.kind === "awards");
    expect(split.map((f) => [f.from, f.until])).toEqual([
      [at(16).toISOString(), at(21).toISOString()],
      [at(21).toISOString(), at(26).toISOString()],
    ]);
  });

  it("draws the standings with the moves, the points gained, the marks and the cut", () => {
    const own = revealOwn(REVEAL, SESSION, since, facts(at(30)));
    const board = (own.frames as Data[]).find((f) => f.kind === "standings")?.standings as Data;
    const rows = (board.columns as Data[]).flatMap((c) => c.rows as Data[]);
    expect(rows.map((r) => [r.rank, r.move, r.gained_text, r.lit, r.cut])).toEqual([
      [1, { dir: "up", by: 1 }, "+3", "lit", null],
      [2, { dir: "down", by: 1 }, null, "lit", null],
      [3, { dir: "flat", by: "–" }, "+1", "plain", null],
      [4, { dir: "up", by: 1 }, "+3", "lit", null],
      [5, { dir: "down", by: 1 }, "+1", "lit", true],
      [6, { dir: "flat", by: "–" }, "+2", "lit", null],
    ]);
    // Many moves: the arrows tell them, no "was 5th" on each.
    expect(rows.map((r) => r.was_text)).toEqual([null, null, null, null, null, null]);
    expect(rows[3]?.marks).toEqual([{ icon: "star", name: "MVP", fresh: "fresh" }]);
    expect(board).toMatchObject({ title: "The cup", sub: "after Demo Game Warm-up · top 4 play the final Sat 13:00", density: "two" }); // prettier-ignore
    expect(board.callout).toEqual({ lead: null, text: null, awards: [{ icon: "star", text: "Pike, MVP" }, { icon: "crosshair", text: "Player Six, Best play" }] }); // prettier-ignore
  });

  it("names a tie at the cut in the callout", () => {
    const tied = { ...STANDINGS, tie: "ahead on wins", rows: [...STANDINGS.rows.slice(0, 3), row(4, "Juno", 12, 5, 1), row(5, "Pike", 12, 4, 0), ...STANDINGS.rows.slice(5)] }; // prettier-ignore
    const own = revealOwn(
      { ...REVEAL, awards: [], standings: tied },
      SESSION,
      since,
      facts(at(30)),
    );
    const board = (own.frames as Data[]).find((f) => f.kind === "standings")?.standings as Data;
    expect(board.callout).toEqual({
      lead: "Nova takes the lead · Juno climbs into the top 4",
      text: "level with Pike on 12, ahead on wins",
      awards: null,
    }); // prettier-ignore // prettier-ignore
  });

  it("tells a team match's one change (08t3): was Nth, the award in the head, the climb and the tie", () => {
    const still = (rank: number, name: string, points: number) => row(rank, name, points, rank);
    const rows = [still(1, "Nova", 16), still(2, "Player Five", 14), still(3, "Kestrel", 13), row(4, "Juno", 12, 5, 1, [{ icon: "star", name: "MVP", fresh: true }]), row(5, "Pike", 12, 4), still(6, "Player Six", 9)]; // prettier-ignore
    const match = { ...REVEAL, results: RESULTS.slice(0, 2), awards: [{ name: "Juno", award: "MVP", points: 1, icon: "star", reason: null, stat: null }], round_name: "Upper round 1", match_name: "Match 1", standings: { ...STANDINGS, tie: "ahead on wins", rows } }; // prettier-ignore
    const own = revealOwn(match, { ...SESSION, name: "Demo Arena 2v2" }, since, facts(at(30)));
    const board = (own.frames as Data[]).find((f) => f.kind === "standings")?.standings as Data;
    const shown = (board.columns as Data[]).flatMap((c) => c.rows as Data[]);
    expect(shown.map((r) => [r.name, r.was_text])).toEqual([["Nova", null], ["Player Five", null], ["Kestrel", null], ["Juno", "was 5th"], ["Pike", "was 4th"], ["Player Six", null]]); // prettier-ignore
    expect(board.sub).toBe("after match 1 · Juno's MVP point");
    expect(board.callout).toEqual({ lead: "Juno climbs into the top 4", text: "level with Pike on 12, ahead on wins", awards: null }); // prettier-ignore
  });

  it("names a bracket match's round and number, where its winners go and where its losers drop", () => {
    const teams = [
      { rank: 1, name: "Team Alpha", points: null, points_placing: null, members: [{ name: "Nova" }, { name: "Juno" }] }, // prettier-ignore
      { rank: 2, name: "Team Charlie", points: null, points_placing: null, members: [{ name: "Kestrel" }, { name: "Pike" }] }, // prettier-ignore
    ];
    const match = { ...REVEAL, results: teams, awards: AWARDS.slice(0, 1), score: { winner: 13, other: 9 }, advances_to: "upper semi-final", drops_to: "the lower bracket", round_name: "Upper round 1", match_name: "Match 1" }; // prettier-ignore
    const own = revealOwn(match, { ...SESSION, name: "Demo Arena 2v2", team_size: 2 }, since, facts(at(3))); // prettier-ignore
    const frames = own.frames as Data[];
    expect(frames[0]?.winner).toMatchObject({
      kicker: "Demo Arena 2v2 · Upper round 1 · Match 1",
      line: { lead: null, strong: "Nova · Juno", to: "→ upper semi-final", tail: "· Team Charlie drops to the lower bracket" }, // prettier-ignore
    });
    expect(frames.find((f) => f.kind === "awards")?.awards).toMatchObject({ kicker: "Demo Arena 2v2 · Match 1 · award" }); // prettier-ignore
  });

  it("keeps a move whose name starts with the name of the one out of the tie", () => {
    const callout = (rows: Data[], tie: string) => ((revealOwn({ ...REVEAL, awards: [], standings: { ...STANDINGS, tie, rows } }, SESSION, since, facts(at(30))).frames as Data[]).find((f) => f.kind === "standings")?.standings as Data).callout; // prettier-ignore
    // "Jo" drops out of the top 4 and "Jo Kim" climbs in, level on 12.
    const jo = [row(1, "Nova", 16, 1), row(2, "Player Two", 14, 2), row(3, "Kestrel", 13, 3), row(4, "Jo Kim", 12, 6), row(5, "Jo", 12, 4)]; // prettier-ignore
    expect(callout(jo, "ahead on wins")).toEqual({ lead: "Jo Kim climbs into the top 4", text: "level with Jo on 12, ahead on wins", awards: null }); // prettier-ignore
    // "Jo" stays 4th while "Jo Kim" climbs in: the tie still names Jo, who is not in the lead.
    const stays = [row(1, "Nova", 16, 1), row(2, "Jo Kim", 14, 6), row(3, "Kestrel", 13, 2), row(4, "Jo", 12, 4), row(5, "Pike", 12, 3)]; // prettier-ignore
    expect(callout(stays, "ahead on wins")).toEqual({ lead: "Jo Kim climbs into the top 4", text: "Jo level with Pike on 12, ahead on wins", awards: null }); // prettier-ignore
  });

  it("says level once for a tie at the cut the tie-break game still decides", () => {
    const rows = [row(1, "Player One", 16, 1), row(2, "Player Two", 15, 2), row(3, "Player Three", 14, 3), row(4, "Nova", 13, 4), row(5, "Kestrel", 13, 5)]; // prettier-ignore
    const own = revealOwn({ ...REVEAL, awards: [], standings: { ...STANDINGS, tie: "level: the tie-break game decides", rows } }, SESSION, since, facts(at(30))); // prettier-ignore
    const board = (own.frames as Data[]).find((f) => f.kind === "standings")?.standings as Data;
    const text = String((board.callout as Data).text);
    expect(text).toBe("Nova level with Kestrel on 13: the tie-break game decides");
    expect(text.match(/level/g)).toHaveLength(1);
  });

  it("gives a solo 1v1 match's winner the score, where it goes and the drop", () => {
    const solo = [
      { rank: 1, name: "Nova", points: null, points_placing: 0, members: [] },
      { rank: 2, name: "Pike", points: null, points_placing: 0, members: [] },
    ];
    const winnerOf = (extra: Data) => ((revealOwn({ ...REVEAL, results: solo, awards: [], score: { winner: 2, other: 1 }, ...extra }, SESSION, since, facts(at(3))).frames as Data[])[0]?.winner as Data); // prettier-ignore
    expect(winnerOf({ advances_to: "the final" })).toMatchObject({
      solo: true,
      score: { winner: 2, other: 1 },
      line: { lead: null, strong: "", to: "→ the final", tail: null },
    });
    expect(winnerOf({ advances_to: "upper semi-final", drops_to: "the lower bracket" }).line).toEqual({ lead: null, strong: "", to: "→ upper semi-final", tail: "· Pike drops to the lower bracket" }); // prettier-ignore
  });

  it("names in the callout only the moves that cross the cut", () => {
    const callout = (rows: Data[]) => ((revealOwn({ ...REVEAL, awards: [], standings: { ...STANDINGS, rows } }, SESSION, since, facts(at(30))).frames as Data[]).find((f) => f.kind === "standings")?.standings as Data).callout; // prettier-ignore
    // Juno 3rd → 2nd and Pike 6th → 7th stay on their side of the cut: nothing to say.
    const within = [row(1, "Nova", 16, 1), row(2, "Juno", 14, 3), row(3, "Kestrel", 13, 2), row(4, "Player Four", 12, 4), row(5, "Player Five", 11, 5), row(6, "Player Six", 10, 7), row(7, "Pike", 9, 6)]; // prettier-ignore
    expect(callout(within)).toBeNull();
    // Juno 6th → 3rd and a newcomer at 4th cross in; Kestrel 3rd → 5th and Pike 4th → 6th cross out.
    const across = [row(1, "Nova", 16, 1), row(2, "Player Two", 14, 2), row(3, "Juno", 13, 6), row(4, "Newcomer", 12, null), row(5, "Kestrel", 11, 3), row(6, "Pike", 10, 4)]; // prettier-ignore
    expect(callout(across)).toEqual({ lead: null, text: "Juno climbs into the top 4 · Newcomer climbs into the top 4 · Kestrel drops below the cut", awards: null }); // prettier-ignore
    // A cup's first session (or a read with no moves): no row has a place before, so nobody climbs.
    const first = [row(1, "Nova", 16, null), row(2, "Player Two", 14, null), row(3, "Juno", 13, null), row(4, "Kestrel", 12, null), row(5, "Pike", 11, null)]; // prettier-ignore
    expect(callout(first)).toBeNull();
  });

  it("lists each award type in the legend, also those sharing an icon", () => {
    const medal = (name: string) => ({ icon: "medal", name, fresh: false });
    const board = boardView({ ...STANDINGS, rows: [row(1, "Nova", 16, 1, 0, [medal("MVP"), medal("Clutch")]), row(2, "Juno", 14, 2, 0, [medal("MVP"), medal("Iron wall")])] }, facts(NOW)); // prettier-ignore
    expect(board?.legend).toEqual([{ icon: "medal", name: "MVP" }, { icon: "medal", name: "Clutch" }, { icon: "medal", name: "Iron wall" }]); // prettier-ignore
  });

  it("gives each row its row in the old order, for the slide from the old order to the new", () => {
    const from = (rows: Data[], all = rows.length) => ((boardView({ ...STANDINGS, rows }, facts(NOW)) as Data).columns as Data[]).flatMap((c) => (c.rows as Data[]).map((r) => r.from)).slice(0, all); // prettier-ignore
    // STANDINGS: Nova 2nd → 1st, Player Five 1st → 2nd, Kestrel stays, Pike 5th → 4th, Juno 4th → 5th.
    expect(from(STANDINGS.rows)).toEqual(["from-1", "from-0", "stay", "from-4", "from-3", "stay"]);
    // Shared places keep the new order among them; a newcomer leaves no gap in the old order.
    const shared = [row(1, "Juno", 9, 3), row(2, "Nova", 8, 1), row(3, "Newcomer", 7, null), row(4, "Pike", 6, 1)]; // prettier-ignore
    expect(from(shared)).toEqual(["from-2", "from-0", "stay", "from-1"]);
    // A cup's first session: nobody had a place, nobody slides.
    expect(from([row(1, "Nova", 3, null), row(2, "Juno", 2, null)])).toEqual(["stay", "stay"]);
    // Past one screen: a row that was below the shown rows comes up from below.
    const many = Array.from({ length: 45 }, (_, i) => row(i + 1, `Player ${String(i + 1)}`, 60 - i, i === 0 ? 45 : i)); // prettier-ignore
    expect(from(many, 3)).toEqual(["from-below", "from-0", "from-1"]);
  });

  it("lays 16 in two columns, 40 in three, and more as +N more", () => {
    const many = (n: number) => ({ ...STANDINGS, rows: Array.from({ length: n }, (_, i) => row(i + 1, `Player ${String(i + 1)}`, 60 - i, i + 1)) }); // prettier-ignore
    const cols = (n: number) => ((boardView(many(n), facts(NOW)) as Data).columns as Data[]).map((c) => (c.rows as Data[]).length); // prettier-ignore
    expect(cols(16)).toEqual([8, 8]);
    expect(cols(40)).toEqual([14, 14, 12]);
    expect(boardView(many(45), facts(NOW))).toMatchObject({
      density: "three",
      more_text: "+6 more",
    });
  });

  it("names no cup points under a solo bracket match's winner while the bracket runs", () => {
    // As the tournament sends it: the match's sides get their cup points at the bracket's end.
    const match: Data = {
      match_id: "m_r1_1",
      advances_to: "round 2",
      score: { winner: 2, other: 1 },
      sequence: [{ frame: "winner", seconds: 12 }],
      results: [
        { rank: 1, name: "Nova", points: null, points_placing: 0, members: [] },
        { rank: 2, name: "Pike", points: null, points_placing: 0, members: [] },
      ],
      awards: [],
      standings: null,
      recap: null,
    };
    const frames = revealOwn(match, SESSION, since, facts(at(3))).frames as Data[];
    expect(frames.map((f) => [f.kind, f.from, f.until])).toEqual([["winner", since, at(12).toISOString()]]); // prettier-ignore
    expect(frames[0]?.winner).toMatchObject({ name: "Nova", solo: true, team: null, place_text: "1st", points_text: null }); // prettier-ignore
  });

  it("after its run the recap and the standings take turns in the zone, from the run's end", () => {
    const own = revealOwn(REVEAL, SESSION, since, facts(at(42)));
    expect(own.frames).toBeNull();
    expect(own.cycle_from).toBe(at(41).toISOString());
    const pages = own.pages as Data[];
    expect(pages.map((p) => p.kind)).toEqual(["recap", "standings"]);
    expect(pages[0]?.recap).toMatchObject({
      over_text: "Demo Game Cup · session 3 of 6",
      heading: "Demo Game Warm-up",
      steps: [{ name: "Pike" }, { name: "Nova" }, { name: "Kestrel" }],
      took_part: { label: "Took part, +1 each" },
      stat: { label: "Most kills", name: "Nova", value: 24 },
      clip: { by: "Best clip · muted · sent by Juno" },
    });
  });
});

describe("the reveal's claim (#1090, decision q2 A)", () => {
  it("holds the full zone over the header and the ticker for its run, then hands back", () => {
    const during = tourneyClaim(facts(at(20), feed()));
    expect(during).toMatchObject({ regions: ["full"], keep_header: false, keep_ticker: false, main_hero: false }); // prettier-ignore
    expect(tourneyChangeAt(facts(at(20), feed()))).toBe(at(41).getTime());
    const after = tourneyClaim(facts(at(41), feed()));
    expect(after).toMatchObject({ keep_header: true, keep_ticker: true });
    expect(after?.regions).toEqual(["full", "hero", "rail"]);
    // The recap's clip, in its card, once the zone has it back.
    expect(after?.content.footage).toMatchObject({ kind: "clip", url: "/api/tournament/footage/ft_1/file", muted: true }); // prettier-ignore
    expect(during?.content.footage).toBeNull();
  });

  it("outranks an announcement through the run: it waits for the end", () => {
    const during = tourneyClaim(facts(at(5), feed()));
    expect(during?.rank).toBeGreaterThan(80);
  });
});
