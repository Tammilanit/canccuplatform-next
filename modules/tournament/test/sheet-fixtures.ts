/** The scoring sheet's test fixtures: two teams of two, a Lock roster, screenshots and their reads. */
import { buildSheet, emptyDecisions } from "../src/scoring-sheet.js";
import type { RosterRow, Screen, ScreenRead, SheetInput } from "../src/scoring-sheet.js";

export const person = (n: string) => ({ user_id: `u_${n}`, discord_user_id: null, name: n });
export const entrant = (n: string) => ({ id: `en_${n}`, ...person(n) });

export const screen = (id: string, r: ScreenRead | null, o: Partial<Screen> = {}): Screen => ({
  id,
  source: "crew",
  state: "saved",
  read: r,
  created_at: new Date("2026-10-29T18:00:00Z"),
  uploaded_by_name: "Mika",
  ...o,
});

export const read = (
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
export function teams(o: Partial<SheetInput> = {}): SheetInput {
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

export const lock = (present: string[], possible: string[] = []): RosterRow[] => [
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

export const rowOf = (sheet: ReturnType<typeof buildSheet>, name: string) => {
  const r = sheet.rows.find((x) => (x.person?.name ?? x.screen_name) === name);
  if (r === undefined) throw new Error(`no row ${name}`);
  return r;
};
