/**
 * One place at a time keeps a box tied to another tournament (#1495, D9): the standings are one
 * source per tournament, so a rail leaderboard tied to B keeps its turn while the hero shows A's.
 */
import { describe, expect, it } from "vitest";
import { joinedShown, turnShown } from "../player/src/turns.js";
import type { Choice } from "../player/src/turns.js";
import type { Region, ScreenState } from "../player/src/state.js";

const board = (tournament: string) => ({
  widget: "leaderboard",
  dwell_seconds: 45,
  view: {
    title: `${tournament} standings`,
    tournament_id: tournament,
    rows: [{ rank: 1, name: "Ann", points: 3 }],
    qr: null,
    stale: false,
    empty: false,
  },
});
const wifi = {
  widget: "wifi",
  dwell_seconds: 45,
  view: { wifi: [{ ssid: "A", password: "b" }], qr: null, stale: false, empty: false },
};
const region = (id: string, role: string, widgets: unknown[]): Region =>
  ({
    id,
    role,
    area: { x: 0, y: 0, w: 1, h: 1 },
    layer: 0,
    rotation: "sequence",
    order: widgets.map((_, i) => i),
    cycle_started_at: "2026-03-14T18:00:00Z",
    idle: "none",
    idle_view: null,
    widgets,
    claim: null,
  }) as unknown as Region;
const state = { tenant: { time_zone: "UTC", name: "Demo" }, theme: { logo_url: null } } as unknown as ScreenState; // prettier-ignore
const now = Date.parse("2026-03-14T18:00:10Z");

/** The type the rail shows at its first turn while the hero shows tournament A's standings. */
function railShows(railBoard: ReturnType<typeof board>, heroClaim?: Choice): string | undefined {
  const hero = region("hero", "hero", [board("t_a")]);
  const rail = region("rail", "rail", [railBoard, wifi]);
  const choices: Choice[] = [heroClaim ?? turnShown(hero, 0, state, now) ?? null, turnShown(rail, 0, state, now) ?? null]; // prettier-ignore
  const shown = joinedShown([hero, rail], choices, state, now)[1];
  return typeof shown === "object" && shown !== null ? shown.type : undefined;
}

describe("the standings of two tournaments", () => {
  it("keeps the rail's standings of another tournament beside the hero's", () => {
    expect(railShows(board("t_b"))).toBe("leaderboard");
  });

  it("still skips the same tournament's standings to the next item", () => {
    expect(railShows(board("t_a"))).toBe("wifi");
  });

  it("skips any tournament's standings beside a Moments standings claim, which names none", () => {
    const view: Record<string, unknown> = { ...board("t_a").view };
    delete view.tournament_id;
    const claim: Choice = {
      key: "claim:mo_1",
      type: "leaderboard",
      template: null,
      dims: false,
      view,
    };
    expect(railShows(board("t_b"), claim)).toBe("wifi");
  });
});

// Moments' standings name no tournament (#1514): beside them, any tournament's standings repeat,
// whichever box picks first, so the two never show on one screen at once.
describe("Moments' standings in a box beside a tournament's", () => {
  const moments = (): Choice => {
    const view: Record<string, unknown> = { ...board("t_a").view };
    delete view.tournament_id;
    return { key: "claim:mo_1", type: "leaderboard", template: null, dims: false, view };
  };
  const sized = (r: Region, columns: number): Region => ({ ...r, area: { column: 1, row: 1, columns, rows: 1 } }); // prettier-ignore

  function shows(
    claimBox: number,
    turnBox: number,
    fixed = new Set<number>(),
    own: unknown[] = [wifi],
  ): (string | undefined)[] {
    const hero = sized(region("hero", "hero", [wifi]), 8);
    const a = sized(region("a", "rail", own), claimBox);
    const b = sized(region("b", "rail", [board("t_b"), wifi]), turnBox);
    const regions = [hero, a, b];
    const choices: Choice[] = [turnShown(hero, 0, state, now) ?? null, moments(), turnShown(b, 0, state, now) ?? null]; // prettier-ignore
    return joinedShown(regions, choices, state, now, fixed).map((c) =>
      typeof c === "object" && c !== null ? c.type : undefined,
    );
  }

  it("moves a smaller box's standings of a tournament on to its next item", () => {
    expect(shows(4, 2)).toEqual(["wifi", "leaderboard", "wifi"]);
  });

  it("moves them on when that box is the larger, as the claim cannot move", () => {
    expect(shows(2, 4)).toEqual(["wifi", "leaderboard", "wifi"]);
  });

  // A box still in its turn keeps it (placement.ts, keptTurn): the claim cannot take its place.
  it("shows the claim box's rotation while the other box is in its turn of a tournament's standings", () => {
    expect(shows(4, 2, new Set([2]))).toEqual(["wifi", "wifi", "leaderboard"]);
    expect(shows(2, 4, new Set([2]))).toEqual(["wifi", "wifi", "leaderboard"]);
    // A rotation of the pool's widgets is placed as any turn: another tournament's standings stay.
    expect(shows(4, 2, new Set([2]), [board("t_c"), wifi])).toEqual(["wifi", "leaderboard", "leaderboard"]); // prettier-ignore
  });
});
