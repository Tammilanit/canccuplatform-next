// Where a bracket match sits and where its sides go, as the reveal's frames name them (#1090;
// s1-redesign 08t1: "Demo Arena 2v2 · Upper round 1 · Match 1", "→ upper semi-final · Team
// Charlie drops to the lower bracket"), from the core's own formats.
import { build_format } from "@lanstage/tourney-core";
import { describe, expect, test } from "vitest";
import { bracketLate, bracketSpot, matchParts } from "../src/screen-bracket.js";
import type { RunMatch, RunView } from "../src/types.js";

/** A run of the core's format for `n` sides, with a match at each of the format's groups. */
function runOf(kind: "double_elimination" | "single_elimination", n: number, extra = false) {
  const format = build_format(
    kind === "double_elimination"
      ? { kind, best_of: 1, final_best_of: 1, reset: extra }
      : { kind, best_of: 1, final_best_of: 1, third_place: extra },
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
      round_side: "upper",
      round_place: 1,
      match_number: 1,
      advances_side: "upper",
      advances_place: "semi-final",
      drops_to_lower: true,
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
      round_side: "final",
      round_place: "final",
      match_number: null,
      advances_side: null,
      advances_place: null,
      drops_to_lower: false,
    });
  });

  // A screen words a spot in its own language from these parts (#1606), never from the English.
  test("the parts beside the English names: side, place, number, the onward spot, the drop", () => {
    const run = runOf("double_elimination", 8);
    expect(bracketSpot(run, "m2-1")).toMatchObject({ round_side: "upper", round_place: "semi-final", match_number: 2, advances_side: "upper", advances_place: "final", drops_to_lower: true }); // prettier-ignore
    expect(bracketSpot(run, "m2-2")).toMatchObject({ round_side: "lower", round_place: 1, match_number: 1, advances_side: "lower", advances_place: 2, drops_to_lower: false }); // prettier-ignore
    expect(bracketSpot(run, "m3-0")).toMatchObject({ round_side: "upper", round_place: "final", match_number: null, advances_side: "final", advances_place: "final" }); // prettier-ignore
    expect(bracketSpot(run, "m5-0")).toMatchObject({ round_side: "lower", round_place: "final", advances_side: "final", advances_place: "final" }); // prettier-ignore
    const reset = runOf("double_elimination", 8, true);
    expect(bracketSpot(reset, "m7-0")).toMatchObject({
      round_side: "final",
      round_place: "second",
    });
    const third = runOf("single_elimination", 8, true);
    expect(bracketSpot(third, "m1-2")).toMatchObject({ round_side: "single", round_place: 1, match_number: 3, advances_side: "single", advances_place: "semi-final" }); // prettier-ignore
    expect(bracketSpot(third, "m3-0")).toMatchObject({ round_side: "third", round_place: "final", advances_side: null }); // prettier-ignore
    expect(bracketSpot(third, "m4-0")).toMatchObject({
      round_side: "single",
      round_place: "final",
    });
  });

  test("a match's own parts for the screens' match lists; none for a match the format lacks", () => {
    const run = runOf("double_elimination", 8);
    expect(matchParts(run, "m2-1")).toEqual({ round_side: "upper", round_place: "semi-final", match_number: 2 }); // prettier-ignore
    expect(matchParts(run, "nope")).toEqual({ round_side: null, round_place: null, match_number: null }); // prettier-ignore
    expect(matchParts(null, "m2-1")).toEqual({ round_side: null, round_place: null, match_number: null }); // prettier-ignore
  });

  test("a heat's one match is a heat, never a bracket's final (#1606)", () => {
    const format = build_format({ kind: "heat", best_of: 1 }, 8);
    const run = { format, matches: [{ id: "h1", round: 1, group: 0 }] } as unknown as RunView;
    expect(matchParts(run, "h1")).toEqual({ round_side: "heat", round_place: null, match_number: null }); // prettier-ignore
    expect(matchParts(run, "nope")).toEqual({ round_side: null, round_place: null, match_number: null }); // prettier-ignore
    expect(bracketSpot(run, "h1")).toBeNull();
  });

  test("single elimination of 8: rounds by their distance to the final, nobody drops", () => {
    const run = runOf("single_elimination", 8);
    expect(bracketSpot(run, "m1-2")).toMatchObject({
      round_name: "Round 1",
      match_name: "Match 3",
      advances_to: "the semi-final",
      drops_to: null,
    });
    expect(bracketSpot(run, "m2-0")).toMatchObject({ round_name: "Semi-final", advances_to: "the final" }); // prettier-ignore
    expect(bracketSpot(run, "m3-0")).toMatchObject({ round_name: "Final", match_name: null, advances_to: null }); // prettier-ignore
  });

  test("single elimination of 8 with a third-place match: still single, nobody drops", () => {
    const run = runOf("single_elimination", 8, true);
    expect(bracketSpot(run, "m1-0")).toMatchObject({
      round_name: "Round 1",
      match_name: "Match 1",
      advances_to: "the semi-final",
      drops_to: null,
    });
    expect(bracketSpot(run, "m2-1")).toMatchObject({
      round_name: "Semi-final",
      match_name: "Match 2",
      advances_to: "the final",
      drops_to: null,
    });
    expect(bracketSpot(run, "m3-0")).toMatchObject({
      round_name: "Third place",
      match_name: null,
      advances_to: null,
      drops_to: null,
    });
    expect(bracketSpot(run, "m4-0")).toMatchObject({ round_name: "Final", match_name: null, advances_to: null }); // prettier-ignore
  });

  test("double elimination of 8 with a second final: the reset is the second final", () => {
    const run = runOf("double_elimination", 8, true);
    expect(bracketSpot(run, "m5-0")).toMatchObject({ round_name: "Lower final", advances_to: "the final" }); // prettier-ignore
    // The second final is played only when the lower side wins, so the grand final names no next match.
    expect(bracketSpot(run, "m6-0")).toMatchObject({
      round_name: "Grand final",
      advances_to: null,
    });
    expect(bracketSpot(run, "m7-0")).toMatchObject({
      round_name: "Second final",
      match_name: null,
      advances_to: null,
      drops_to: null,
    });
  });

  // Byes: a match of round 1 or 2 can feed the final, so the stage is the match's winner steps to
  // its bracket's last match, not its round's index.
  test("single elimination of 5 and 9: the bye-fed semi-final is the semi-final", () => {
    const five = runOf("single_elimination", 5);
    expect(bracketSpot(five, "m1-0")).toMatchObject({ round_name: "Round 1", match_name: "Match 1", advances_to: "the semi-final" }); // prettier-ignore
    expect(bracketSpot(five, "m1-1")).toMatchObject({ round_name: "Semi-final", match_name: "Match 2", advances_to: "the final" }); // prettier-ignore
    expect(bracketSpot(five, "m2-0")).toMatchObject({ round_name: "Semi-final", advances_to: "the final" }); // prettier-ignore
    expect(bracketSpot(five, "m3-0")).toMatchObject({ round_name: "Final", advances_to: null });
    const nine = runOf("single_elimination", 9);
    expect(bracketSpot(nine, "m1-1")).toMatchObject({ round_name: "Round 1", advances_to: "the semi-final" }); // prettier-ignore
    expect(bracketSpot(nine, "m2-0")).toMatchObject({ round_name: "Round 2", advances_to: "the semi-final" }); // prettier-ignore
    expect(bracketSpot(nine, "m2-1")).toMatchObject({ round_name: "Semi-final", advances_to: "the final" }); // prettier-ignore
    expect(bracketSpot(nine, "m3-0")).toMatchObject({ round_name: "Semi-final", advances_to: "the final" }); // prettier-ignore
    expect(bracketSpot(nine, "m4-0")).toMatchObject({ round_name: "Final" });
  });

  test("double elimination of 5 and 9: the bye-fed upper semi-final, the lower rounds unchanged", () => {
    const five = runOf("double_elimination", 5);
    expect(bracketSpot(five, "m1-0")).toMatchObject({ round_name: "Upper round 1", advances_to: "upper semi-final" }); // prettier-ignore
    expect(bracketSpot(five, "m1-1")).toMatchObject({ round_name: "Upper semi-final", advances_to: "upper final", drops_to: "the lower bracket" }); // prettier-ignore
    expect(bracketSpot(five, "m2-0")).toMatchObject({ round_name: "Upper semi-final", advances_to: "upper final" }); // prettier-ignore
    expect(bracketSpot(five, "m2-1")).toMatchObject({ round_name: "Lower round 1", advances_to: "lower round 2" }); // prettier-ignore
    expect(bracketSpot(five, "m3-1")).toMatchObject({ round_name: "Lower round 2", advances_to: "lower final" }); // prettier-ignore
    expect(bracketSpot(five, "m4-0")).toMatchObject({ round_name: "Lower final", advances_to: "the final" }); // prettier-ignore
    expect(bracketSpot(five, "m5-0")).toMatchObject({ round_name: "Grand final" });
    const nine = runOf("double_elimination", 9);
    expect(bracketSpot(nine, "m2-0")).toMatchObject({ round_name: "Upper round 2", advances_to: "upper semi-final" }); // prettier-ignore
    expect(bracketSpot(nine, "m2-1")).toMatchObject({ round_name: "Upper semi-final", advances_to: "upper final" }); // prettier-ignore
    expect(bracketSpot(nine, "m3-0")).toMatchObject({ round_name: "Upper semi-final", advances_to: "upper final" }); // prettier-ignore
    expect(bracketSpot(nine, "m4-0")).toMatchObject({ round_name: "Upper final", advances_to: "the final" }); // prettier-ignore
    expect(bracketSpot(nine, "m5-0")).toMatchObject({ round_name: "Lower round 4", advances_to: "lower final" }); // prettier-ignore
    expect(bracketSpot(nine, "m6-0")).toMatchObject({ round_name: "Lower final", advances_to: "the final" }); // prettier-ignore
  });

  test("no format, or a match it does not know: nothing named", () => {
    const run = runOf("double_elimination", 4);
    expect(bracketSpot(run, "nope")).toBeNull();
    expect(bracketSpot({ ...run, format: null }, "m1-0")).toBeNull();
    expect(bracketSpot(null, "m1-0")).toBeNull();
  });
});

// The reveal plays its whole run from the semi-finals of a match's own bracket on, and the short
// one before (decision q3 B): the format's total round count is not the measure.
describe("a bracket match before or from its semi-finals", () => {
  const late = (run: RunView, ids: string[]) => ids.map((id) => bracketLate(run, id));

  test("single elimination of 8 with a third-place match", () => {
    const run = runOf("single_elimination", 8, true);
    expect(late(run, ["m1-0", "m1-3", "m2-0", "m2-1", "m3-0", "m4-0"])).toEqual([false, false, true, true, true, true]); // prettier-ignore
  });

  test("double elimination of 8: upper semi-final and final, lower final, the grand final", () => {
    const run = runOf("double_elimination", 8);
    // Round 2 holds the upper semi-finals and lower round 1; round 3 the upper final and lower round 2.
    expect(late(run, ["m1-0", "m2-0", "m2-1", "m2-2", "m3-0", "m3-1", "m4-0", "m5-0", "m6-0"])).toEqual([false, true, true, false, true, false, false, true, true]); // prettier-ignore
  });

  test("double elimination of 8 with a second final", () => {
    const run = runOf("double_elimination", 8, true);
    expect(late(run, ["m1-0", "m2-0", "m2-3", "m4-0", "m5-0", "m6-0", "m7-0"])).toEqual([false, true, false, false, true, true, true]); // prettier-ignore
  });

  test.each([
    ["single elimination of 5", "single_elimination", 5, ["m1-0", "m1-1", "m2-0", "m3-0"], [false, true, true, true]],
    ["single elimination of 9", "single_elimination", 9, ["m1-1", "m2-0", "m2-1", "m3-0", "m4-0"], [false, false, true, true, true]],
    ["double elimination of 5", "double_elimination", 5, ["m1-0", "m1-1", "m2-0", "m2-1", "m3-1", "m4-0"], [false, true, true, false, false, true]],
    ["double elimination of 9", "double_elimination", 9, ["m2-0", "m2-1", "m3-0", "m4-0", "m5-0", "m6-0"], [false, true, true, true, false, true]],
  ] as const)("%s: a bye-fed semi-final plays the whole run", (_, kind, n, ids, want) => {
    expect(late(runOf(kind, n), [...ids])).toEqual(want);
  }); // prettier-ignore

  test("a match the format does not know: not decided here", () => {
    expect(bracketLate(runOf("single_elimination", 8), "nope")).toBeNull();
  });
});
