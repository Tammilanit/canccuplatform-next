// The scoring sheet without a database (design section 7, D21, D26–D28, U10): three sources per
// person, "possible" and "suspicious" rows, the merge of several screenshots, the AI's
// suggestions with their grounds, and the legacy's own bugs (E13).
import { describe, expect, test } from "vitest";
import { buildSheet, emptyDecisions, mergeReads, suggestionsOf } from "../src/scoring-sheet.js";
import type { RosterRow, Screen, ScreenRead, SheetInput } from "../src/scoring-sheet.js";

const person = (n: string) => ({ user_id: `u_${n}`, discord_user_id: null, name: n });
const entrant = (n: string) => ({ id: `en_${n}`, ...person(n) });

const screen = (id: string, r: ScreenRead | null, o: Partial<Screen> = {}): Screen => ({
  id,
  source: "crew",
  state: "saved",
  read: r,
  created_at: new Date("2026-10-29T18:00:00Z"),
  uploaded_by_name: "Mika",
  ...o,
});

const read = (
  rows: [string, string | null, number | null, Record<string, number>, boolean?][],
): ScreenRead => ({
  players: rows.map(([name, team, place, stats, unsure]) => ({
    name,
    team,
    place,
    stats,
    unsure: unsure ?? false,
  })),
  teams: [],
});

/** Two teams of two: Alpha (Nova, Pike), Bravo (Kestrel, Juno). */
function teams(o: Partial<SheetInput> = {}): SheetInput {
  const entrants = ["Nova", "Pike", "Kestrel", "Juno"].map(entrant);
  return {
    kind: "series",
    sides: [
      { side_id: "tm_a", team_id: "tm_a", name: "Team Alpha", entrant_ids: ["en_Nova", "en_Pike"] },
      {
        side_id: "tm_b",
        team_id: "tm_b",
        name: "Team Bravo",
        entrant_ids: ["en_Kestrel", "en_Juno"],
      },
    ],
    entrants,
    registered: new Set(entrants.map((e) => e.user_id)),
    roster: null,
    screens: [],
    names: new Map(),
    decisions: emptyDecisions(),
    ...o,
  };
}

const lock = (present: string[], possible: string[] = []): RosterRow[] => [
  ...["Nova", "Pike", "Kestrel", "Juno"].map((n) => ({
    entrant_id: `en_${n}`,
    person: person(n),
    status: present.includes(n) ? ("present" as const) : ("missing" as const),
    room_key: "lobby",
    dwell_seconds: present.includes(n) ? 900 : 0,
  })),
  ...possible.map((n) => ({
    entrant_id: null,
    person: { user_id: `u_${n}`, discord_user_id: null, name: n },
    status: "possible" as const,
    room_key: "lobby",
    dwell_seconds: 800,
  })),
];

const rowOf = (sheet: ReturnType<typeof buildSheet>, name: string) => {
  const r = sheet.rows.find((x) => (x.person?.name ?? x.screen_name) === name);
  if (r === undefined) throw new Error(`no row ${name}`);
  return r;
};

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
