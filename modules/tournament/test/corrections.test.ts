// Corrections after publishing (D7): the lead, a reason, a new version, the corrected event with
// the whole new list, the standings recomputed and the leaderboard's note; and E13's "no
// tie-break": equal points never leave two people silently tied.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  createSession,
  errorCode,
  freshDatabase,
  json,
  signUp,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";

let pool: pg.Pool;
let w: World;

/** A finished solo session: p1 1st, p2 2nd, p3 took part. */
async function finished(label = "") {
  const s = await createSession(w, { label });
  await signUp(w, s.id, "p1", "p2", "p3");
  await w.matches.lock(s.run_id);
  await w.matches.settle(s.run_id, [1, 2, null]);
  return s;
}

const fix = (session: string, body: Record<string, unknown>, who = "lead") =>
  w.call(who, "POST", `/api/tournament/sessions/${session}/corrections`, body);

describe.skipIf(!DATABASE_URL)("corrections after publishing", () => {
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

  test("the lead corrects with a reason: a new version, the event, the standings and the note", async () => {
    const s = await finished();
    const swap = {
      reason: "Game 3 was won by Player 2: screenshot from the stage PC",
      players: [
        { user_id: "u_p1", rank: 2 },
        { user_id: "u_p2", rank: 1, awards: [{ name: "MVP", points: 2 }] },
      ],
    };
    expect((await fix(s.id, swap, "mika")).statusCode).toBe(403);
    expect(errorCode(await fix(s.id, { ...swap, reason: "" }))).toBe("invalid_request");
    expect(errorCode(await fix(s.id, { ...swap, players: [{ user_id: "u_p7", rank: 1 }] }))).toBe(
      "invalid_request",
    );
    const r = await fix(s.id, swap);
    expect(r.statusCode).toBe(200);
    expect(json(r).version).toBe(2);
    const results = json(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`)).results as {
      name: string;
      rank: number | null;
      points: number;
    }[];
    expect(results.map((x) => [x.name, x.rank, x.points])).toEqual([
      ["Player 2", 1, 5],
      ["Player 1", 2, 2],
      ["Player 3", null, 1],
    ]);
    const corrected = w.typed("tournament.result.corrected")[0]?.data;
    expect(corrected).toMatchObject({
      session_id: s.id,
      match_id: `${s.id}-m1`,
      reason: swap.reason,
      actor_user_id: "u_lead",
      version: 2,
    });
    expect(corrected?.results).toEqual(results);
    const standings = json(
      await w.call(null, "GET", `/api/tournament/tournaments/${s.tournament_id}/standings`),
    );
    expect((standings.standings as { person: { name: string }; rank: number }[])[0]).toMatchObject({
      person: { name: "Player 2" },
      rank: 1,
    });
    expect(standings.corrections).toEqual([
      expect.objectContaining({ session_id: s.id, version: 2, reason: swap.reason, by: "Lead" }),
    ]);
    const versions = json(
      await w.call("mika", "GET", `/api/tournament/sessions/${s.id}/results/versions`),
    );
    expect(
      (versions.versions as { version: number; reason: string | null }[]).map((v) => [
        v.version,
        v.reason,
      ]),
    ).toEqual([
      [1, null],
      [2, swap.reason],
    ]);
    const history = json(
      await w.call("lead", "GET", `/api/tournament/tournaments/${s.tournament_id}/history`),
    );
    expect(JSON.stringify(history)).toContain("result.corrected");
  });

  test("a no-show set later counts the table's no-show points", async () => {
    const s = await finished();
    await fix(s.id, {
      reason: "Player 3 never came",
      players: [{ user_id: "u_p3", no_show: true }],
    });
    const results = json(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`)).results as {
      name: string;
      points: number;
      no_show: boolean;
    }[];
    expect(results.find((x) => x.name === "Player 3")).toMatchObject({ points: 0, no_show: true });
  });

  test("a corrected award carries an empty reason on the Result and its player", async () => {
    const s = await finished();
    await fix(s.id, {
      reason: "MVP given late",
      players: [{ user_id: "u_p2", awards: [{ name: "MVP", points: 2 }] }],
    });
    const results = json(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`)).results as {
      name: string;
      awards: unknown[];
      players: { awards: unknown[] }[];
    }[];
    const p2 = results.find((x) => x.name === "Player 2");
    const mvp = { id: "extra", name: "MVP", points: 2, reason: "" };
    expect(p2?.awards).toEqual([mvp]);
    expect(p2?.players[0]?.awards).toEqual([mvp]);
  });

  test("a team's place or no-show is the whole team's; a player listed twice is refused", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2, best_of: 1 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    w.matches.makeTeams(s.run_id, 2);
    await w.matches.lock(s.run_id);
    await w.matches.settle(s.run_id, [1, 2]);
    const twice = [
      { user_id: "u_p1", rank: 2 },
      { user_id: "u_p1", rank: 1 },
    ];
    expect(errorCode(await fix(s.id, { reason: "listed twice", players: twice }))).toBe(
      "invalid_request",
    );
    const mvp = [{ name: "MVP", points: 2 }];
    const r = await fix(s.id, {
      reason: "Team 2 won the decider",
      players: [
        { user_id: "u_p1", rank: 2 },
        { user_id: "u_p2", awards: mvp },
        { user_id: "u_p3", rank: 1 },
      ],
    });
    expect(r.statusCode).toBe(200);
    const points = async () =>
      (
        await pool.query<{ user_id: string; rank: number | null; no_show: boolean; awards: [] }>(
          `SELECT user_id, rank, no_show, awards FROM tournament_points WHERE session_id = $1 ORDER BY user_id`,
          [s.id],
        )
      ).rows.map((x) => [x.user_id, x.rank, x.no_show, x.awards.length]);
    expect(await points()).toEqual([
      ["u_p1", 2, false, 0],
      ["u_p2", 2, false, 1],
      ["u_p3", 1, false, 0],
      ["u_p4", 1, false, 0],
    ]);
    await fix(s.id, { reason: "Team 2 never came", players: [{ user_id: "u_p4", no_show: true }] });
    expect(await points()).toEqual([
      ["u_p1", 2, false, 0],
      ["u_p2", 2, false, 1],
      ["u_p3", null, true, 0],
      ["u_p4", null, true, 0],
    ]);
  });

  test("only a published result is corrected", async () => {
    const s = await createSession(w);
    await signUp(w, s.id, "p1");
    expect(
      errorCode(await fix(s.id, { reason: "why not", players: [{ user_id: "u_p1", rank: 1 }] })),
    ).toBe("session_not_finished");
  });

  test("a new points table after publishing is a correction too: the next version", async () => {
    const s = await finished();
    const t = json(await w.call(null, "GET", "/api/tournament/tournaments")).tournaments as {
      id: string;
    }[];
    await w.call("lead", "PATCH", `/api/tournament/tournaments/${t[0]?.id ?? ""}`, {
      settings: { points: { ranks: [5, 3], rest: 1, no_show: 0 } },
      reason: "Bigger wins",
    });
    expect(w.typed("tournament.result.corrected")[0]?.data).toMatchObject({
      version: 2,
      reason: "Bigger wins",
    });
    const versions = json(
      await w.call("lead", "GET", `/api/tournament/sessions/${s.id}/results/versions`),
    );
    expect((versions.versions as unknown[]).length).toBe(2);
  });

  test("E13: equal points are never a silent tie: first places, then sessions played decide", async () => {
    // p1 wins once (3); p2 is 2nd once and takes part once (2 + 1 = 3), so they are level on points.
    const a = await createSession(w, { label: "A" });
    await signUp(w, a.id, "p1", "p2");
    await w.matches.lock(a.run_id);
    await w.matches.settle(a.run_id, [1, 2]);
    const b = await createSession(w, { label: "B" });
    await signUp(w, b.id, "p2", "p3");
    await w.matches.lock(b.run_id);
    await w.matches.settle(b.run_id, [null, 2]);
    const standings = json(
      await w.call(null, "GET", `/api/tournament/tournaments/${a.tournament_id}/standings`),
    ).standings as { person: { name: string }; rank: number; tied: boolean; points: number }[];
    const p1 = standings.find((x) => x.person.name === "Player 1");
    const p2 = standings.find((x) => x.person.name === "Player 2");
    expect([p1?.points, p2?.points]).toEqual([3, 3]);
    expect([p1?.rank, p1?.tied, p2?.rank, p2?.tied]).toEqual([1, false, 2, false]);
  });
});
