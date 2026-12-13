// Where a bracket match sits and where its sides go, as the reveal's frames name them (#1090;
// s1-redesign 08t1: "Demo Arena 2v2 · Upper round 1 · Match 1", "→ upper semi-final · Team
// Charlie drops to the lower bracket"), from the core's own formats.
import { build_format } from "@canccu/tourney-core";
import { describe, expect, test } from "vitest";
import { bracketSpot } from "../src/screen-bracket.js";
import type { RunMatch, RunView } from "../src/types.js";

/** A run of the core's format for `n` sides, with a match at each of the format's groups. */
function runOf(kind: "double_elimination" | "single_elimination", n: number) {
  const format = build_format(
    kind === "double_elimination"
      ? { kind, best_of: 1, final_best_of: 1, reset: false }
      : { kind, best_of: 1, final_best_of: 1, third_place: false },
    n,
  );
  const matches = format.rounds.flatMap((r, i) =>
    (r.groups ?? []).map((_, g) => ({
      id: `m${String(i + 1)}-${String(g)}`,
      round: i + 1,
      group: g,
    })),
  );
  return { format, matches: matches as unknown as RunMatch[] } as unknown as RunView;
}

describe("a bracket match's place for the hall", () => {
  test("double elimination of 8: upper and lower rounds, the semi-final, the drop", () => {
    const run = runOf("double_elimination", 8);
    expect(bracketSpot(run, "m1-0")).toEqual({
      round_name: "Upper round 1",
      match_name: "Match 1",
      advances_to: "upper semi-final",
      drops_to: "the lower bracket",
    });
    expect(bracketSpot(run, "m2-1")).toMatchObject({
      round_name: "Upper semi-final",
      match_name: "Match 2",
      advances_to: "upper final",
      drops_to: "the lower bracket",
    });
    expect(bracketSpot(run, "m2-2")).toMatchObject({
      round_name: "Lower round 1",
      match_name: "Match 1",
      advances_to: "lower round 2",
      drops_to: null,
    });
    expect(bracketSpot(run, "m3-0")).toMatchObject({
      round_name: "Upper final",
      match_name: null,
      advances_to: "the final",
      drops_to: "the lower bracket",
    });
    expect(bracketSpot(run, "m5-0")).toMatchObject({ round_name: "Lower final", advances_to: "the final" }); // prettier-ignore
    expect(bracketSpot(run, "m6-0")).toEqual({
      round_name: "Grand final",
      match_name: null,
      advances_to: null,
      drops_to: null,
    });
  });

  test("single elimination of 8: rounds by their distance to the final, nobody drops", () => {
    const run = runOf("single_elimination", 8);
    expect(bracketSpot(run, "m1-2")).toEqual({
      round_name: "Round 1",
      match_name: "Match 3",
      advances_to: "the semi-final",
      drops_to: null,
    });
    expect(bracketSpot(run, "m2-0")).toMatchObject({ round_name: "Semi-final", advances_to: "the final" }); // prettier-ignore
    expect(bracketSpot(run, "m3-0")).toMatchObject({ round_name: "Final", match_name: null, advances_to: null }); // prettier-ignore
  });

  test("no format, or a match it does not know: nothing named", () => {
    const run = runOf("double_elimination", 4);
    expect(bracketSpot(run, "nope")).toBeNull();
    expect(bracketSpot({ ...run, format: null }, "m1-0")).toBeNull();
    expect(bracketSpot(null, "m1-0")).toBeNull();
  });
});
