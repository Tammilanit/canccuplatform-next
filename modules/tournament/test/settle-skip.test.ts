// A row left out (skip) earns nothing at settlement, as the scoring preview shows it (#1143): only
// a person's played rows count, so one played on another bracket sheet keeps that sheet's points.
import { describe, expect, test } from "vitest";
import { entriesOf, sheetAwards } from "../src/settle.js";

const ann = { user_id: "u_ann", discord_user_id: null, name: "Ann" };
const bob = { user_id: "u_bob", discord_user_id: null, name: "Bob" };
const run = {
  placements: [
    { side_id: "e1", place: 1, team_id: null, entrant_ids: ["e1"], people: [ann] },
    { side_id: "e2", place: 2, team_id: null, entrant_ids: ["e2"], people: [bob] },
  ],
  teams: [],
} as never;
const row = (key: string, status: string, stats: Record<string, number>) => ({
  key,
  person: null,
  side_id: key.slice(2),
  side_name: "",
  sources: { registered: true, voice: false, screenshot: null },
  screen_name: null,
  game_stats: stats,
  state: "present",
  note: "",
  status,
  open: false,
});
const sheet = (...rows: ReturnType<typeof row>[]) =>
  ({ kind: "series", order: [], rows, awards: [] }) as never;

describe("entriesOf and left-out rows", () => {
  test("an entrant whose only row is left out gets no entry", () => {
    const entries = entriesOf(
      run,
      [sheet(row("e:e1", "played", {}), row("e:e2", "skip", {}))],
      false,
    );
    expect(entries.map((e) => e.person.name)).toEqual(["Ann"]);
  });

  test("in a bracket, a person left out of one sheet and played on another keeps the played one", () => {
    const entries = entriesOf(
      run,
      [
        sheet(row("e:e1", "played", { kills: 1 }), row("e:e2", "skip", { kills: 9 })),
        sheet(row("e:e1", "played", { kills: 2 }), row("e:e2", "played", { kills: 4 })),
      ],
      true,
    );
    const b = entries.find((e) => e.person.name === "Bob");
    expect(b).toMatchObject({ place: 2, no_show: false, game_stats: { kills: 4 } });
  });

  test("an award given on a sheet the person was left out of does not count", () => {
    const mvp = { key: "e:e2", award_id: null, name: "MVP", points: 3 };
    const skipped = { ...(sheet(row("e:e2", "skip", {})) as object), awards: [mvp] } as never;
    const entries = entriesOf(run, [skipped, sheet(row("e:e2", "played", {}))], true);
    expect(entries.find((e) => e.person.name === "Bob")?.awards).toEqual([]);
  });
});

describe("sheetAwards (a bracket match's reveal) and left-out rows", () => {
  test("an award given to a left-out row is not revealed, as settlement does not count it", () => {
    const mvp = { key: "e:e2", award_id: null, name: "MVP", points: 3 };
    const best = { key: "e:e1", award_id: null, name: "Best", points: 2 };
    const p = {
      ...(sheet(
        { ...row("e:e1", "played", {}), person: ann as never },
        { ...row("e:e2", "skip", {}), person: bob as never },
      ) as object),
      awards: [mvp, best],
    } as never;
    expect(sheetAwards(p)).toEqual([{ person: ann, id: "extra", name: "Best", points: 2 }]);
  });
});
