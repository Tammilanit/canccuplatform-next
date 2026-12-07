// The scoring sheet without a database (design section 7, D21, U10): three sources per person,
// "possible" and "suspicious" rows, and the legacy's own bugs (E13).
import { describe, expect, test } from "vitest";
import { buildSheet } from "../src/scoring-sheet.js";
import { lock, read, rowOf, screen, teams } from "./sheet-fixtures.js";

describe("the three sources", () => {
  test("all three agree: filled in as played, nothing open", () => {
    const sheet = buildSheet(
      teams({
        roster: lock(["Nova", "Pike", "Kestrel", "Juno"]),
        screens: [
          screen(
            "s1",
            read([
              ["Nova", null, 1, { kills: 24 }],
              ["Pike", null, 2, { kills: 9 }],
              ["Kestrel", null, 3, { kills: 19 }],
              ["Juno", null, 4, { kills: 17 }],
            ]),
          ),
        ],
      }),
    );
    expect(sheet.rows.map((r) => [r.person?.name, r.state, r.status, r.open])).toEqual([
      ["Nova", "agree", "played", false],
      ["Pike", "agree", "played", false],
      ["Kestrel", "agree", "played", false],
      ["Juno", "agree", "played", false],
    ]);
    expect(rowOf(sheet, "Nova").game_stats).toEqual({ kills: 24 });
    expect(rowOf(sheet, "Nova").sources).toEqual({
      registered: true,
      voice: true,
      screenshot: true,
    });
    expect(sheet.open).toBe(0);
  });

  test("not in voice but in the screenshot: took part, with a warning", () => {
    const sheet = buildSheet(
      teams({
        roster: lock(["Nova", "Kestrel", "Juno"]),
        screens: [
          screen(
            "s1",
            read([
              ["Nova", null, 1, {}],
              ["Pike", null, 2, {}],
              ["Kestrel", null, 3, {}],
              ["Juno", null, 4, {}],
            ]),
          ),
        ],
      }),
    );
    expect(rowOf(sheet, "Pike")).toMatchObject({ state: "warning", status: "played", open: false });
    expect(rowOf(sheet, "Pike").note).toMatch(/not in voice/i);
  });

  test("a missing source warns and does not count against anyone", () => {
    const sheet = buildSheet(teams());
    for (const r of sheet.rows) {
      expect(r).toMatchObject({ state: "warning", status: "played", open: false });
      expect(r.sources).toEqual({ registered: true, voice: null, screenshot: null });
    }
    expect(sheet.warnings).toEqual(["no_roster", "no_screenshot"]);
  });

  test("in voice, not in the screenshot: the game master decides", () => {
    const sheet = buildSheet(
      teams({
        roster: lock(["Nova", "Pike", "Kestrel", "Juno"]),
        screens: [
          screen(
            "s1",
            read([
              ["Nova", null, 1, {}],
              ["Pike", null, 2, {}],
              ["Kestrel", null, 3, {}],
            ]),
          ),
        ],
      }),
    );
    expect(rowOf(sheet, "Juno")).toMatchObject({ state: "crew_decides", status: null, open: true });
  });

  test("U10: registered, not in the lobby, not in the screenshots: a no-show suggested, set only by the game master", () => {
    const input = teams({
      roster: lock(["Nova", "Pike", "Kestrel"]),
      screens: [
        screen(
          "s1",
          read([
            ["Nova", null, 1, {}],
            ["Pike", null, 2, {}],
            ["Kestrel", null, 3, {}],
          ]),
        ),
      ],
    });
    expect(rowOf(buildSheet(input), "Juno")).toMatchObject({
      state: "no_show_suggested",
      status: null,
      open: true,
    });
    input.decisions.rows["e:en_Juno"] = { status: "no_show" };
    expect(rowOf(buildSheet(input), "Juno")).toMatchObject({ status: "no_show", open: false });
  });

  test("a possible row: in the lobby, not registered, scored only by the game master", () => {
    const input = teams({
      roster: lock(["Nova", "Pike", "Kestrel", "Juno"], ["Rook"]),
      screens: [
        screen(
          "s1",
          read([
            ["Nova", null, 1, {}],
            ["Rook", null, 2, { kills: 6 }],
          ]),
        ),
      ],
    });
    const rook = rowOf(buildSheet(input), "Rook");
    expect(rook).toMatchObject({
      key: "p:u_Rook",
      state: "possible",
      status: null,
      open: true,
      sources: { registered: false, voice: true, screenshot: true },
    });
    input.decisions.rows["p:u_Rook"] = { status: "played", side_id: "tm_b" };
    expect(rowOf(buildSheet(input), "Rook")).toMatchObject({
      status: "played",
      side_id: "tm_b",
      open: false,
    });
    input.decisions.rows["p:u_Rook"] = { status: "skip" };
    expect(rowOf(buildSheet(input), "Rook")).toMatchObject({ status: "skip", open: false });
  });
});

describe("suspicious rows are marked, never filled in silently", () => {
  test("the reader is unsure of a name", () => {
    const sheet = buildSheet(
      teams({
        roster: lock(["Nova", "Pike", "Kestrel", "Juno"]),
        screens: [
          screen(
            "s1",
            read([
              ["Nova", null, 1, {}],
              ["Pike", null, 2, {}],
              ["Kestrel", null, 3, {}],
              ["Juno", null, 4, {}, true],
            ]),
          ),
        ],
      }),
    );
    expect(rowOf(sheet, "Juno")).toMatchObject({ state: "suspicious", status: null, open: true });
    expect(rowOf(sheet, "Juno").note).toMatch(/not sure/i);
  });

  test("the screenshot shows the person on the other team", () => {
    const sheet = buildSheet(
      teams({
        screens: [
          screen(
            "s1",
            read([
              ["Nova", "Team Bravo", 1, {}],
              ["Pike", "Team Alpha", 2, {}],
            ]),
          ),
        ],
      }),
    );
    expect(rowOf(sheet, "Nova")).toMatchObject({ state: "suspicious", open: true });
    expect(rowOf(sheet, "Nova").note).toMatch(/other team/i);
    expect(rowOf(sheet, "Pike").state).not.toBe("suspicious");
  });

  test("a screenshot name nobody is linked to waits for a link or a skip", () => {
    const input = teams({
      screens: [screen("s1", read([["NOVA_x", null, 1, { kills: 24 }]]))],
    });
    const sheet = buildSheet(input);
    expect(rowOf(sheet, "NOVA_x")).toMatchObject({
      key: "s:nova_x",
      person: null,
      state: "suspicious",
      open: true,
    });
    // Nova is not in the screenshot (the name is not linked yet): the game master decides.
    expect(rowOf(sheet, "Nova").sources.screenshot).toBe(false);
    input.decisions.links.nova_x = "u_Nova";
    const linked = buildSheet(input);
    expect(linked.rows.some((r) => r.key === "s:nova_x")).toBe(false);
    expect(rowOf(linked, "Nova")).toMatchObject({
      screen_name: "NOVA_x",
      game_stats: { kills: 24 },
      sources: { screenshot: true },
    });
  });

  test("a remembered in-game name matches by itself", () => {
    const sheet = buildSheet(
      teams({
        names: new Map([["nova_x", "u_Nova"]]),
        screens: [screen("s1", read([["NOVA_x", null, 1, { kills: 24 }]]))],
      }),
    );
    expect(rowOf(sheet, "Nova")).toMatchObject({
      screen_name: "NOVA_x",
      sources: { screenshot: true },
    });
    expect(sheet.rows.some((r) => r.key === "s:nova_x")).toBe(false);
  });

  test("E13: two players with one name stay two people; their name on a screenshot matches neither", () => {
    const entrants = [
      { id: "en_1", user_id: "u_a", discord_user_id: null, name: "Nova" },
      { id: "en_2", user_id: "u_b", discord_user_id: null, name: "Nova" },
    ];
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
      registered: new Set(["u_a", "u_b"]),
      screens: [screen("s1", read([["Nova", null, 1, { kills: 3 }]]))],
    });
    const novas = sheet.rows.filter((r) => r.person?.name === "Nova");
    expect(novas.map((r) => r.person?.user_id)).toEqual(["u_a", "u_b"]);
    expect(novas.every((r) => r.sources.screenshot === false)).toBe(true);
    expect(rowOf(sheet, "Nova")).toBeDefined();
    expect(sheet.rows.find((r) => r.key === "s:nova")).toMatchObject({ state: "suspicious" });
  });
});
