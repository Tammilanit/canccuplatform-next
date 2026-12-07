// The scoring sheet's merge of several screenshots (D27), its order, and the AI's suggestions
// with their grounds (D28), without a database; and E13's "first room pre-picked".
import { describe, expect, test } from "vitest";
import { buildSheet, mergeReads } from "../src/scoring-sheet.js";
import { suggestionsOf } from "../src/scoring-suggest.js";
import { entrant, read, screen, teams } from "./sheet-fixtures.js";

describe("several screenshots (D27)", () => {
  test("the most complete leads; another adds whom it lacks", () => {
    const early = screen(
      "s1",
      read([
        ["Nova", null, 1, { kills: 20 }],
        ["Pike", null, 2, {}],
      ]),
      {
        created_at: new Date("2026-10-29T18:00:00Z"),
      },
    );
    const full = screen(
      "s2",
      read([
        ["Nova", null, 1, { kills: 24 }],
        ["Kestrel", null, 2, {}],
        ["Juno", null, 3, {}],
      ]),
      { created_at: new Date("2026-10-29T18:05:00Z") },
    );
    const merged = mergeReads([early, full], null);
    expect(merged.leader).toBe("s2");
    expect(merged.players.map((p) => [p.name, p.stats.kills ?? null])).toEqual([
      ["Nova", 24],
      ["Kestrel", null],
      ["Juno", null],
      ["Pike", null],
    ]);
  });

  test("E13: the latest score is the latest in time, not the latest as text", () => {
    // As text "2026-10-29T9:…" sorts after "2026-10-29T18:…"; in time it is earlier.
    const a = screen("s1", read([["Nova", null, 1, {}]]), {
      created_at: new Date("2026-10-29T18:00:00Z"),
    });
    const b = screen("s2", read([["Pike", null, 1, {}]]), {
      created_at: new Date("2026-10-29T09:00:00Z"),
    });
    expect(mergeReads([b, a], null).leader).toBe("s1");
  });

  test("the crew may choose the leader; drafts and discarded ones never count", () => {
    const a = screen(
      "s1",
      read([
        ["Nova", null, 1, {}],
        ["Pike", null, 2, {}],
      ]),
    );
    const b = screen("s2", read([["Kestrel", null, 1, {}]]));
    const draft = screen(
      "s3",
      read([
        ["Juno", null, 1, {}],
        ["A", null, 2, {}],
        ["B", null, 3, {}],
      ]),
      {
        source: "player",
        state: "draft",
      },
    );
    const gone = screen(
      "s4",
      read([
        ["X", null, 1, {}],
        ["Y", null, 2, {}],
        ["Z", null, 3, {}],
      ]),
      {
        state: "discarded",
      },
    );
    const merged = mergeReads([a, b, draft, gone], "s2");
    expect(merged.leader).toBe("s2");
    expect(merged.players.map((p) => p.name)).toEqual(["Kestrel", "Nova", "Pike"]);
    expect(merged.used).toEqual(["s2", "s1"]);
  });

  test("two screenshots that disagree on a place mark the row", () => {
    const a = screen(
      "s1",
      read([
        ["Nova", null, 1, {}],
        ["Pike", null, 2, {}],
      ]),
    );
    const b = screen("s2", read([["Nova", null, 2, {}]]));
    const merged = mergeReads([a, b], null);
    expect(merged.players.find((p) => p.name === "Nova")?.conflict).toBe(true);
  });
});

describe("the order and the AI's suggestions", () => {
  test("E13: nothing is pre-picked: no read and no tap places nobody", () => {
    const sheet = buildSheet(teams({ kind: "placements" }));
    expect(sheet.order).toEqual([]);
    expect(sheet.order_from).toBe("none");
  });

  test("the read's places fill the order until the game master taps", () => {
    const input = teams({
      kind: "placements",
      screens: [
        screen("s1", {
          players: [],
          teams: [
            { name: "Team Bravo", score: 13, place: 1 },
            { name: "Team Alpha", score: 9, place: 2 },
          ],
        }),
      ],
    });
    expect(buildSheet(input)).toMatchObject({ order: ["tm_b", "tm_a"], order_from: "read" });
    input.decisions.placed = ["tm_a"];
    expect(buildSheet(input)).toMatchObject({ order: ["tm_a"], order_from: "crew" });
  });

  test("solo: players' places in the read order the sides", () => {
    const entrants = ["Nova", "Pike", "Juno"].map(entrant);
    const sheet = buildSheet({
      ...teams(),
      kind: "placements",
      sides: entrants.map((e) => ({
        side_id: e.id,
        team_id: null,
        name: e.name,
        entrant_ids: [e.id],
      })),
      entrants,
      screens: [
        screen(
          "s1",
          read([
            ["Juno", null, 1, {}],
            ["Nova", null, 2, {}],
            ["Pike", null, 3, {}],
          ]),
        ),
      ],
    });
    expect(sheet.order).toEqual(["en_Juno", "en_Nova", "en_Pike"]);
  });

  test("MVP, most deaths and dominating, each with its grounds", () => {
    const merged = mergeReads(
      [
        screen("s1", {
          players: [
            {
              name: "Nova",
              team: "Team Alpha",
              place: 1,
              stats: { kills: 24, deaths: 3 },
              unsure: false,
            },
            {
              name: "Pike",
              team: "Team Bravo",
              place: 2,
              stats: { kills: 9, deaths: 14 },
              unsure: false,
            },
          ],
          teams: [
            { name: "Team Alpha", score: 13, place: 1 },
            { name: "Team Bravo", score: 5, place: 2 },
          ],
        }),
      ],
      null,
    );
    expect(suggestionsOf(merged)).toEqual([
      { kind: "mvp", name: "Nova", grounds: "24 kills, the most in the match" },
      { kind: "most_deaths", name: "Pike", grounds: "14 deaths" },
      { kind: "dominating", name: "Team Alpha", grounds: "13 to 5" },
    ]);
  });

  test("no stats, no suggestions; a tie for the most names nobody", () => {
    const merged = mergeReads(
      [
        screen(
          "s1",
          read([
            ["Nova", null, 1, { kills: 5 }],
            ["Pike", null, 2, { kills: 5 }],
          ]),
        ),
      ],
      null,
    );
    expect(suggestionsOf(merged)).toEqual([]);
  });
});
