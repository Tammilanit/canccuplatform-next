// The venue screen's read (#948, contracts/tournament.md, The screens' read): the hero's phase
// through a session's timeline, the bracket, the standings, the bracket's progress and the
// finalists, and the purpose that keeps a tournament session's flows its own.
import type pg from "pg";
import { ServiceIdentity } from "@canccu/kit";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  SERVICE_KEY,
  TRUNCATE,
  at,
  createSession,
  freshDatabase,
  signUp,
  world,
  type World,
} from "./helpers.js";
import type { RunView } from "../src/types.js";

let pool: pg.Pool;
let w: World;

interface Feed {
  phase: { kind: string; [k: string]: unknown } | null;
  changes_at: string;
  [k: string]: unknown;
}

const SCREEN = new ServiceIdentity({ module: "screen", key: SERVICE_KEY });

async function feed(tenant = "demo") {
  const r = await w.app.inject({
    method: "GET",
    url: `/internal/tournament/screen?tenant_id=${tenant}`,
    headers: { host: "tournament:8080", ...SCREEN.headers("tournament") },
  });
  expect(r.statusCode).toBe(200);
  return r.json<Feed>();
}

const runOf = (id: string) => w.matches.runs.get(id) as RunView;

/** A step of the run as matches would carry it after the press. */
async function take(runId: string, step: string) {
  const run = runOf(runId);
  const s = run.steps.find((x) => x.step === step);
  if (s !== undefined) {
    s.state = "done";
    s.taken_at = w.now.toISOString();
    s.taken_by = { user_id: "u_mika", name: "Mika" };
  }
  run.revision += 1;
  await w.matches.emit(runId, "matches.run.step_taken", { step, match_id: null });
}

/** A team session of four with its two teams' rooms asked for. */
async function teamSession(rooms = true) {
  const s = await createSession(w, { mode: "team_best_of_n", team_size: 2, label: "5v5" });
  await signUp(w, s.id, "p1", "p2", "p3", "p4");
  w.matches.makeTeams(s.run_id, 2);
  if (rooms) await askRooms(s.run_id);
  return s;
}

async function askRooms(runId: string) {
  await w.matches.emit(runId, "matches.run.rooms_requested", {
    run_id: runId,
    rooms: [
      { room_key: "lobby", name: "Demo Game lobby", team_id: null },
      { room_key: "team:tm_1", name: "Team 1", team_id: "tm_1" },
      { room_key: "team:tm_2", name: "Team 2", team_id: "tm_2" },
    ],
  });
}

describe.skipIf(!DATABASE_URL)("the venue screen's read", () => {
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

  test("a module's call only: no service identity, no read", async () => {
    const r = await w.app.inject({
      method: "GET",
      url: "/internal/tournament/screen?tenant_id=demo",
      headers: { host: "tournament:8080" },
    });
    expect(r.statusCode).toBe(401);
  });

  test("nothing on: no phase, no widgets", async () => {
    expect(await feed()).toMatchObject({
      phase: null,
      bracket: null,
      leaderboard: null,
      progress: null,
      finalists: null,
    });
  });

  test("the last call, then the lobby with who is in and who is missing, the room to join", async () => {
    const s = await teamSession(false);
    w.now = at(31);
    const { runSchedule } = await import("../src/schedule.js");
    await runSchedule(w.deps, "demo");
    let f = await feed();
    expect(f.phase).toMatchObject({
      kind: "last_call",
      hype: "building",
      purpose: "tournament_session",
      session: { id: s.id, name: "Demo Game 5v5" },
      registered_count: 4,
    });
    await askRooms(s.run_id);
    const run = runOf(s.run_id);
    const [a, b, c, d] = run.entrants;
    await w.matches.emit(s.run_id, "matches.run.roster_captured", {
      run_id: s.run_id,
      roster: {
        id: "ro_1",
        kind: "lobby",
        source: "bot",
        captured_at: w.now.toISOString(),
        rows: [
          { entrant_id: a?.id, person: a, status: "present", room_key: "lobby" },
          { entrant_id: b?.id, person: b, status: "present", room_key: "lobby" },
          { entrant_id: c?.id, person: c, status: "missing", room_key: null },
          { entrant_id: d?.id, person: d, status: "missing", room_key: null },
          { entrant_id: null, person: { name: "Walk In" }, status: "possible", room_key: "lobby" },
        ],
      },
    });
    f = await feed();
    expect(f.phase).toMatchObject({
      kind: "lobby",
      hype: "live",
      room: { name: "Demo Game lobby" },
      present: [{ name: "Player 1" }, { name: "Player 2" }],
      missing: [{ name: "Player 3" }, { name: "Player 4" }],
      waiting_count: 2,
    });
    // A walk-in in the lobby is never named on the screen: scoring decides who they are.
    expect(JSON.stringify(f.phase)).not.toContain("Walk In");
  });

  test("teams revealed, then the match called with who is not in voice and their room", async () => {
    const s = await teamSession();
    await take(s.run_id, "make_teams");
    let f = await feed();
    expect(f.phase).toMatchObject({
      kind: "teams",
      not_in_voice: [],
      teams: [
        { name: "Team 1", members: [{ name: "Player 1" }, { name: "Player 2" }] },
        { name: "Team 2", members: [{ name: "Player 3" }, { name: "Player 4" }] },
      ],
    });
    await take(s.run_id, "announce");
    const run = runOf(s.run_id);
    run.requests.push({
      id: "rq_m1",
      kind: "moves",
      match_id: null,
      state: "sent",
      sent_at: w.now.toISOString(),
    });
    run.revision += 1;
    await w.matches.emit(s.run_id, "matches.run.changed", { changed: [] });
    const { deliverAs, tenantEvent } = await import("@canccu/kit/testing");
    const { handleBotEvent } = await import("../src/where-to-go.js");
    const p3 = run.entrants[2];
    await deliverAs(
      (e) => handleBotEvent(w.deps, e),
      tenantEvent("demo", "bot.voice_members.moved", {
        ref: { module: "matches", id: "rq_m1" },
        moved: [],
        not_in_voice: [
          {
            ...p3,
            team: "Team 2",
            room: { room_key: "team:tm_2", channel_id: "3000", name: "Team 2" },
          },
        ],
        not_moved: [],
      }),
    );
    f = await feed();
    expect(f.phase).toMatchObject({
      kind: "called",
      matches: [
        {
          label: "Demo Game",
          teams: [
            { name: "Team 1", room: "Team 1" },
            { name: "Team 2", room: "Team 2" },
          ],
        },
      ],
      not_in_voice: [{ name: "Player 3", team: "Team 2", room: "Team 2" }],
    });
  });

  test("a final whose lobby is open shows the lobby, not the finalist cards (#948)", async () => {
    const t = await createSession(w, { label: "One" });
    await signUp(w, t.id, "p1", "p2");
    await w.matches.lock(t.run_id);
    await w.matches.settle(t.run_id);
    const final = await createSession(w, {
      label: "Final",
      is_final: true,
      starts_at: at(45).toISOString(),
      registration_closes_at: at(40).toISOString(),
    });
    await w.call("lead", "PUT", `/api/tournament/tournaments/${final.tournament_id}/finalists`, {
      user_ids: ["u_p1", "u_p2"],
    });
    w.now = at(6);
    expect((await feed()).phase).toMatchObject({ kind: "finalists" });
    await pool.query(`UPDATE tournament_sessions SET lobby_opened_at = $2 WHERE id = $1`, [final.id, w.now]); // prettier-ignore
    expect((await feed()).phase).toMatchObject({ kind: "lobby" });
  });

  test("a bracket live: the hero's bracket, the bracket widget and round 1 of 2 with matches done", async () => {
    const s = await createSession(w, {
      mode: "team_best_of_n",
      team_size: 1,
      template: "single_elimination",
      label: "Cup",
    });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    const run = runOf(s.run_id);
    (run as RunView & { format: unknown }).format = {
      rounds: [{ groups: [[], []] }, { groups: [[]] }],
    };
    await w.matches.lock(s.run_id, true);
    await w.matches.score(s.run_id, `m_${s.run_id}_1`);
    // A match's reveal plays over the bracket first, for its hold.
    expect((await feed()).phase).toMatchObject({ kind: "reveal", match_id: `m_${s.run_id}_1` });
    w.now = at(6);
    // Match 2's first game to its second side: the screen shows each side's games won.
    const m2 = runOf(s.run_id).matches[1] as RunView["matches"][number];
    m2.games = [{ number: 1, result: [m2.sides[1]?.side_id ?? "", m2.sides[0]?.side_id ?? ""] }];
    runOf(s.run_id).revision += 1;
    await w.matches.emit(s.run_id, "matches.run.changed", { changed: [] });
    const f = await feed();
    expect(f.phase).toMatchObject({
      kind: "live",
      hype: "live",
      mode: "bracket",
      round: 1,
      rounds: 2,
      matches: [
        { state: "scored", live: false, teams: [{ score: null }, { score: null }] },
        {
          state: "playing",
          live: true,
          teams: [
            { name: "Player 3", score: 0 },
            { name: "Player 4", score: 1 },
          ],
        },
      ],
    });
    // The final as the plan draws it beside the bracket: its best of and its planned start.
    const final = (f.phase as unknown as { final: { best_of: number; at: string } }).final;
    expect(final.best_of).toBeGreaterThanOrEqual(1);
    expect(Date.parse(final.at)).toBeGreaterThan(Date.parse(s.starts_at));
    expect(f.progress).toMatchObject({
      round: 1,
      rounds: 2,
      matches_done: 1,
      matches_total: 3,
      text: "Round 1 of 2 · 1 of 3 matches done",
    });
    expect(f.bracket).toMatchObject({
      title: "Demo Game Cup",
      session: { id: s.id, game_name: "Demo Game", status: "running" },
      matches: [
        {
          label: "Round 1 · Match 1",
          state: "scored",
          teams: [{ name: "Player 1" }, { name: "Player 2" }],
          winner: "Player 1",
        },
        { label: "Round 1 · Match 2", state: "playing" },
      ],
    });
  });

  test("one match scoring, then the reveal held five minutes, then the standings", async () => {
    const s = await createSession(w, { label: "Heat" });
    await signUp(w, s.id, "p1", "p2", "p3");
    await w.matches.lock(s.run_id);
    const run = runOf(s.run_id);
    const m = run.matches[0];
    if (m !== undefined) m.state = "scoring";
    run.revision += 1;
    await w.matches.emit(s.run_id, "matches.match.scoring_started", { match: m });
    expect((await feed()).phase).toMatchObject({ kind: "scoring", match: { label: "Demo Game" } });
    await w.matches.settle(s.run_id);
    const f = await feed();
    expect(f.phase).toMatchObject({
      kind: "reveal",
      hype: "after",
      results: [
        { rank: 1, name: "Player 1", points: 3 },
        { rank: 2, name: "Player 2" },
        { rank: 3 },
      ],
    });
    expect(Date.parse(f.changes_at)).toBe(w.now.getTime() + 5 * 60_000);
    expect(f.leaderboard).toMatchObject({
      rows: [
        { rank: 1, name: "Player 1", points: 3, is_finalist: false },
        { rank: 2 },
        { rank: 3 },
      ],
    });
    w.now = new Date(w.now.getTime() + 5 * 60_000 + 1);
    expect((await feed()).phase?.kind).not.toBe("reveal");
  });

  test("a bracket round over: scoring with every match of the round tagged", async () => {
    const s = await createSession(w, {
      mode: "team_best_of_n",
      team_size: 1,
      template: "single_elimination",
      label: "Cup",
    });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    await w.matches.lock(s.run_id, true);
    const run = runOf(s.run_id);
    for (const m of run.matches) m.state = "scoring";
    run.revision += 1;
    await w.matches.emit(s.run_id, "matches.run.changed", { changed: [] });
    expect((await feed()).phase).toMatchObject({
      kind: "scoring",
      matches: [
        { label: "Round 1 · Match 1", state: "scoring" },
        { label: "Round 1 · Match 2", state: "scoring" },
      ],
    });
    // One still playing: the round is not over, the bracket stays live.
    const first = run.matches[0];
    if (first !== undefined) first.state = "playing";
    run.revision += 1;
    await w.matches.emit(s.run_id, "matches.run.changed", { changed: [] });
    expect((await feed()).phase).toMatchObject({ kind: "live" });
  });

  test("the reveal names where the winner goes on and the MVP's stat", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 1, label: "Heat" });
    await signUp(w, s.id, "p1", "p2");
    await w.matches.lock(s.run_id);
    // A best of three to the first side, two games to one.
    const m = runOf(s.run_id).matches[0] as RunView["matches"][number];
    const [one, two] = [m.sides[0]?.side_id ?? "", m.sides[1]?.side_id ?? ""];
    m.games = [
      [one, two],
      [two, one],
      [one, two],
    ].map((result, i) => ({ number: i + 1, result }));
    m.winner = one;
    await w.matches.settle(s.run_id);
    const { rows } = await pool.query(`SELECT reveal FROM tournament_sessions WHERE id = $1`, [s.id]); // prettier-ignore
    const kept = (rows[0] as { reveal: { results: { players: { game_stats: unknown }[] }[] } }).reveal; // prettier-ignore
    const p1 = kept.results[0]?.players[0];
    if (p1 !== undefined) p1.game_stats = { kills: 24, deaths: 3, assists: 5, score: null };
    const award = { person: { user_id: "u_p1", name: "Player 1" }, name: "MVP", points: 1 };
    await pool.query(`UPDATE tournament_sessions SET reveal = $2 WHERE id = $1`, [
      s.id,
      JSON.stringify({ ...kept, awards: [award] }),
    ]);
    expect((await feed()).phase).toMatchObject({
      kind: "reveal",
      advances_to: null,
      score: { winner: 2, other: 1 },
      awards: [{ name: "Player 1", award: "MVP", points: 1, stat: "24 kills" }],
    });
  });

  test("between sessions the race to the final, with the cut and who is closest to it", async () => {
    const t = await createSession(w, { label: "One" });
    await signUp(w, t.id, "p1", "p2", "p3");
    await w.matches.lock(t.run_id);
    await w.matches.settle(t.run_id);
    await createSession(w, {
      label: "Final",
      is_final: true,
      starts_at: at(300).toISOString(),
      registration_closes_at: at(250).toISOString(),
    });
    const patched = await w.call(
      "lead",
      "PATCH",
      `/api/tournament/tournaments/${t.tournament_id}`,
      {
        settings: { final_size: 2 },
      },
    );
    expect(patched.statusCode).toBe(200);
    w.now = at(10);
    const f = await feed();
    expect(f.phase).toMatchObject({
      kind: "race",
      hype: "building",
      final_size: 2,
      rows: [
        { rank: 1, name: "Player 1", in_final: true },
        { rank: 2, name: "Player 2", in_final: true },
        { rank: 3, name: "Player 3", in_final: false, points_to_cut: 1 },
      ],
    });
  });

  test("the finalist intro before the final, then the champion with the photo", async () => {
    const t = await createSession(w, { label: "One" });
    await signUp(w, t.id, "p1", "p2", "p3");
    await w.matches.lock(t.run_id);
    await w.matches.settle(t.run_id);
    const final = await createSession(w, {
      label: "Final",
      is_final: true,
      starts_at: at(45).toISOString(),
      registration_closes_at: at(40).toISOString(),
    });
    const tid = final.tournament_id;
    expect(
      (
        await w.call("lead", "PUT", `/api/tournament/tournaments/${tid}/finalists`, {
          user_ids: ["u_p1", "u_p2"],
        })
      ).statusCode,
    ).toBe(200);
    w.now = at(6);
    let f = await feed();
    expect(f.phase).toMatchObject({
      kind: "finalists",
      cards: [
        {
          name: "Player 1",
          points: 3,
          badges: [{ text: "Podium" }, { text: "First win" }],
          best: { place: "1st", session: "Demo Game One" },
        },
        { name: "Player 2", points: 2 },
      ],
    });
    expect(f.finalists).toMatchObject({
      final: { id: final.id },
      cards: [{ name: "Player 1" }, { name: "Player 2" }],
    });
    await w.matches.lock(final.run_id);
    await w.matches.settle(final.run_id);
    f = await feed();
    expect(f.phase).toMatchObject({
      kind: "champion",
      hype: "after",
      card: { name: "Player 1", points: 3, best: { place: "1st" } },
      photo_url: null,
      // The other finalists by the final's ranks, cheered at the champion's sides.
      podium: [{ place: "2nd", name: "Player 2", initial: "P" }],
    });
    expect(f.finalists).toBeNull();
  });
});
