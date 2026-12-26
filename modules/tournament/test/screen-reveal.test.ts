// The reveal's full frames on the screens' read (#1090; s1-redesign 08s1–08t3, r2-08a/b, r3-08s4,
// 09a–c): the run of frames and their seconds, the awards with their icon and reason, the whole
// standings with the moves, the award marks and the cut (a tie at the cut named), and the recap.
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  SERVICE_KEY,
  TRUNCATE,
  createSession,
  freshDatabase,
  signUp,
  world,
  type World,
} from "./helpers.js";
import { build_format } from "@lanstage/tourney-core";
import { awardStat, awardStatOf } from "../src/screen-extras.js";
import { bestStat, revealSequence } from "../src/screen-reveal.js";
import type { RunView } from "../src/types.js";

let pool: pg.Pool;
let w: World;

const SCREEN = new ServiceIdentity({ module: "screen", key: SERVICE_KEY });
type Phase = Record<string, unknown> & { standings: { rows: Record<string, unknown>[] } & Record<string, unknown> }; // prettier-ignore

async function phase(): Promise<Phase> {
  const r = await w.app.inject({
    method: "GET",
    url: "/internal/tournament/screen?tenant_id=demo",
    headers: { host: "tournament:8080", ...SCREEN.headers("tournament") },
  });
  expect(r.statusCode).toBe(200);
  return r.json<{ phase: Phase }>().phase;
}

const players = (n: number) => Array.from({ length: n }, (_, i) => `p${String(i + 1)}`);

async function settings(tournament: string, s: Record<string, unknown>) {
  const r = await w.call("lead", "PATCH", `/api/tournament/tournaments/${tournament}`, { settings: s }); // prettier-ignore
  expect(r.statusCode, r.body).toBe(200);
}

/** The first session's reveal is over: the second's is the one the screens show. */
async function over(session: string) {
  await pool.query(
    `UPDATE tournament_sessions SET reveal = jsonb_set(reveal, '{at}', to_jsonb($2::text)) WHERE id = $1`,
    [session, new Date(w.now.getTime() - 6 * 60_000).toISOString()],
  );
}

/** An award given on a person's row of a session, as Score ready keeps it (settle.ts). */
async function give(session: string, user: string, award: Record<string, unknown>) {
  await pool.query(
    `UPDATE tournament_points SET awards = awards || $3::jsonb, points = points + $4 WHERE session_id = $1 AND user_id = $2`,
    [session, user, JSON.stringify([award]), award.points],
  );
  const { rows } = await pool.query(`SELECT reveal FROM tournament_sessions WHERE id = $1`, [session]); // prettier-ignore
  const kept = (rows[0] as { reveal: { awards: unknown[] } }).reveal;
  const person = { user_id: user, discord_user_id: null, name: `Player ${user.slice(3)}` };
  kept.awards.push({ person, ...award });
  await pool.query(`UPDATE tournament_sessions SET reveal = $2 WHERE id = $1`, [session, JSON.stringify(kept)]); // prettier-ignore
}

describe("the reveal's run of frames (#1090, q3 B)", () => {
  test("a heat: the winner, the places, the awards and the standings", () => {
    expect(revealSequence("heat", 2)).toEqual([
      { frame: "winner", seconds: 6 },
      { frame: "places", seconds: 10 },
      { frame: "awards", seconds: 10 },
      { frame: "standings", seconds: 15 },
    ]);
    expect(revealSequence("heat", 0).map((f) => f.frame)).toEqual(["winner", "places", "standings"]); // prettier-ignore
  });

  test("a team match, and an early bracket round's winner and awards only", () => {
    expect(revealSequence("match", 1)).toEqual([
      { frame: "winner", seconds: 8 },
      { frame: "awards", seconds: 8 },
      { frame: "standings", seconds: 12 },
    ]);
    expect(revealSequence("short", 1)).toEqual([
      { frame: "winner", seconds: 6 },
      { frame: "awards", seconds: 6 },
    ]);
    expect(revealSequence("short", 0)).toEqual([{ frame: "winner", seconds: 12 }]);
  });
});

describe("the recap's best stat (#1090)", () => {
  const side = (...players: [string, Record<string, number>][]) => ({
    players: players.map(([name, game_stats]) => ({ person: { name }, game_stats })),
  });

  test("kills before score, and a tie on kills shows none rather than the top score", () => {
    expect(bestStat([side(["Nova", { kills: 24, score: 10 }], ["Pike", { kills: 9, score: 30 }])])).toEqual({ label: "Most kills", kind: "kills", name: "Nova", value: 24 }); // prettier-ignore
    expect(bestStat([side(["Nova", { kills: 9, score: 10 }], ["Pike", { kills: 9, score: 30 }])])).toBeNull(); // prettier-ignore
    // Without kills at all, the top score is the stat.
    expect(bestStat([side(["Nova", { score: 10 }], ["Pike", { score: 30 }])])).toEqual({ label: "Top score", kind: "score", name: "Pike", value: 30 }); // prettier-ignore
  });

  // An award's stat goes in parts too (#1606): a Finnish screen writes "24 tappoa", not "24 kills".
  test("an award's stat: its kind and value beside the English line, kills first", () => {
    const person = (name: string) => ({ user_id: `u-${name}`, name });
    const results = [{ players: [{ person: person("Nova"), game_stats: { kills: 24, score: 10 } }, { person: person("Pike"), game_stats: { score: 30 } }] }]; // prettier-ignore
    expect([awardStatOf(results, person("Nova")), awardStat(results, person("Nova"))]).toEqual([{ kind: "kills", value: 24 }, "24 kills"]); // prettier-ignore
    expect([awardStatOf(results, person("Pike")), awardStat(results, person("Pike"))]).toEqual([{ kind: "score", value: 30 }, "30 score"]); // prettier-ignore
    expect(awardStatOf(results, person("Juno"))).toBeNull();
  });
});

describe.skipIf(!DATABASE_URL)("the reveal on the screens' read (#1090)", () => {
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

  test("a solo heat of 8: its awards with icon and reason, the standings moved, marked and cut", async () => {
    const one = await createSession(w, { label: "One" });
    await settings(one.tournament_id, {
      award_types: [{ id: "mvp", name: "MVP", points: 1, icon: "star" }],
    });
    await signUp(w, one.id, ...players(4));
    await w.matches.lock(one.run_id);
    await w.matches.settle(one.run_id);
    await over(one.id);
    const two = await createSession(w, { label: "Two" });
    await signUp(w, two.id, ...players(8));
    await w.matches.lock(two.run_id);
    await w.matches.settle(two.run_id);
    await give(two.id, "u_p2", { id: "mvp", name: "MVP", points: 1, reason: "24 overtakes, the most" }); // prettier-ignore
    await give(two.id, "u_p3", { id: "extra", name: "Iron wall", points: 1, reason: "" });
    const p = await phase();
    expect(p).toMatchObject({
      kind: "reveal",
      sequence: revealSequence("heat", 2),
      awards: [
        {
          name: "Player 2",
          award: "MVP",
          points: 1,
          icon: "star",
          reason: "24 overtakes, the most",
        },
        { name: "Player 3", award: "Iron wall", points: 1, icon: "medal", reason: null },
      ],
      standings: { final_size: 4, tie: null },
      recap: { stat: null, clip: null },
    });
    // The placing points beside the total, which holds a solo player's awards too.
    expect((p.results as Record<string, unknown>[]).map((r) => [r.rank, r.points_placing])).toEqual([[1, 3], [2, 2], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1]]); // prettier-ignore
    // 6, 5, 3, 2, then four on 1 point: equal points share a rank.
    expect(p.standings.rows.map((r) => [r.rank, r.name, r.points, r.gained, r.before])).toEqual([
      [1, "Player 1", 6, 3, 1],
      [2, "Player 2", 5, 3, 2],
      [3, "Player 3", 3, 2, 3],
      [4, "Player 4", 2, 1, 3],
      [5, "Player 5", 1, 1, null],
      [5, "Player 6", 1, 1, null],
      [5, "Player 7", 1, 1, null],
      [5, "Player 8", 1, 1, null],
    ]);
    expect(p.standings.rows[1]?.awards).toEqual([{ icon: "star", name: "MVP", fresh: true }]);
    expect(p.standings.rows[2]?.awards).toEqual([{ icon: "medal", name: "Iron wall", fresh: true }]); // prettier-ignore
  });

  test("a tie at the cut keeps the chain's places and names its reason", async () => {
    const one = await createSession(w, { label: "One" });
    await settings(one.tournament_id, { final_size: 2 });
    await signUp(w, one.id, "p1", "p2", "p3");
    await w.matches.lock(one.run_id);
    await w.matches.settle(one.run_id);
    await over(one.id);
    const two = await createSession(w, { label: "Two" });
    await signUp(w, two.id, "p1", "p2", "p3");
    await w.matches.lock(two.run_id);
    await w.matches.settle(two.run_id, [3, 2, 1]);
    const p = await phase();
    // All three on 4: Player 2 has no first place, so is out on wins.
    expect(p.standings.rows.map((r) => [r.rank, r.points])).toEqual([[1, 4], [1, 4], [3, 4]]); // prettier-ignore
    expect(p.standings.rows[2]?.name).toBe("Player 2");
    expect(p.standings.tie).toBe("ahead on wins");
    expect(p.standings.tie_reason).toBe("wins");
  });

  // #1253: a clip neither codec step could read (`warn`) may play black: the recap leaves it out.
  test("the recap's clip is one the screens can play", async () => {
    const s = await createSession(w, { label: "One" });
    await signUp(w, s.id, ...players(4));
    await w.matches.lock(s.run_id);
    await w.matches.settle(s.run_id);
    const clip = (id: string, codec: string, at: string) =>
      pool.query(
        `INSERT INTO tournament_footage (tenant_id, id, session_id, kind, source, state, file, codec, name, created_at)
         VALUES ('demo', $1, $2, 'clip', 'hub', 'approved', $1 || '.mp4', $3, 'Player 1', $4)`,
        [id, s.id, codec, at],
      );
    await clip("fo_ok", "ok", "2026-01-01T10:00:00Z");
    await clip("fo_warn", "warn", "2026-01-01T11:00:00Z");
    const recap = (await phase()).recap as { clip: { url: string } | null };
    expect(recap.clip?.url).toContain("fo_ok");
  });

  test("a reveal with no standings plays no standings frame", async () => {
    const s = await createSession(w, { label: "One" });
    await signUp(w, s.id, ...players(4));
    await w.matches.lock(s.run_id);
    await w.matches.settle(s.run_id);
    // A cup with nobody on its standings (its points taken away): nothing for the frame to draw.
    await pool.query(`DELETE FROM tournament_points WHERE session_id = $1`, [s.id]);
    const p = await phase();
    expect(p).toMatchObject({ kind: "reveal", standings: null });
    expect((p.sequence as { frame: string }[]).map((f) => f.frame)).toEqual(["winner", "places"]);
  });

  test("an early bracket round's reveal holds its winner and awards, then the bracket is back", async () => {
    const s = await createSession(w, {
      mode: "team_best_of_n",
      team_size: 1,
      template: "single_elimination",
      label: "Cup",
    });
    await signUp(w, s.id, ...players(8));
    const run = w.matches.runs.get(s.run_id) as RunView;
    run.format = { rounds: [{}, {}, {}] };
    await w.matches.lock(s.run_id, true);
    await w.matches.score(s.run_id, run.matches[0]?.id ?? "");
    const p = await phase();
    expect(p).toMatchObject({ kind: "reveal", sequence: revealSequence("short", 0), recap: null });
    // The cup points come at the bracket's end: a match's reveal says none, not "+0 cup points".
    expect((p.results as Record<string, unknown>[]).map((r) => r.points)).toEqual([null, null]);
    w.now = new Date(w.now.getTime() + 13_000);
    expect((await phase()).kind).toBe("live");
  });

  // The semi-finals play the whole run though a third-place match or a lower bracket follows them.
  test.each([
    ["single elimination with a third-place match", { kind: "single_elimination", best_of: 1, final_best_of: 1, third_place: true }], // prettier-ignore
    ["double elimination", { kind: "double_elimination", best_of: 1, final_best_of: 1, reset: false }], // prettier-ignore
    ["double elimination with a second final", { kind: "double_elimination", best_of: 1, final_best_of: 1, reset: true }], // prettier-ignore
  ] as const)("a semi-final of four in a %s plays the winner and awards run", async (_, params) => {
    const s = await createSession(w, {
      mode: "team_best_of_n",
      team_size: 1,
      template: params.kind,
      label: "Cup",
    });
    await signUp(w, s.id, ...players(4));
    const run = w.matches.runs.get(s.run_id) as RunView;
    run.format = build_format(params, 4) as unknown as NonNullable<RunView["format"]>;
    await w.matches.lock(s.run_id, true);
    await w.matches.score(s.run_id, run.matches[0]?.id ?? "");
    const p = await phase();
    expect(p).toMatchObject({ kind: "reveal", sequence: [{ frame: "winner", seconds: 8 }] });
  });

  // Byes: a match of an earlier round feeds the final, and it is a semi-final all the same.
  test.each([
    ["single elimination of 5", "single_elimination", 5, 1],
    ["single elimination of 9", "single_elimination", 9, 2],
    ["double elimination of 5", "double_elimination", 5, 1],
    ["double elimination of 9", "double_elimination", 9, 2],
  ] as const)("the bye-fed semi-final in a %s plays the winner and awards run", async (_, kind, n, round) => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 1, template: kind, label: "Cup" }); // prettier-ignore
    await signUp(w, s.id, ...players(n));
    const run = w.matches.runs.get(s.run_id) as RunView;
    run.format = build_format({ kind, best_of: 1, final_best_of: 1 }, n) as unknown as NonNullable<RunView["format"]>; // prettier-ignore
    await w.matches.lock(s.run_id, true);
    const semi = run.matches[1] as RunView["matches"][number];
    Object.assign(semi, { round, group: 1 });
    await w.matches.score(s.run_id, semi.id);
    const p = await phase();
    expect(p).toMatchObject({ kind: "reveal", sequence: [{ frame: "winner", seconds: 8 }] });
  }); // prettier-ignore

  test("an award type takes an icon of the set, the medal by default", async () => {
    const s = await createSession(w, { label: "One" });
    const bad = await w.call("lead", "PATCH", `/api/tournament/tournaments/${s.tournament_id}`, {
      settings: { award_types: [{ id: "mvp", name: "MVP", points: 1, icon: "rocket" }] },
    });
    expect(bad.statusCode).toBe(400);
    const r = await w.call("lead", "PATCH", `/api/tournament/tournaments/${s.tournament_id}`, {
      settings: { award_types: [{ id: "wall", name: "Iron wall", points: 1 }] },
    });
    expect(r.json()).toMatchObject({ tournament: { settings: { award_types: [{ id: "wall", icon: "medal" }] } } }); // prettier-ignore
  });
});
