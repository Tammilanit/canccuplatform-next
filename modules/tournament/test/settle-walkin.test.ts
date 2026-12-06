// A walk-in scored in several published sheets (bracket rounds) is one entry: every sheet's
// awards and game stats count toward the season points.
import { describe, expect, test } from "vitest";
import { entriesOf } from "../src/settle.js";

const person = { user_id: "u_w", discord_user_id: null, name: "Walk In" };
const row = (stats: Record<string, number>) => ({
  key: "p:u_w",
  person,
  side_id: null,
  side_name: "Walk In",
  sources: { registered: false, voice: true, screenshot: null },
  screen_name: null,
  game_stats: stats,
  state: "possible",
  note: "",
  status: "played",
  open: false,
});
const sheet = (stats: Record<string, number>, awards: unknown[]) =>
  ({ kind: "series", order: [], rows: [row(stats)], awards }) as never;

describe("entriesOf", () => {
  test("a walk-in scored in two sheets keeps the award and stats of the second", () => {
    const mvp = { key: "p:u_w", award_id: null, name: "MVP", points: 1 };
    const entries = entriesOf(
      { placements: [], teams: [] } as never,
      [sheet({ kills: 3 }, []), sheet({ kills: 4 }, [mvp])],
      true,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]?.awards.reduce((n, a) => n + a.points, 0)).toBe(1);
    expect(entries[0]?.game_stats).toEqual({ kills: 7 });
  });
});
