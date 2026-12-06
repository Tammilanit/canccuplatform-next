// The set-up page's format cards (plan-bracket-preview): the size block and the split in words.
import { expect, describe, test } from "vitest";
import { sizeBlock, splitLine } from "../src/pages/setup-format.js";
import type { Preview } from "../src/pages/setup-format.js";

describe("the format cards (plan-bracket-preview)", () => {
  const preview: Preview = {
    players: 20,
    sizes: [
      {
        team_size: 5,
        teams: 4,
        left_over: 0,
        over_limit: false,
        formats: [
          {
            template: { kind: "single_elimination" },
            matches: 4,
            rounds: 2,
            byes: 0,
            estimated_minutes: 110,
          },
          {
            template: { kind: "double_elimination" },
            matches: 6,
            rounds: 4,
            byes: 0,
            estimated_minutes: 180,
          },
        ],
      },
      {
        team_size: 4,
        teams: 5,
        left_over: 0,
        over_limit: false,
        formats: [
          {
            template: { kind: "single_elimination" },
            matches: 4,
            rounds: 3,
            byes: 3,
            estimated_minutes: 140,
          },
        ],
      },
      { team_size: 3, teams: 6, left_over: 2, over_limit: false, formats: [] },
      { team_size: 2, teams: 10, left_over: 0, over_limit: true, formats: [] },
      { team_size: 1, teams: 1, left_over: 0, over_limit: false, formats: [] },
    ],
  };

  test("each size's split in words, the quickest and the longer format tagged", () => {
    expect(preview.sizes.map(splitLine)).toEqual([
      "4 teams",
      "5 teams, 3 byes",
      "6 teams, 2 left over",
      "10 teams: over the limit of 8",
      "1 player",
    ]);
    const html = sizeBlock(5, "single_elimination", preview).toString();
    expect(html).toContain("Quickest");
    expect(html).toContain("Longer");
    expect(html).toContain("about 1 h 50 min");
    expect(html).toContain('name="template_5"');
    expect(html).toMatch(/Chosen/);
  });

  test("a size with no format says why, not a bare count", () => {
    const html = sizeBlock(5, null, preview).toString();
    expect(html).toContain("A bracket holds 8 teams at most");
    expect(html).toContain("Needs at least 2 teams");
    expect(html).toContain("No bracket: one match");
  });
});
