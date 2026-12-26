// The run's matches.* events as the catalogue's tournament.* ones (design section 12), applied
// once each (E12): calls, starts, rounds, scoring, the end with season points, cancel and delay.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { build_format } from "@lanstage/tourney-core";
import type { RunView } from "../src/types.js";
import {
  DATABASE_URL,
  TRUNCATE,
  at,
  createSession,
  freshDatabase,
  json,
  sessionOf,
  signUp,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const read = async (id: string) =>
  json(await w.call(null, "GET", `/api/tournament/sessions/${id}`));
const types = () => w.events().map((e) => e.type);

describe.skipIf(!DATABASE_URL)("the run's events as the tournament's", () => {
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

  test("teams: Announce calls the match with its rooms, Lock starts it, Score ready ends it with points", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    w.matches.makeTeams(s.run_id, 2);
    await w.matches.emit(s.run_id, "matches.run.rooms_requested", {
      run_id: s.run_id,
      rooms: [
        { room_key: "team:tm_1", name: "Team 1", team_id: "tm_1" },
        { room_key: "team:tm_2", name: "Team 2", team_id: "tm_2" },
      ],
    });
    await w.matches.emit(s.run_id, "matches.run.step_taken", { step: "announce", match_id: null });
    const called = w.typed("tournament.match.called")[0]?.data;
    expect(called).toMatchObject({
      session: { id: s.id, name: "Demo Game" },
      match: {
        id: `${s.id}-m1`,
        label: "Demo Game",
        voice_channels: ["Team 1", "Team 2"],
        teams: [
          { team_id: "tm_1", name: "Team 1", user_ids: ["u_p1", "u_p2"] },
          { team_id: "tm_2", name: "Team 2", user_ids: ["u_p3", "u_p4"] },
        ],
      },
      user_ids: ["u_p1", "u_p2", "u_p3", "u_p4"],
    });
    await w.matches.lock(s.run_id);
    expect(sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`)).status).toBe(
      "running",
    );
    expect(w.typed("tournament.match.called")).toHaveLength(1);
    expect(w.typed("tournament.match.started")[0]?.data).toMatchObject({
      match: { id: `${s.id}-m1` },
    });
    const run = w.matches.runs.get(s.run_id);
    run?.rooms.push({ room_key: "team:tm_1", channel_id: "300000000000000001", name: "Team 1" });
    await w.matches.emit(s.run_id, "matches.match.scoring_started", { match: run?.matches[0] });
    expect(w.typed("tournament.scoring.started")[0]?.data).toEqual({
      session_id: s.id,
      match_id: `${s.id}-m1`,
      voice_channel_ids: ["300000000000000001"],
    });
    await w.matches.settle(s.run_id);
    const finished = w.typed("tournament.match.finished")[0]?.data;
    expect(finished).toMatchObject({
      session: { status: "finished" },
      results: [
        {
          rank: 1,
          name: "Team 1",
          user_ids: ["u_p1", "u_p2"],
          points: 3,
          points_placing: 3,
          awards: [],
        },
        { rank: 2, name: "Team 2", user_ids: ["u_p3", "u_p4"], points: 2 },
      ],
    });
    expect((await read(s.id)).results).toHaveLength(2);
    const board = w.typed("tournament.leaderboard.changed")[0]?.data;
    expect(board).toMatchObject({ leaderboard_version: 1, tournament_id: s.tournament_id });
    expect((board?.top as { points: number }[]).map((r) => r.points)).toEqual([3, 3, 2, 2]);
  });

  test("solo: Lock calls the match (no Announce); the legacy table gives 3, 2, 1", async () => {
    const s = await createSession(w);
    await signUp(w, s.id, "p1", "p2", "p3");
    await w.matches.lock(s.run_id);
    expect(types().filter((t) => t.startsWith("tournament.match."))).toEqual([
      "tournament.match.called",
      "tournament.match.started",
    ]);
    await w.matches.settle(s.run_id);
    const results = (w.typed("tournament.match.finished")[0]?.data.results ?? []) as {
      name: string;
      points: number;
      team_id: string | null;
    }[];
    expect(results.map((r) => [r.name, r.points, r.team_id])).toEqual([
      ["Player 1", 3, null],
      ["Player 2", 2, null],
      ["Player 3", 1, null],
    ]);
  });

  test("a bracket: round 1 called at Lock, each match ends with its two places", async () => {
    const s = await createSession(w, { template: "single_elimination" });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    // The core's own format for four, so each called match's spot comes in parts (#1606).
    const run = w.matches.runs.get(s.run_id) as RunView;
    run.format = build_format({ kind: "single_elimination", best_of: 1, final_best_of: 1, third_place: false }, 4) as unknown as NonNullable<RunView["format"]>; // prettier-ignore
    await w.matches.lock(s.run_id, true);
    const session = (await read(s.id)).session as { matches: { id: string }[]; teams_left: number };
    expect(session.matches).toHaveLength(2);
    expect(session.teams_left).toBe(4);
    expect(w.typed("tournament.round.started")[0]?.data).toMatchObject({
      round: { number: 1, match_ids: session.matches.map((m) => m.id) },
    });
    expect(w.typed("tournament.match.called")).toHaveLength(2);
    // Each called match's spot in parts, which Moments words in the event's language (#1606).
    expect(w.typed("tournament.match.called").map((e) => e.data.match)).toMatchObject([
      { round_side: "single", round_place: "semi-final", match_number: 1 },
      { round_side: "single", round_place: "semi-final", match_number: 2 },
    ]);
    const first = session.matches[0]?.id ?? "";
    await w.matches.score(s.run_id, first);
    expect(w.typed("tournament.match.finished")[0]?.data).toMatchObject({
      match: { id: first, round: 1 },
      results: [
        { rank: 1, name: "Player 1" },
        { rank: 2, name: "Player 2" },
      ],
    });
    expect(((await read(s.id)).session as { teams_left: number }).teams_left).toBe(3);
  });

  test("each event is applied once, whatever the bus redelivers", async () => {
    const s = await createSession(w);
    await signUp(w, s.id, "p1", "p2");
    const e = await w.matches.emit(s.run_id, "matches.run.locked");
    const { deliverAs } = await import("@lanstage/kit/testing");
    const { handleMatchesEvent } = await import("../src/derive.js");
    await deliverAs((x) => handleMatchesEvent(w.deps, x), e);
    expect(w.typed("tournament.match.called")).toHaveLength(1);
    expect(w.typed("tournament.session.changed")).toHaveLength(1);
  });

  test("the run's own Cancel and Delay reach the session", async () => {
    const s = await createSession(w);
    await signUp(w, s.id, "p1");
    await w.matches.emit(s.run_id, "matches.run.delayed", { minutes: 10 });
    expect(sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`)).starts_at).toBe(
      at(100).toISOString(),
    );
    const run = w.matches.runs.get(s.run_id);
    if (run) run.state = "cancelled";
    await w.matches.emit(s.run_id, "matches.run.cancelled", { reason: "No server." });
    expect(w.typed("tournament.session.cancelled")[0]?.data).toMatchObject({
      session: { status: "cancelled", cancel_reason: "No server." },
      user_ids: ["u_p1"],
    });
    expect(w.matches.calls.filter((c) => c.call === "cancel")).toHaveLength(0);
  });

  test("a settled event that arrives after the cancel neither finishes the session nor awards points", async () => {
    const s = await createSession(w);
    await signUp(w, s.id, "p1", "p2");
    await w.matches.lock(s.run_id);
    await w.matches.emit(s.run_id, "matches.run.cancelled", { reason: "Power cut." });
    await w.matches.emit(s.run_id, "matches.run.settled");
    const after = sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`));
    expect(after.status).toBe("cancelled");
    expect(w.typed("tournament.match.finished")).toHaveLength(0);
    expect(w.typed("tournament.leaderboard.changed")).toHaveLength(0);
  });

  test("a bracket match scored after the cancel gets no results and no reveal", async () => {
    const s = await createSession(w, { template: "single_elimination" });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    // The core's own format for four, so each called match's spot comes in parts (#1606).
    const run = w.matches.runs.get(s.run_id) as RunView;
    run.format = build_format({ kind: "single_elimination", best_of: 1, final_best_of: 1, third_place: false }, 4) as unknown as NonNullable<RunView["format"]>; // prettier-ignore
    await w.matches.lock(s.run_id, true);
    const first = ((await read(s.id)).session as { matches: { id: string }[] }).matches[0]?.id;
    await w.matches.emit(s.run_id, "matches.run.cancelled", { reason: "Power cut." });
    await w.matches.score(s.run_id, first ?? "");
    expect(w.typed("tournament.match.finished")).toHaveLength(0);
    const { rows } = await pool.query(`SELECT m.results, s.reveal FROM tournament_matches m JOIN tournament_sessions s ON s.id = m.session_id WHERE m.id = $1`, [first]); // prettier-ignore
    expect(rows[0]).toMatchObject({ results: null, reveal: null });
  });

  test("another module's runs are not the tournament's", async () => {
    const s = await createSession(w);
    const run = w.matches.runs.get(s.run_id);
    if (run) run.owner = { module: "games", id: s.id };
    await w.matches.emit(s.run_id, "matches.run.locked");
    expect(w.typed("tournament.session.changed")).toHaveLength(0);
  });
});
