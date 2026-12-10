import { at } from "./at.js";
import { describe, expect, test } from "vitest";
import {
  build_format,
  champion,
  check_format,
  draw,
  group_winner,
  next,
  rng_from_seed,
  shuffle,
  TourneyError,
  record_result,
  validate_result,
  type Format,
  type Game,
  type Id,
} from "../src/index.js";

const code = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(TourneyError);
    return (e as TourneyError).code;
  }
  return "no error";
};
const rng = rng_from_seed(3);
const pair = { min: 2, max: 2 };

/** Three entrants: seeds 2 and 3 play, the winner meets seed 1 (a bye) in a best-of-three. */
const three: Format = {
  id: "t3",
  name: "Three",
  entrants: 3,
  teams_per_match: pair,
  rounds: [
    {
      name: "Semi",
      arrange: "keep",
      advance: 1,
      groups: [
        [
          { from: "entrants", seed: 2 },
          { from: "entrants", seed: 3 },
        ],
      ],
    },
    {
      name: "Final",
      arrange: "keep",
      advance: 1,
      series: { first_to: 2, max_games: 3 },
      groups: [
        [
          { from: "entrants", seed: 1 },
          { from: "winner", round: 1 },
        ],
      ],
    },
  ],
  bands: [[{ from: "teams", round: 2 }]],
};

describe("rng_from_seed", () => {
  test("is mulberry32: the same seed gives the same numbers in [0, 1)", () => {
    const a = rng_from_seed(1);
    const b = rng_from_seed(1);
    const xs = Array.from({ length: 1000 }, () => a());
    expect(Array.from({ length: 1000 }, () => b())).toEqual(xs);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(xs[0]).toBeCloseTo(0.6270739405881613, 12);
    expect(rng_from_seed(2)()).not.toBe(xs[0]);
  });

  test("a stored seed replays a draw", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    expect(shuffle(ids, rng_from_seed(42))).toEqual(shuffle(ids, rng_from_seed(42)));
    expect([...shuffle(ids, rng_from_seed(42))].sort()).toEqual(ids);
  });
});

describe("check_format", () => {
  test("accepts a bracket with a bye", () => {
    expect(() => {
      check_format(three);
    }).not.toThrow();
  });

  const bad = (change: (f: Format) => Format) =>
    code(() => {
      check_format(change(three));
    });
  test("rejects a selection of a round not played yet", () => {
    expect(
      bad((f) => ({
        ...f,
        rounds: [
          {
            ...at(f.rounds, 0),
            groups: [
              [
                { from: "winner", round: 1 },
                { from: "entrants", seed: 1 },
              ],
            ],
          },
          at(f.rounds, 1),
        ],
      })),
    ).toBe("bad_format");
  });
  test("rejects a group the game cannot hold", () => {
    expect(bad((f) => ({ ...f, teams_per_match: { min: 3, max: 4 } }))).toBe("bad_format");
  });
  test("rejects a seed beyond the entrants", () => {
    expect(bad((f) => ({ ...f, entrants: 2 }))).toBe("bad_format");
  });
  test("rejects a series that cannot end with a winner", () => {
    expect(
      bad((f) => ({
        ...f,
        rounds: [at(f.rounds, 0), { ...at(f.rounds, 1), series: { first_to: 2, max_games: 2 } }],
      })),
    ).toBe("bad_format");
  });
  test("rejects a pool that does not split into whole groups", () => {
    const pooled: Format = {
      id: "p",
      name: "Pool",
      entrants: 6,
      teams_per_match: { min: 4, max: 4 },
      rounds: [
        { name: "R1", arrange: "shuffle", advance: 1, size: 4, pool: [{ from: "entrants" }] },
      ],
      bands: [],
    };
    expect(
      code(() => {
        check_format(pooled);
      }),
    ).toBe("bad_format");
  });
  test("rejects places a round does not record", () => {
    expect(
      bad((f) => ({
        ...f,
        rounds: [
          at(f.rounds, 0),
          {
            ...at(f.rounds, 1),
            groups: [
              [
                { from: "entrants", seed: 1 },
                { from: "places", round: 1, first: 2, last: 2 },
              ],
            ],
          },
        ],
      })),
    ).toBe("bad_format");
  });
});

describe("draw, validate_result, next and champion on a bracket", () => {
  const ids: Id[] = ["top", "mid", "low"];
  const play = (games: Game[], round: number, result: Id[], group = 0) => {
    const teams = games.find((g) => g.round === round && g.group === group && !g.result)?.teams;
    const open = games.find((g) => g.round === round && g.group === group && !g.result);
    if (!open || !teams) throw new Error("no open game");
    open.result = validate_result(three, open, result);
  };

  test("the bye seed waits for the first round's winner", () => {
    expect(draw(three, ids, rng)).toEqual([["mid", "low"]]);
    expect(code(() => draw(three, ["a"], rng))).toBe("wrong_entrants");
    const games: Game[] = [{ round: 1, group: 0, teams: ["mid", "low"], result: null }];
    expect(next(three, games, rng, ids)).toBeNull();
    play(games, 1, ["low"]);
    expect(code(() => next(three, games, rng))).toBe("missing_entrants");
    const final = next(three, games, rng, ids);
    expect(final).toEqual({ round: 2, games: [{ group: 0, teams: ["top", "low"] }] });
    games.push({ round: 2, group: 0, teams: ["top", "low"], result: null });
    play(games, 2, ["low"]);
    expect(champion(three, games)).toBeNull();
    expect(next(three, games, rng, ids)).toEqual(final);
    games.push({ round: 2, group: 0, teams: ["top", "low"], result: null });
    play(games, 2, ["low"]);
    expect(next(three, games, rng, ids)).toBeNull();
    expect(champion(three, games)).toBe("low");
  });

  test("validate_result names what is wrong with a code", () => {
    const g: Game = { round: 1, group: 0, teams: ["mid", "low"], result: null };
    expect(code(() => validate_result(three, { ...g, round: 7 }, ["mid"]))).toBe("unknown_round");
    expect(code(() => validate_result(three, g, ["mid", "low"]))).toBe("wrong_count");
    expect(code(() => validate_result(three, g, ["top"]))).toBe("not_in_game");
  });

  test("record_result takes a whole finishing order and keeps the places the round records", () => {
    const g: Game = { round: 1, group: 0, teams: ["mid", "low"], result: null };
    expect(record_result(three, g, ["low", "mid"])).toEqual(["low"]);
    expect(record_result(three, g, ["low"])).toEqual(["low"]);
    expect(code(() => record_result(three, g, []))).toBe("wrong_count");
    expect(code(() => record_result(three, g, ["top", "low"]))).toBe("not_in_game");
    expect(code(() => record_result(three, g, ["low", "top"]))).toBe("not_in_game");
    expect(code(() => record_result(three, g, ["low", "low"]))).toBe("duplicate");
    expect(code(() => record_result(three, { ...g, round: 7 }, ["low"]))).toBe("unknown_round");
    // A heat without a series records the whole order.
    const heat = build_format({ kind: "heat" }, 3);
    const h: Game = { round: 1, group: 0, teams: ids, result: null };
    expect(record_result(heat, h, ["low", "top", "mid"])).toEqual(["low", "top", "mid"]);
    expect(code(() => record_result(heat, h, ["low", "top"]))).toBe("wrong_count");
  });

  test("an id of 0 can be the champion", () => {
    const zero: Game[] = [
      { round: 1, group: 0, teams: [1, 2], result: [2] },
      { round: 2, group: 0, teams: [0, 2], result: [0] },
      { round: 2, group: 0, teams: [0, 2], result: [0] },
    ];
    expect(champion(three, zero)).toBe(0);
  });
});

describe("series per group and the bracket reset", () => {
  const four: Format = {
    id: "f4",
    name: "Four",
    entrants: 4,
    teams_per_match: pair,
    rounds: [
      {
        name: "Semis",
        arrange: "keep",
        advance: 1,
        series: { first_to: 2, max_games: 3 },
        groups: [
          [
            { from: "entrants", seed: 1 },
            { from: "entrants", seed: 4 },
          ],
          [
            { from: "entrants", seed: 2 },
            { from: "entrants", seed: 3 },
          ],
        ],
      },
      {
        name: "Final",
        arrange: "keep",
        advance: 1,
        groups: [
          [
            { from: "winner", round: 1, group: 0 },
            { from: "losers", round: 1, group: 1 },
          ],
        ],
      },
      {
        name: "Reset",
        arrange: "keep",
        advance: 1,
        reset: true,
        groups: [
          [
            { from: "losers", round: 2 },
            { from: "winner", round: 2 },
          ],
        ],
      },
    ],
    bands: [[{ from: "teams", round: 2 }]],
  };
  const g = (round: number, group: number, teams: Id[], result: Id[] | null): Game => ({
    round,
    group,
    teams,
    result,
  });

  test("only the open series get a next game, each with its group", () => {
    expect(() => {
      check_format(four);
    }).not.toThrow();
    const games = [g(1, 0, [1, 4], [1]), g(1, 1, [2, 3], [3])];
    expect(next(four, games, rng)).toEqual({
      round: 1,
      games: [
        { group: 0, teams: [1, 4] },
        { group: 1, teams: [2, 3] },
      ],
    });
    games.push(g(1, 0, [1, 4], [1]), g(1, 1, [2, 3], [2]));
    expect(next(four, games, rng)).toEqual({ round: 1, games: [{ group: 1, teams: [2, 3] }] });
    games.push(g(1, 1, [2, 3], [2]));
    expect(next(four, games, rng)).toEqual({ round: 2, games: [{ group: 0, teams: [1, 3] }] });
  });

  const decided = () => [
    g(1, 0, [1, 4], [1]),
    g(1, 0, [1, 4], [1]),
    g(1, 1, [2, 3], [2]),
    g(1, 1, [2, 3], [2]),
  ];
  test("no reset when the first team wins the final", () => {
    const games = [...decided(), g(2, 0, [1, 3], [1])];
    expect(next(four, games, rng)).toBeNull();
    expect(champion(four, games)).toBe(1);
  });
  test("a reset when the second team wins it, and its winner is champion", () => {
    const games = [...decided(), g(2, 0, [1, 3], [3])];
    expect(champion(four, games)).toBeNull();
    expect(next(four, games, rng)).toEqual({ round: 3, games: [{ group: 0, teams: [1, 3] }] });
    games.push(g(3, 0, [1, 3], [1]));
    expect(next(four, games, rng)).toBeNull();
    expect(champion(four, games)).toBe(1);
  });
});

describe("group_winner", () => {
  test("one match's winner: the first place of its one game, or its series' winner", () => {
    const single = build_format({ kind: "single_elimination" }, 4);
    expect(group_winner(single, [{ round: 1, group: 0, teams: ["a", "b"], result: ["b"] }])).toBe(
      "b",
    );
    const bo3 = build_format({ kind: "single_elimination", best_of: 3 }, 4);
    const g = (result: string[]) => ({ round: 1, group: 1, teams: ["c", "d"], result });
    expect(group_winner(bo3, [g(["c"])])).toBeNull();
    expect(group_winner(bo3, [g(["c"]), g(["d"])])).toBeNull();
    expect(group_winner(bo3, [g(["c"]), g(["d"]), g(["d"])])).toBe("d");
    expect(group_winner(bo3, [])).toBeNull();
  });
});
