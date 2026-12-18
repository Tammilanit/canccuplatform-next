// The reveal's full frames' own section as src/compose/tourney-reveal.ts writes it (#1090;
// s1-redesign 08s1, 08s2, r2-08a/b, r3-08s4, 08t1, 08t3, 09a, r3-09b, 09c), with the frames' demo
// names: a solo heat of 8, a team match, two awards, 16 and 40 in the standings, a tie at the cut
// and the 32-character nick. Written out, as the stack runs no TypeScript;
// test/compose-tourney-reveal.test.ts holds the same shapes.

export const LONG_NICK = "ThisNickIsExactlyThirtyTwoChars!";
const initial = (name) => name[0].toUpperCase();
const size = (name) => (name.length <= 7 ? "big" : name.length <= 12 ? "mid" : "long");

export const CUP = { id: "t_demo", name: "Demo Game Cup" };
export const HEAT_SESSION = { id: "ts_reveal", name: "Demo Game Warm-up", game: { id: "g_1", name: "Demo Game" }, starts_at: new Date(Date.now() - 40 * 60_000).toISOString(), team_size: 1, template: "heat", is_final: false, tournament: CUP, number: 3, of: 6 }; // prettier-ignore
export const TEAM_SESSION = { ...HEAT_SESSION, id: "ts_arena", name: "Demo Arena 2v2", game: { id: "g_2", name: "Demo Arena" }, team_size: 2, template: "double_elimination", number: 4 }; // prettier-ignore
export const DUEL_SESSION = { ...HEAT_SESSION, id: "ts_duel", name: "Demo Duel 1v1", game: { id: "g_3", name: "Demo Duel" }, team_size: 1, template: "single_elimination", number: 5 }; // prettier-ignore

const HEAT = ["Nova", "Pike", "Kestrel", "Juno", "Player Six", "Player Seven", LONG_NICK, "Player Nine"]; // prettier-ignore
const award = (award, icon, name, points, reason) => ({ award, size: size(award), icon, name, initial: initial(name), points_text: `+${points} point${points === 1 ? "" : "s"}`, reason }); // prettier-ignore
const MVP = award("MVP", "star", "Pike", 1, "24 overtakes, the most in the heat");
const BEST = award("Best play", "crosshair", "Player Six", 1, "the pass of the night on lap 30");
const CLUTCH = award("Clutch", "bolt", "Juno", 2, "won the last round 1 against 2");

/** 08s1: Nova wins the heat, then who followed. */
export const WINNER_HEAT = {
  kicker: "Demo Game Warm-up · result", name: "Nova", initial: "N", team: null, solo: true,
  place_text: "1st", points_text: "+3 cup points", members: [], others: [], score: null,
  line: { lead: "then", strong: "2nd Pike · 3rd Kestrel", to: null, tail: "· and 5 who took part" },
}; // prettier-ignore

/** 08t1: Team Alpha beats Team Charlie 13 to 9 in the upper bracket's first round and goes on. */
export const WINNER_TEAM = {
  kicker: "Demo Arena 2v2 · Upper round 1 · Match 1", name: "Team Alpha", initial: "T", team: true, solo: null,
  place_text: "1st", points_text: null, members: [{ name: "Nova", initial: "N" }, { name: "Juno", initial: "J" }],
  others: [{ initial: "K" }, { initial: "P" }], score: { winner: 13, other: 9 },
  line: { lead: null, strong: "Nova · Juno", to: "→ upper semi-final", tail: "· Team Charlie drops to the lower bracket" },
}; // prettier-ignore

/** 08t1 for one player a side (#1206): Nova beats Pike 2 to 1 in a semi-final and goes to the final. */
export const WINNER_DUEL = {
  kicker: "Demo Duel 1v1 · Semi-final · Match 2", name: "Nova", initial: "N", team: null, solo: true,
  place_text: "1st", points_text: null, members: [], others: [], score: { winner: 2, other: 1 },
  line: { lead: null, strong: "", to: "→ the final", tail: null },
}; // prettier-ignore

/**
 * A finished solo final (#1256): the winner's slam carries both the cup points and the match's
 * score, which no other frame has together.
 */
export const WINNER_FINAL = {
  kicker: "Demo Duel 1v1 · Final", name: "Kestrel", initial: "K", team: null, solo: true,
  place_text: "1st", points_text: "+3 cup points", members: [], others: [], score: { winner: 3, other: 2 },
  line: { lead: "then", strong: "2nd Nova", to: null, tail: null },
}; // prettier-ignore

/** 08s2 and 09a: the podium 2-1-3, then who took part. */
export const PODIUM = {
  steps: [
    { name: "Pike", initial: "P", step: "second", place_text: "2nd", points_text: "+2 pts" },
    { name: "Nova", initial: "N", step: "first", place_text: "1st", points_text: "+3 pts" },
    { name: "Kestrel", initial: "K", step: "third", place_text: "3rd", points_text: "+1 pt" },
  ],
  took_part: { label: "Took part, +1 each", people: HEAT.slice(3).map((name) => ({ name, initial: initial(name) })), names: HEAT.slice(3).join(", "), more: null }, // prettier-ignore
};

export const AWARD_ONE = { kicker: "Demo Arena 2v2 · Match 1 · award", one: CLUTCH, cards: null };
export const AWARDS_TWO = {
  kicker: "Demo Game Warm-up · the awards",
  one: null,
  cards: [MVP, BEST],
};

const mark = (icon, name, fresh = false) => ({ icon, name, fresh: fresh ? "fresh" : "old" });
const STAR = (fresh) => mark("star", "MVP", fresh);
/** r3-08s4's cup after the heat: [place, name, points, move, gained, marks]. */
const CUP_16 = [
  [1, "Nova", 16, 1, 3, [mark("bolt", "Clutch")]],
  [2, "Player Five", 14, -1, 0, [STAR(false)]],
  [3, "Kestrel", 13, 0, 1, [STAR(false), mark("medal", "Iron wall")]],
  [4, "Pike", 12, 1, 3, [STAR(true)]],
  [5, "Juno", 11, -1, 1, []],
  [6, "Player Six", 10, 0, 2, [mark("crosshair", "Best play", true)]],
  [7, "Player Seven", 8, 0, 1, []],
  [8, "Player Eight", 6, 0, 0, []],
  [9, "Player Nine", 4, 1, 1, []],
  [9, "Player Ten", 4, 0, 0, []],
  [11, "Player Eleven", 3, -1, 0, []],
  [11, LONG_NICK, 3, 1, 1, []],
  [13, "Player Twelve", 2, -1, 0, []],
  [14, "Player Fifteen", 1, 0, 0, []],
  [14, "Player Fourteen", 1, 0, 0, []],
  [16, "Player Sixteen", 0, 0, 0, []],
];

function row([rank, name, points, by, gained, marks, was = null], i, cut = 4) {
  return {
    rank, name, initial: initial(name), points, zone: i < cut ? "in" : "out", cut: i === cut ? true : null,
    move: by === 0 ? { dir: "flat", by: "–" } : { dir: by > 0 ? "up" : "down", by: Math.abs(by) }, was_text: was,
    gained_text: gained > 0 ? `+${gained}` : null, marks,
    lit: by !== 0 || marks.some((m) => m.fresh === "fresh") ? "lit" : "plain",
    // Its row in the old order, for the standings frame's slide (compose's boardView).
    from: by === 0 ? "stay" : `from-${i + by}`,
  }; // prettier-ignore
}

/** The rows in columns as boardView lays them: two up to 16, three up to 40. */
function board(rows, { tie = null } = {}) {
  const cols = rows.length > 16 ? 3 : 2;
  const per = Math.ceil(rows.length / cols);
  const legend = [["star", "MVP"], ["crosshair", "Best play"], ["bolt", "Clutch"], ["medal", "Iron wall"]].map(([icon, name]) => ({ icon, name })); // prettier-ignore
  return {
    density: cols === 3 ? "three" : "two",
    columns: Array.from({ length: cols }, (_, c) => ({ rows: rows.slice(c * per, (c + 1) * per) })),
    more_text: null, final_text: "top 4 play the final Sat 13:00", legend, tie, size: 4,
  }; // prettier-ignore
}

/** r3-08s4: the cup after the heat, the new awards in the callout. */
export const BOARD_HEAT = {
  ...board(CUP_16.map((r, i) => row(r, i))),
  title: "The cup",
  sub: "after Demo Game Warm-up · top 4 play the final Sat 13:00",
  callout: { lead: null, text: null, awards: [{ icon: "star", text: "Pike, MVP" }, { icon: "crosshair", text: "Player Six, Best play" }] }, // prettier-ignore
};

/**
 * 08t3: after a team match only Juno's MVP point moved anyone: Juno takes 4th from Pike, level on
 * 12 and ahead on wins, a tie at the cut; the two that swapped say where they were.
 */
const CUP_TIE = [
  [1, "Nova", 16], [2, "Player Five", 14], [3, "Kestrel", 13], [4, "Juno", 12, 1, 1, [], "was 5th"],
  [5, "Pike", 12, -1, 0, [], "was 4th"], [6, "Player Six", 9], [7, "Player Seven", 8], [8, "Player Eight", 6],
  [9, "Player Nine", 4], [9, "Player Ten", 4], [11, "Player Eleven", 3], [11, LONG_NICK, 3],
  [13, "Player Twelve", 2], [14, "Player Fifteen", 1], [14, "Player Fourteen", 1], [16, "Player Sixteen", 0],
].map(([rank, name, points, by = 0, gained = 0, marks = [], was = null]) => [rank, name, points, by, gained, marks, was]); // prettier-ignore
export const BOARD_TIE = {
  ...board(
    CUP_TIE.map((r, i) => row(r, i)),
    { tie: "ahead on wins" },
  ),
  legend: [],
  title: "The cup",
  sub: "after match 1 · Juno's MVP point",
  callout: { lead: "Juno climbs into the top 4", text: "level with Pike on 12, ahead on wins", awards: null }, // prettier-ignore
};

/** 09a: the recap. Its best clip is the stack's photo (a stack has no approved clip). */
export const RECAP = {
  over_text: "Demo Game Cup · session 3 of 6", heading: "Demo Game Warm-up", ...PODIUM,
  awards: [MVP], stat: { label: "Most kills", name: "Nova", value: 24 },
  clip: { by: "Best clip · muted · sent by Juno" },
}; // prettier-ignore

/** r3-09b: the cup's 16 in two columns. */
export const STANDINGS_16 = { ...board(CUP_16.map((r, i) => row(r, i))), cup: "Demo Game Cup" };

/** 09c: 40 in three columns at the floor, equal points sharing a place. */
const FORTY_NAMES = ["Nova", "Kestrel", "Juno", "Pike", "Vega", "Orion", "Lyra", "Talon", "Ember", "Sable", "Rook", "Wren", "Moth", "Quill", "Brine", "Cinder", "Drift", "Echo", "Flint", "Gale", LONG_NICK, ...Array.from({ length: 19 }, (_, i) => `Player ${String(22 + i)}`)]; // prettier-ignore
const FORTY = FORTY_NAMES.map((name, i) => {
  const points = 34 - Math.floor(i * 0.85);
  return [
    0,
    name,
    points,
    [2, 0, -1, -1, 3, 0, 0, -2][i % 8] ?? 0,
    0,
    i === 0 ? [STAR(false)] : [],
  ];
});
let shown = 0;
FORTY.forEach((r, i) => {
  if (i === 0 || r[2] !== FORTY[i - 1][2]) shown = i + 1;
  r[0] = shown;
});
export const STANDINGS_40 = { ...board(FORTY.map((r, i) => row(r, i))), cup: "Demo Game Cup" };

/** A frame of the run, on now and for ten minutes, the others null as compose writes them. */
export function frameNow(kind, own) {
  const from = new Date(Date.now() - 1000).toISOString();
  const until = new Date(Date.now() + 10 * 60_000).toISOString();
  return {
    from,
    until,
    kind,
    winner: null,
    places: null,
    awards: null,
    standings: null,
    [kind]: own,
  };
}
/** The reveal's own section with one frame of the run on. */
export const bleedOwn = (kind, own) => ({
  bleed: true,
  frames: [frameNow(kind, own)],
  pages: null,
});
/** The reveal's own section after the run: one page, the recap's or the standings'. */
export const pageOwn = (kind, page) => ({ bleed: null, frames: null, pages: [{ kind, recap: kind === "recap" ? page : null, board: kind === "recap" ? null : page }] }); // prettier-ignore
