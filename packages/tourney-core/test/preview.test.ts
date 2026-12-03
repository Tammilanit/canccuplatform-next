// The bracket preview's numbers (docs/briefs/step-7-tournament/plan-bracket-preview.svg).
import { describe, expect, test } from "vitest";
import { build_format, fitting_formats } from "../src/index.js";

const game = { teams_per_match: { min: 2, max: 4 }, limit: 8 };
const brief = (p: ReturnType<typeof fitting_formats>) =>
  p.formats.map((f) => [f.template.kind, f.matches, f.rounds, f.byes]);

describe("fitting_formats", () => {
  test("20 sign-ups in teams of 5: 4 teams, three formats", () => {
    const p = fitting_formats(20, { ...game, team_size: 5, third_place: true });
    expect(p).toMatchObject({ teams: 4, left_over: 0, over_limit: false });
    expect(brief(p)).toEqual([
      ["single_elimination", 4, 3, 0],
      ["double_elimination", 6, 4, 0],
      ["heat", 1, 1, 0],
    ]);
  });

  test("teams of 4: 5 teams with one bye; no heat of 5 in a game of at most 4", () => {
    const p = fitting_formats(20, { ...game, team_size: 4 });
    expect(p).toMatchObject({ teams: 5, left_over: 0 });
    expect(brief(p)).toEqual([
      ["single_elimination", 4, 3, 1],
      ["double_elimination", 8, 5, 1],
    ]);
  });

  test("teams of 3: 6 teams and 2 left over", () => {
    expect(fitting_formats(20, { ...game, team_size: 3 })).toMatchObject({
      teams: 6,
      left_over: 2,
    });
  });

  test("teams of 2: 10 teams, over the limit of 8 but still listed", () => {
    const p = fitting_formats(20, { ...game, team_size: 2 });
    expect(p).toMatchObject({ teams: 10, over_limit: true });
    expect(p.formats.length).toBe(2);
  });

  test("the reset final counts as a round and a match that may be played", () => {
    const p = fitting_formats(4, { ...game, team_size: 1, reset: true });
    expect(brief(p)[1]).toEqual(["double_elimination", 7, 5, 0]);
  });

  test("every listed template builds the format it describes", () => {
    for (let players = 2; players <= 16; players++) {
      const p = fitting_formats(players, { teams_per_match: { min: 2, max: 8 }, team_size: 1 });
      for (const f of p.formats) {
        const format = build_format(f.template, p.teams);
        expect(format.rounds.length).toBe(f.rounds);
      }
    }
  });

  test("fewer than two teams fit nothing; a two-team game has no heat", () => {
    expect(fitting_formats(3, { ...game, team_size: 2 }).formats).toEqual([]);
    const duel = fitting_formats(6, { teams_per_match: { min: 2, max: 2 }, team_size: 1 });
    expect(duel.formats.map((f) => f.template.kind)).toEqual([
      "single_elimination",
      "double_elimination",
    ]);
  });
});
