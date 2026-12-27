// The evening's stories for the screens (#950; contracts/tournament.md, The screens' read): the
// player spotlights, the game-stat highlights, the rivalry, the biggest climber, the session recap
// and the best moments, worked out from the tournament's finished results and the reader's stats.
import { describe, expect, it } from "vitest";
import { showOf } from "../src/show.js";
import type { ShowRow, ShowStanding } from "../src/show.js";

const H = 3_600_000;
const NOW = Date.parse("2026-11-21T22:00:00Z");
const SINCE = NOW - 12 * H;

/** A finished session's rows, in the order given: places 1, 2, 3, … unless a row says. */
function session(
  id: string,
  hoursAgo: number,
  people: (Partial<ShowRow> & { user_id: string })[],
  o: { is_final?: boolean; label?: string } = {},
): ShowRow[] {
  return people.map((p, i) => ({
    session_id: id,
    session: `Demo Arena ${o.label ?? id}`,
    starts_at: new Date(NOW - hoursAgo * H).toISOString(),
    is_final: o.is_final ?? false,
    name: p.user_id.replace("u_", ""),
    rank: i + 1,
    side_name: p.user_id.replace("u_", ""),
    points: 4 - i,
    awards: [],
    game_stats: {},
    ...p,
  }));
}

const standing = (...ids: string[]): ShowStanding[] =>
  ids.map((id, i) => ({ user_id: id, name: id.replace("u_", ""), rank: i + 1, points: 10 - i }));

const show = (
  rows: ShowRow[],
  now = standing(),
  before = standing(),
  photo: string | null = null,
) => showOf({ rows, since: SINCE, standings: now, before, momentPhoto: photo });

describe("the evening's stories", () => {
  it("are all null before any session of the evening finished", () => {
    const earlier = session("s0", 30, [{ user_id: "u_Nova" }, { user_id: "u_Juno" }]);
    expect(show(earlier, standing("u_Nova", "u_Juno"))).toEqual({
      spotlights: null,
      stat_highlights: null,
      rivalry: null,
      climber: null,
      recap: null,
      best_moments: null,
    });
  });

  it("spotlights a run of wins, a run of podiums and a first win, on the player card", () => {
    const rows = [
      ...session("s0", 30, [{ user_id: "u_Kestrel" }, { user_id: "u_Juno" }, { user_id: "u_Nova" }]), // prettier-ignore
      ...session("s1", 3, [{ user_id: "u_Kestrel" }, { user_id: "u_Nova" }, { user_id: "u_Juno" }]), // prettier-ignore
      ...session("s2", 1, [{ user_id: "u_Pike" }, { user_id: "u_Nova" }, { user_id: "u_Kestrel" }]), // prettier-ignore
    ];
    const s = show(rows, standing("u_Kestrel", "u_Nova", "u_Pike", "u_Juno"));
    expect(s.spotlights).toEqual({
      title: "Spotlight",
      cards: [
        expect.objectContaining({
          name: "Kestrel",
          initial: "K",
          headline: "3 podiums in a row",
          headline_kind: "podiums",
          headline_n: 3,
          points: 10,
          best: { place: "1st", rank: 1, session: "Demo Arena s0" },
          photo_url: null,
        }),
        expect.objectContaining({ name: "Nova", headline: "3 podiums in a row" }),
        expect.objectContaining({ name: "Pike", headline: "First win ever", headline_kind: "first_win", headline_n: null }), // prettier-ignore
      ],
    });
    // Juno's evening has no story: no spotlight.
    expect(s.spotlights?.cards.map((c) => c.name)).not.toContain("Juno");
  });

  it("names the most MVPs and a win streak ahead of a podium run", () => {
    const mvp = [{ id: "a_mvp", name: "MVP", points: 2 }];
    const rows = [
      ...session("s1", 3, [{ user_id: "u_Nova", awards: mvp }, { user_id: "u_Juno", awards: mvp }]), // prettier-ignore
      ...session("s2", 2, [{ user_id: "u_Nova" }, { user_id: "u_Juno", awards: mvp }]),
    ];
    const cards = show(rows, standing("u_Nova", "u_Juno")).spotlights?.cards;
    expect(cards?.map((c) => [c.name, c.headline, c.headline_kind, c.headline_n])).toEqual([
      ["Nova", "2 wins in a row", "wins", 2],
      ["Juno", "Most MVPs tonight", "most_mvps", null],
    ]);
  });

  it("highlights the night's best of each stat the reader read, none on a tie", () => {
    const rows = [
      ...session("s1", 3, [
        { user_id: "u_Nova", game_stats: { kills: 24, deaths: 3, score: 3120 } },
        { user_id: "u_Juno", game_stats: { kills: 19, deaths: 9, assists: 7 } },
      ]),
      ...session("s2", 1, [
        { user_id: "u_Juno", game_stats: { kills: 12, deaths: 9, assists: 7 } },
        { user_id: "u_Pike", game_stats: { kills: 11, deaths: 2, assists: 7 } },
      ]),
    ];
    expect(show(rows).stat_highlights).toEqual({
      title: "Tonight's numbers",
      cards: [
        {
          stat: "kills",
          title: "Most kills tonight",
          name: "Nova",
          initial: "N",
          value: 24,
          text: "24 kills",
          session: "Demo Arena s1",
        },
        expect.objectContaining({ stat: "score", title: "Highest score tonight", text: "3120 score" }), // prettier-ignore
        // Juno twice at 9 deaths is still one player: the highlight stands. Assists tie: none.
        expect.objectContaining({ stat: "deaths", name: "Juno", value: 9 }),
      ],
    });
  });

  it("finds the closest rivalry among the pairs who met most", () => {
    const rows = [
      ...session("s1", 4, [{ user_id: "u_Kestrel" }, { user_id: "u_Juno" }, { user_id: "u_Pike" }]), // prettier-ignore
      ...session("s2", 3, [{ user_id: "u_Juno" }, { user_id: "u_Kestrel" }, { user_id: "u_Pike" }]), // prettier-ignore
      ...session("s3", 2, [{ user_id: "u_Kestrel" }, { user_id: "u_Pike" }, { user_id: "u_Juno" }]), // prettier-ignore
      ...session("s4", 1, [{ user_id: "u_Juno" }, { user_id: "u_Kestrel" }]),
    ];
    expect(show(rows).rivalry).toEqual({
      title: "Rivalry",
      a: { name: "Juno", initial: "J", wins: 2 },
      b: { name: "Kestrel", initial: "K", wins: 2 },
      played: 4,
      text: "2–2 tonight",
    });
  });

  it("leaves teammates out of a rivalry and needs two meetings", () => {
    const team = (id: string, h: number) =>
      session(id, h, [
        { user_id: "u_Nova", rank: 1, side_name: "Night Owls" },
        { user_id: "u_Juno", rank: 1, side_name: "Night Owls" },
        { user_id: "u_Pike", rank: 2, side_name: "Team Alpha" },
      ]);
    expect(show([...team("s1", 2)]).rivalry).toBeNull();
    // Nova and Juno shared a side twice; each met Pike twice and won.
    expect(show([...team("s1", 2), ...team("s2", 1)]).rivalry).toMatchObject({
      a: { name: "Juno", wins: 2 },
      b: { name: "Pike", wins: 0 },
    });
  });

  it("names the biggest climber in the standings since the evening began", () => {
    const rows = session("s1", 2, [{ user_id: "u_Pike" }, { user_id: "u_Nova" }]);
    const now = standing("u_Nova", "u_Pike", "u_Juno", "u_Kestrel");
    const before = standing("u_Juno", "u_Nova", "u_Kestrel", "u_Pike");
    expect(show(rows, now, before).climber).toEqual({
      title: "Biggest climber",
      name: "Pike",
      initial: "P",
      before: 4,
      after: 2,
      delta: 2,
      points: 9,
      text: "4th → 2nd tonight",
    });
    expect(show(rows, now, now).climber).toBeNull();
  });

  it("recaps the evening's latest session: podium, awards and its best stat", () => {
    const mvp = [{ id: "a_mvp", name: "MVP", points: 2 }];
    const rows = [
      ...session("s1", 3, [{ user_id: "u_Juno" }, { user_id: "u_Nova" }]),
      ...session(
        "s2",
        1,
        [
          { user_id: "u_Nova", awards: mvp, game_stats: { kills: 24 } },
          { user_id: "u_Juno", game_stats: { kills: 9 } },
          { user_id: "u_Pike", game_stats: { kills: 11 } },
        ],
        { label: "5v5" },
      ),
    ];
    expect(show(rows).recap).toEqual({
      title: "Recap",
      session: { id: "s2", name: "Demo Arena 5v5" },
      winner: "Nova",
      podium: [
        { place: "1st", rank: 1, name: "Nova", initial: "N", points: 4 },
        { place: "2nd", rank: 2, name: "Juno", initial: "J", points: 3 },
        { place: "3rd", rank: 3, name: "Pike", initial: "P", points: 2 },
      ],
      awards: [{ text: "MVP · Nova +2" }],
      // The parts beside the English (#1648): a screen words the stat in its event's language.
      stat: { text: "Most kills: Nova · 24", kind: "kills", name: "Nova", value: 24 },
    });
  });

  it("recaps a team once, by its side", () => {
    const rows = session("s1", 1, [
      { user_id: "u_Nova", rank: 1, side_name: "Night Owls", points: 3 },
      { user_id: "u_Juno", rank: 1, side_name: "Night Owls", points: 3 },
      { user_id: "u_Pike", rank: 2, side_name: "Team Alpha", points: 1 },
    ]);
    expect(show(rows).recap?.podium.map((p) => p.name)).toEqual(["Night Owls", "Team Alpha"]);
  });

  it("deals the best moments, newest first, with the tournament's moment photo", () => {
    const mvp = [{ id: "a_mvp", name: "MVP", points: 2 }];
    const rows = [
      ...session("s1", 3, [{ user_id: "u_Juno" }, { user_id: "u_Nova", awards: mvp }]),
      ...session("s2", 1, [
        { user_id: "u_Nova", game_stats: { kills: 24 } },
        { user_id: "u_Juno" },
      ]),
    ];
    const photo = "/api/tournament/photos/ph_1";
    expect(show(rows, standing(), standing(), photo).best_moments).toEqual({
      title: "Best moments",
      photo_url: photo,
      moments: [
        { kind: "winner", kicker: "Demo Arena s2", headline: "Nova takes 1st", name: "Nova", initial: "N" }, // prettier-ignore
        { kind: "stat", stat: "kills", value: 24, kicker: "Demo Arena s2", headline: "24 kills", name: "Nova", initial: "N" }, // prettier-ignore
        { kind: "winner", kicker: "Demo Arena s1", headline: "Juno takes 1st", name: "Juno", initial: "J" }, // prettier-ignore
        { kind: "award", kicker: "Demo Arena s1", headline: "MVP +2", name: "Nova", initial: "N" }, // prettier-ignore
      ],
    });
  });
});
