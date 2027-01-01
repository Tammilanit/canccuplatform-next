/**
 * The state function of Finals on the screens (#1730): every state, the clock's rules, and every
 * format's every round as the bot's read answers it (fixtures/finals-formats.json, generated from
 * the bot's own view over its made-up seasons).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHAMPIONS_MS, QUIET_MS, finalsChangeAt, finalsModel } from "../src/compose/finals.js";
import type { FinalsModel, FinalsRead, TeamMark } from "../src/compose/finals.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("fixtures/finals-formats.json", import.meta.url), "utf8"),
) as { formats: Record<string, FinalsRead[]>; stages: Record<string, FinalsRead> };

const NOW = Date.parse("2027-01-02T18:00:00Z");
const ago = (h: number): string => new Date(NOW - h * 3600_000).toISOString();

/** A stage or a format's step as the internal read answers it, news `hours` ago. */
function read(
  base: FinalsRead,
  patch: Partial<FinalsRead["season"]> = {},
  hours = 0.5,
): FinalsRead {
  const copy = structuredClone(base);
  copy.season = { ...copy.season, ...patch };
  if (copy.season.state === "finished") copy.season.finished_at = ago(hours);
  return { ...copy, last_activity_at: ago(hours) };
}

const signup = (signed_up: number, capacity = 24): FinalsRead =>
  read(FIXTURE.stages.signup as FinalsRead, { signed_up, capacity });

const marks = (m: FinalsModel | null): Record<string, TeamMark>[] =>
  (m?.matches ?? []).map((x) => Object.fromEntries(x.teams.map((t) => [t.name, t.mark])));

describe("finalsModel: the states", () => {
  it.each([
    ["sign-up open", signup(17), "signup", 7],
    ["full", signup(24), "full", 0],
    ["full, then one leaves", signup(23), "signup", 1],
    ["capacity shrunk below the signed up", signup(24, 18), "full", 0],
    ["more than the places, as reserves", signup(30), "full", 0],
  ])("%s", (_, r, state, left) => {
    const m = finalsModel(r, NOW);
    expect(m?.state).toBe(state);
    expect(m?.places?.left).toBe(left);
  });

  it("an open sign-up never goes by time: open for three days", () => {
    const r = read(FIXTURE.stages.signup as FinalsRead, { signed_up: 10 }, 72);
    expect(finalsModel(r, NOW)?.state).toBe("signup");
    expect(finalsChangeAt(r, NOW)).toBeNull();
  });

  it("a season being played stays 23 h without news and goes at 24, back at any news", () => {
    const r = read(FIXTURE.stages.live3 as FinalsRead, {}, 23);
    expect(finalsModel(r, NOW)?.state).toBe("round");
    expect(finalsChangeAt(r, NOW)).toBe(NOW - 23 * 3600_000 + QUIET_MS);
    expect(finalsModel(read(FIXTURE.stages.live3 as FinalsRead, {}, 25), NOW)).toBeNull();
    expect(finalsModel(read(FIXTURE.stages.live3 as FinalsRead, {}, 0), NOW)?.state).toBe("round");
  });

  it("a new season started 1 h ago shows though the event's last news is 25 h old", () => {
    // The bot keeps last_activity_at per event: an earlier season's last result must not hide it.
    const r = read(FIXTURE.stages.start as FinalsRead, { started_at: ago(1) }, 25);
    expect(finalsModel(r, NOW)?.state).toBe("round");
    expect(finalsChangeAt(r, NOW)).toBe(NOW - 3600_000 + QUIET_MS);
  });

  it("the champions show 11 h after the end and are gone at 13", () => {
    const r = read(FIXTURE.stages.done as FinalsRead, {}, 11);
    const m = finalsModel(r, NOW);
    expect(m?.state).toBe("champions");
    expect(m?.champions?.team.name).toBe("Team 7");
    expect(m?.champions?.players).toEqual(["Routa", "Karhu", "Majava"]);
    expect(finalsChangeAt(r, NOW)).toBe(NOW - 11 * 3600_000 + CHAMPIONS_MS);
    expect(finalsModel(read(FIXTURE.stages.done as FinalsRead, {}, 13), NOW)).toBeNull();
  });

  it("a new season while old champions show: its sign-up replaces them", () => {
    expect(finalsModel(read(FIXTURE.stages.done as FinalsRead, {}, 1), NOW)?.state).toBe(
      "champions",
    );
    expect(finalsModel(signup(3), NOW)?.state).toBe("signup");
  });

  it("nothing for no read, a cancelled season or an unknown state", () => {
    expect(finalsModel(null, NOW)).toBeNull();
    expect(finalsModel(read(FIXTURE.stages.live3 as FinalsRead, { state: "cancelled" }), NOW)).toBeNull(); // prettier-ignore
    expect(finalsModel(read(FIXTURE.stages.live3 as FinalsRead, { state: "paused" }), NOW)).toBeNull(); // prettier-ignore
  });

  it("the final is its own state; the semi-final is a round of kind semi", () => {
    const final = finalsModel(read(FIXTURE.stages.live5 as FinalsRead), NOW);
    expect(final?.state).toBe("final");
    expect(final?.round?.kind).toBe("final");
    const eight = FIXTURE.formats.eight as FinalsRead[];
    const semi = finalsModel(read(eight[4] as FinalsRead), NOW);
    expect([semi?.state, semi?.round?.kind, semi?.round?.name]).toEqual(["round", "semi", "Semifinal"]); // prettier-ignore
  });
});

describe("finalsModel: every format's every round", () => {
  const cases = Object.entries(FIXTURE.formats).flatMap(([fmt, steps]) =>
    steps.map((step, i) => [fmt, i, step] as const),
  );
  it.each(cases)("%s after %i decided games", (_fmt, _i, step) => {
    const m = finalsModel(read(step), NOW);
    if (step.season.state === "finished") {
      expect(m?.state).toBe("champions");
      expect(m?.champions?.team.name).toBe(step.champions?.name);
      return;
    }
    const live = step.rounds.find((r) => r.round === step.live_round);
    expect(m?.round?.number).toBe(step.live_round);
    expect(m?.state).toBe(live?.round === Math.max(...step.rounds.map((r) => r.round)) ? "final" : "round"); // prettier-ignore
    // Every team of the round on now is drawn, each spelled out, none twice in one match.
    const ids = new Set(live?.matches.flatMap((x) => x.teams));
    const names = new Set((m?.matches ?? []).flatMap((x) => x.teams.map((t) => t.name)));
    expect(names).toEqual(new Set([...ids].map((id) => `Team ${id}`)));
    // The road: sign-up done, every round before done, this one now, the rest later.
    expect(m?.road?.map((s) => s.step)).toEqual([
      "done",
      ...step.rounds.map((r) => (r.round < (step.live_round ?? 0) ? "done" : r.round === step.live_round ? "now" : "later")), // prettier-ignore
    ]);
    // An open match plays; nobody of an open match is marked.
    for (const x of m?.matches ?? []) if (x.open && !x.series) expect(new Set(x.teams.map((t) => t.mark))).toEqual(new Set(["play"])); // prettier-ignore
  });
});

describe("finalsModel: gold, white and grey by the match's targets", () => {
  const eight = FIXTURE.formats.eight as FinalsRead[];
  it("eight: round 1's losers play again (white), round 2's losers are out (grey)", () => {
    // After both round 1 games (the app made round 2), round 1 is not on any more: read it at its end.
    const r1 = finalsModel(read(eight[1] as FinalsRead), NOW);
    expect(marks(r1)[0]).toEqual({ "Team 1": "through", "Team 2": "again", "Team 3": "again", "Team 4": "again" }); // prettier-ignore
    const r2 = finalsModel(read(eight[3] as FinalsRead), NOW);
    expect(marks(r2)[0]).toEqual({ "Team 2": "through", "Team 6": "out", "Team 3": "out" });
    // Round 2's first result: the two round 1 winners and it are through to the semi-final.
    expect(r2?.through).toEqual([
      { name: "Semifinal", teams: ["1", "5", "2"].map((id) => ({ name: `Team ${id}`, bare: false, mark: "through", won: false })) }, // prettier-ignore
    ]);
  });

  it("twelve's round 3: the first through, second and third play again, the fourth out", () => {
    const twelve = FIXTURE.formats.twelve as FinalsRead[];
    const m = finalsModel(read(twelve[6] as FinalsRead), NOW);
    expect(m?.round?.number).toBe(3);
    expect(marks(m)[0]).toEqual({ "Team 1": "through", "Team 5": "again", "Team 9": "again", "Team 3": "out" }); // prettier-ignore
  });

  it("threeqc's series: nobody gold before it is decided, each team's wins shown", () => {
    const three = FIXTURE.formats.threeqc as FinalsRead[];
    for (const step of three.slice(1, 3)) {
      const m = finalsModel(read(step), NOW);
      expect(m?.matches?.[0]?.series).toBe(true);
      expect(m?.matches?.[0]?.teams.every((t) => t.mark === "play")).toBe(true);
    }
    const two = finalsModel(read(three[2] as FinalsRead), NOW);
    expect(two?.matches?.[0]?.teams.map((t) => [t.name, t.wins])).toEqual([["Team 1", 1], ["Team 2", 1], ["Team 3", 0]]); // prettier-ignore
  });

  it("a result that lists only the winner still marks the rest by the targets", () => {
    const m = finalsModel(read(FIXTURE.stages.live3 as FinalsRead), NOW);
    expect(marks(m)).toEqual([{ "Team 3": "through", "Team 2": "out", "Team 5": "out" }, { "Team 6": "play", "Team 4": "play", "Team 8": "play" }]); // prettier-ignore
    expect(m?.matches?.map((x) => [x.number, x.open])).toEqual([
      [3, false],
      [4, true],
    ]);
    expect(m?.through?.[0]?.teams.map((t) => t.name)).toEqual(["Team 1", "Team 7", "Team 3"]);
  });

  it("a bare number from the app is kept as the id, for the view to say Team N", () => {
    const r = read(FIXTURE.stages.live3 as FinalsRead);
    r.teams = r.teams.map((t) => ({ ...t, name: t.id }));
    const team = finalsModel(r, NOW)?.matches?.[0]?.teams[0];
    expect(team).toMatchObject({ name: "3", bare: true });
  });
});
