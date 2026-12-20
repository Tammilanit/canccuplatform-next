// Brackets and results through the core (design section 6): rounds of simultaneous matches with
// their own steps, "Next round" filled from the results, best of N, seeding (D13), the frozen
// format and seeds (D18), the caller's limit, and the run's final placements.
import { build_format } from "@lanstage/tourney-core";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  createRun,
  errorCode,
  freshDatabase,
  players,
  runOf,
  world,
  type RunJson,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const post = (path: string, body: unknown = {}) =>
  w.call("mika", "POST", `/api/matches/runs/${path}`, body);
const byUser = (run: RunJson, user: string) =>
  run.entrants.find((e) => e.user_id === user)?.id ?? "";
const nameOf = (run: RunJson, id: string) => run.entrants.find((e) => e.id === id)?.name;

/** Plays every open match of the run: the side holding the lower-numbered player wins each game. */
async function playRound(run: RunJson, limit = Infinity): Promise<RunJson> {
  let now = run;
  for (const m of run.matches.filter((x) => x.state !== "scored").slice(0, limit)) {
    const num = (side: string) => Number(nameOf(run, side)?.replace("Player ", "") ?? 99);
    const sides = m.sides.map((s) => s.side_id).sort((a, b) => num(a) - num(b));
    for (const s of ["announce", "start"]) {
      if (m.steps.find((x) => x.step === s)?.state === "pending")
        await post(`${run.id}/matches/${m.id}/steps/${s}`);
    }
    await post(`${run.id}/matches/${m.id}/steps/start_scoring`);
    for (let g = 0; g < 5; g++) {
      const r = await post(`${run.id}/matches/${m.id}/games`, { result: [sides[0]] });
      if (r.statusCode !== 200) break;
      now = runOf(r);
      if (now.matches.find((x) => x.id === m.id)?.winner !== null) break;
    }
    now = runOf(await post(`${run.id}/matches/${m.id}/steps/score_ready`));
  }
  return now;
}

describe.skipIf(!DATABASE_URL)("brackets and results", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
  });

  test("single elimination of 4: round 1 at Lock, Next round from the results, placements", async () => {
    const run = await createRun(w, {
      mode: "team_best_of_n",
      template: "single_elimination",
      entrants: players(4),
    });
    await post(`${run.id}/seeding`, {
      side_ids: ["u_p1", "u_p2", "u_p3", "u_p4"].map((u) => byUser(run, u)),
    });
    let r = runOf(await post(`${run.id}/steps/lock_and_start`));
    expect(r.format).toEqual(
      JSON.parse(
        JSON.stringify(
          build_format(
            { kind: "single_elimination", best_of: 1, final_best_of: 1, third_place: false },
            4,
          ),
        ),
      ),
    );
    expect(r.rounds).toEqual([
      {
        number: 1,
        seed: r.seed,
        opened_at: expect.any(String) as string,
        match_ids: r.matches.map((m) => m.id),
      },
    ]);
    expect(r.matches.map((m) => [m.label, m.state])).toEqual([
      ["Round 1 · 1", "playing"],
      ["Round 1 · 2", "playing"],
    ]);
    // Round 1 was announced and started with the run.
    expect(r.matches[0]?.steps.map((s) => s.state)).toEqual(["done", "done", "pending", "pending"]);
    expect(r.next_round_open).toBe(false);
    expect(errorCode(await post(`${r.id}/rounds`))).toBe("round_not_scored");

    r = await playRound(r, 1);
    expect(r.next_round_open).toBe(false);
    expect(errorCode(await post(`${r.id}/rounds`))).toBe("round_not_scored");
    r = await playRound(r);
    expect(r.next_round_open).toBe(true);
    expect(errorCode(await post(`${r.id}/steps/score_ready`))).toBe("not_decided");
    r = runOf(await post(`${r.id}/rounds`));
    const final = r.matches.find((m) => m.round === 2);
    expect(final?.label).toBe("Final");
    expect(final?.sides.map((s) => nameOf(r, s.side_id))).toEqual(["Player 1", "Player 2"]);
    expect(final?.state).toBe("waiting");
    expect(r.rounds[1]?.seed).toMatch(/^\d+$/);

    r = await playRound(r);
    expect(r.next_round_open).toBe(false);
    expect(errorCode(await post(`${r.id}/rounds`))).toBe("no_next_round");
    r = runOf(await post(`${r.id}/steps/score_ready`));
    expect(r.state).toBe("done");
    expect(r.placements?.map((p) => [nameOf(r, p.side_id), p.place])).toEqual([
      ["Player 1", 1],
      ["Player 2", 2],
      // Without a third-place match both semi-final losers share the third band.
      ["Player 3", 3],
      ["Player 4", 3],
    ]);
    const types = w.events().map((e) => e.type);
    expect(types.filter((t) => t === "matches.round.opened")).toHaveLength(2);
    expect(types.filter((t) => t === "matches.match.scored")).toHaveLength(3);
    expect(types.at(-1)).toBe("matches.run.step_taken");
    expect(types).toContain("matches.run.settled");
  });

  test("double elimination of 4 teams of 2: the losers' bracket, played to its champion", async () => {
    const run = await createRun(w, {
      mode: "team_best_of_n",
      team_size: 2,
      template: "double_elimination",
      entrants: players(8),
    });
    await post(`${run.id}/teams/build`, { how: "random" });
    for (const s of ["make_teams", "announce"]) await post(`${run.id}/steps/${s}`);
    let r = runOf(await post(`${run.id}/steps/lock_and_start`));
    // A team is named for its lower-numbered player, so the play-through has a clear order.
    r = { ...r, entrants: r.entrants };
    const teamName = (side: string) => {
      const t = r.teams.find((x) => x.id === side);
      return Math.min(
        ...(t?.members ?? []).map((m) => Number(nameOf(r, m.entrant_id)?.replace("Player ", ""))),
      );
    };
    for (let round = 0; round < 6 && r.state === "locked"; round++) {
      for (const m of r.matches.filter((x) => x.state !== "scored")) {
        const best = [...m.sides].sort((a, b) => teamName(a.side_id) - teamName(b.side_id))[0]
          ?.side_id;
        for (const s of ["announce", "start", "start_scoring"]) {
          if (m.steps.find((x) => x.step === s)?.state === "pending")
            await post(`${r.id}/matches/${m.id}/steps/${s}`);
        }
        await post(`${r.id}/matches/${m.id}/games`, { result: [best] });
        r = runOf(await post(`${r.id}/matches/${m.id}/steps/score_ready`));
      }
      if (r.next_round_open) r = runOf(await post(`${r.id}/rounds`));
      else break;
    }
    expect(r.matches).toHaveLength(6);
    r = runOf(await post(`${r.id}/steps/score_ready`));
    expect(r.placements?.filter((p) => p.place === 1)).toHaveLength(1);
    expect(r.placements?.find((p) => p.place === 1)?.entrant_ids).toContain(byUser(r, "u_p1"));
  });

  test("best of 3: a match needs two wins, and takes no game once decided", async () => {
    const run = await createRun(w, { mode: "team_best_of_n", best_of: 3, entrants: players(2) });
    const r = runOf(await post(`${run.id}/steps/lock_and_start`));
    const m = r.matches[0];
    const [a, b] = m?.sides.map((s) => s.side_id) ?? [];
    const path = `${run.id}/matches/${m?.id ?? ""}/games`;
    expect(runOf(await post(path, { result: [a] })).matches[0]?.winner).toBeNull();
    expect(errorCode(await post(path, { result: [a, a] }))).toBe("invalid_request");
    expect(errorCode(await post(path, { result: ["someone"] }))).toBe("invalid_request");
    expect(runOf(await post(path, { result: [b] })).matches[0]?.winner).toBeNull();
    expect(runOf(await post(path, { result: [b] })).matches[0]?.winner).toBe(b);
    expect(errorCode(await post(path, { result: [a] }))).toBe("match_decided");
    // "Edit any result" before Score ready: the first game goes to b too.
    const edited = runOf(
      await w.call("mika", "PUT", `/api/matches/runs/${path}/1`, { result: [b] }),
    );
    expect(edited.matches[0]?.winner).toBe(b);
  });

  test("Lock drops a stored seeding that names an entrant who left", async () => {
    const run = await createRun(w, {
      mode: "team_best_of_n",
      template: "single_elimination",
      entrants: players(4),
    });
    await post(`${run.id}/seeding`, {
      side_ids: ["u_p1", "u_p2", "u_p3", "u_p4"].map((u) => byUser(run, u)),
    });
    await w.internal("PUT", `/internal/matches/runs/${run.id}/entrants`, {
      entrants: [...players(3), ...players(1, 9)],
    });
    const r = runOf(await post(`${run.id}/steps/lock_and_start`));
    const present = new Set(r.entrants.map((e) => e.id));
    const drawn = r.matches.flatMap((m) => m.sides.map((s) => s.side_id));
    expect(drawn).toHaveLength(4);
    expect(drawn.every((id) => present.has(id))).toBe(true);
    expect(new Set(drawn).size).toBe(4);
  });

  test("seeding from earlier results in the same game, else random; the crew may reorder", async () => {
    const first = await createRun(w, { entrants: players(3) });
    const r1 = runOf(await post(`${first.id}/steps/lock_and_start`));
    const order = ["u_p3", "u_p1", "u_p2"].map((u) => byUser(r1, u));
    await post(`${first.id}/matches/${r1.matches[0]?.id ?? ""}/games`, { result: order });
    await post(`${first.id}/steps/start_scoring`);
    await post(`${first.id}/steps/score_ready`);
    w.now = new Date(w.now.getTime() + 3600_000);

    const run = await createRun(w, { template: "single_elimination", entrants: players(4) });
    const r = runOf(await post(`${run.id}/steps/lock_and_start`));
    // p3 won, p1 second, p2 last; p4 is new and counts as the average.
    expect(r.seeding?.slice(0, 1).map((id) => nameOf(r, id))).toEqual(["Player 3"]);
    expect(r.seeding?.at(-1)).toBe(byUser(r, "u_p2"));

    const crew = await createRun(w, { template: "single_elimination", entrants: players(4) });
    const mine = ["u_p4", "u_p3", "u_p2", "u_p1"].map((u) => byUser(crew, u));
    expect(errorCode(await post(`${crew.id}/seeding`, { side_ids: mine.slice(1) }))).toBe(
      "invalid_request",
    );
    await post(`${crew.id}/seeding`, { side_ids: mine });
    expect(runOf(await post(`${crew.id}/steps/lock_and_start`)).seeding).toEqual(mine);
  });

  test("at most the caller's limit of sides; a format that cannot be built is refused", async () => {
    const run = await createRun(w, { team_limit: 4, entrants: players(5) });
    expect(errorCode(await post(`${run.id}/steps/lock_and_start`))).toBe("over_limit");
    const two = await createRun(w, { template: "double_elimination", entrants: players(2) });
    expect(errorCode(await post(`${two.id}/steps/lock_and_start`))).toBe("bad_format");
  });

  test("one heat of 3: the whole finishing order, each its place", async () => {
    const run = await createRun(w, { entrants: players(3) });
    const r = runOf(await post(`${run.id}/steps/lock_and_start`));
    const order = ["u_p2", "u_p3", "u_p1"].map((u) => byUser(r, u));
    await post(`${run.id}/matches/${r.matches[0]?.id ?? ""}/games`, { result: order });
    await post(`${run.id}/steps/start_scoring`);
    const done = runOf(await post(`${run.id}/steps/score_ready`));
    expect(done.placements?.map((p) => [nameOf(done, p.side_id), p.place])).toEqual(
      expect.arrayContaining([
        ["Player 2", 1],
        ["Player 3", 2],
        ["Player 1", 3],
      ]),
    );
  });

  test("solo over several rounds: places summed, ties share the place", async () => {
    const run = await createRun(w, { mode: "solo_rounds", rounds: 2, entrants: players(3) });
    const r = runOf(await post(`${run.id}/steps/lock_and_start`));
    const [p1, p2, p3] = ["u_p1", "u_p2", "u_p3"].map((u) => byUser(r, u));
    const path = `${run.id}/matches/${r.matches[0]?.id ?? ""}/games`;
    await post(path, { result: [p1, p2, p3] });
    await post(path, { result: [p2, p1, p3] });
    expect(errorCode(await post(path, { result: [p3, p2, p1] }))).toBe("match_decided");
    await post(`${run.id}/steps/start_scoring`);
    const done = runOf(await post(`${run.id}/steps/score_ready`));
    const places = done.placements?.map((p) => [nameOf(done, p.side_id), p.place]);
    expect(places?.sort((a, b) => String(a[0]).localeCompare(String(b[0])))).toEqual([
      ["Player 1", 1],
      ["Player 2", 1],
      ["Player 3", 3],
    ]);
  });

  test("each bracket match may have its own runner", async () => {
    const run = await createRun(w, { template: "single_elimination", entrants: players(4) });
    await post(`${run.id}/runner`);
    const r = runOf(await post(`${run.id}/steps/lock_and_start`));
    const m = r.matches[1]?.id ?? "";
    const sanna = await w.call(
      "sanna",
      "POST",
      `/api/matches/runs/${run.id}/matches/${m}/runner`,
      {},
    );
    expect(sanna.statusCode).toBe(200);
    const steps = (who: string) =>
      w.call(who, "POST", `/api/matches/runs/${run.id}/matches/${m}/steps/start_scoring`, {});
    expect(errorCode(await steps("mika"))).toBe("runner_elsewhere");
    expect((await steps("sanna")).statusCode).toBe(200);
  });

  test("restart after a crash: the teams stay, the match's games go", async () => {
    const run = await createRun(w, { mode: "team_best_of_n", best_of: 3, entrants: players(2) });
    const r = runOf(await post(`${run.id}/steps/lock_and_start`));
    const m = r.matches[0];
    await post(`${run.id}/matches/${m?.id ?? ""}/games`, { result: [m?.sides[0]?.side_id] });
    const again = runOf(await post(`${run.id}/restart`, {}));
    expect(again.matches[0]?.sides).toEqual(m?.sides);
    expect(again.matches[0]).toMatchObject({ state: "playing" });
    expect(w.events().some((e) => e.type === "matches.match.restarted")).toBe(true);
  });
});
