// The six fixes from the core's first review (issue 947), one test each.
import { describe, expect, test } from "vitest";
import { drawRound1 } from "../src/compat/ladder.js";
import {
  build_format,
  build_teams,
  fitting_formats,
  presets,
  rng_from_seed,
} from "../src/index.js";

describe("the core's review fixes", () => {
  test("1: the third-place match plays the per-match best of, in its own round", () => {
    const f = build_format(
      { kind: "single_elimination", best_of: 3, final_best_of: 5, third_place: true },
      4,
    );
    const final = f.rounds.find((r) => r.name === "Final");
    const third = f.rounds.find((r) => r.name === "Third place");
    expect(final?.groups?.length).toBe(1);
    expect(final?.series).toEqual({ first_to: 3, max_games: 5 });
    expect(third?.groups?.length).toBe(1);
    expect(third?.series).toEqual({ first_to: 2, max_games: 3 });
    expect(f.rounds.map((r) => r.name)).toEqual(["Round 1", "Third place", "Final"]);
  });

  test("2: drawRound1 throws on a duplicate id, as the README's differences say", () => {
    const ids = [1, 2, 3, 4, 5, 6, 7, 7];
    expect(() => drawRound1(ids, rng_from_seed(1))).toThrow("Each entrant may enter once");
  });

  test("3: no third-place match below two real semi-finals", () => {
    const game = { teams_per_match: { min: 2, max: 2 }, team_size: 1, third_place: true };
    for (const players of [2, 3]) {
      const single = fitting_formats(players, game).formats[0];
      expect(single?.template).toEqual({ kind: "single_elimination", third_place: false });
    }
    expect(fitting_formats(4, game).formats[0]?.template).toEqual({
      kind: "single_elimination",
      third_place: true,
    });
  });

  test("4: double elimination needs 3 teams", () => {
    expect(() => build_format({ kind: "double_elimination" }, 2)).toThrow(
      "Double elimination needs 3 teams or more",
    );
    expect(() => build_format({ kind: "double_elimination" }, 3)).not.toThrow();
  });

  test("5: a preset format comes back as a copy", () => {
    const template = { kind: "preset", preset: "finals", format: "eight" } as const;
    const first = build_format(template, 8);
    (first.rounds[0] as { name: string }).name = "Changed";
    expect(build_format(template, 8).rounds[0]?.name).not.toBe("Changed");
    expect(presets.finals.formats.eight.rounds[0]?.name).not.toBe("Changed");
  });

  test("6: a keep-apart pair naming one player twice is refused", () => {
    const players = [1, 2, 3, 4].map((id) => ({ id, strength: id }));
    expect(() => build_teams(players, { size: 2, rng: rng_from_seed(1), apart: [[1, 1]] })).toThrow(
      RangeError,
    );
  });
});
