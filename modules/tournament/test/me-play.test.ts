// The hub's Play tab reads (D10, #948): the caller's own matches with their team and room, and
// the For you summary with the urgent "where to go".
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  at,
  createSession,
  errorCode,
  freshDatabase,
  json,
  signUp,
  world,
  type World,
} from "./helpers.js";
import { build_format } from "@lanstage/tourney-core";
import type { RunView } from "../src/types.js";

let pool: pg.Pool;
let w: World;

const runOf = (id: string) => w.matches.runs.get(id) as RunView;

async function take(runId: string, step: string) {
  const run = runOf(runId);
  const s = run.steps.find((x) => x.step === step);
  if (s !== undefined) {
    s.state = "done";
    s.taken_at = w.now.toISOString();
  }
  run.revision += 1;
  await w.matches.emit(runId, "matches.run.step_taken", { step, match_id: null });
}

describe.skipIf(!DATABASE_URL)("the hub's Play reads", () => {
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

  test("signed out: sign in first; a player in nothing: empty", async () => {
    expect(errorCode(await w.call(null, "GET", "/api/tournament/me/matches"))).toBe(
      "not_signed_in",
    );
    expect(errorCode(await w.call(null, "GET", "/api/tournament/me/summary"))).toBe(
      "not_signed_in",
    );
    expect(json(await w.call("p9", "GET", "/api/tournament/me/matches"))).toEqual({ matches: [] });
    expect(json(await w.call("p9", "GET", "/api/tournament/me/summary"))).toEqual({
      next: null,
      where_to_go: null,
      registered_count: 0,
      open_count: 0,
      closing_soon_count: 0,
      cards: [],
    });
  });

  // #1253: between the close and the schedule's tick the session still says registration_open.
  test("a session whose sign-up close has passed is not closing soon, last call or not", async () => {
    const s = await createSession(w, {
      starts_at: at(60).toISOString(),
      registration_closes_at: at(5).toISOString(),
    });
    expect(json(await w.call("p9", "GET", "/api/tournament/me/summary"))).toMatchObject({
      open_count: 1,
      closing_soon_count: 1,
    });
    await pool.query(`UPDATE tournament_sessions SET last_call_at = $2 WHERE id = $1`, [
      s.id,
      at(0),
    ]);
    w.now = at(6);
    const later = json(await w.call("p9", "GET", "/api/tournament/me/summary"));
    expect(later).toMatchObject({ closing_soon_count: 0 });
  });

  test("my team and room once the teams are made, urgent once the match is called", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2, label: "5v5" });
    const other = await createSession(w, { label: "Later" });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    let summary = json(await w.call("p3", "GET", "/api/tournament/me/summary"));
    expect(summary).toMatchObject({
      next: { session: { id: s.id, name: "Demo Game 5v5" } },
      where_to_go: null,
      registered_count: 1,
      open_count: 1,
    });
    // The hub's For you (#1557; contracts/README.md, Your own things): signed up, nothing known yet.
    const starts = new Date(s.starts_at).toISOString();
    const play = { at: starts, url: "/notify/play" };
    expect(summary.cards).toEqual([
      { key: `session:${s.id}`, title: "You're signed up", text: "Demo Game 5v5", ...play },
    ]);
    // Nothing to tell yet: no team, no room.
    expect(json(await w.call("p3", "GET", "/api/tournament/me/matches"))).toEqual({ matches: [] });
    w.matches.makeTeams(s.run_id, 2);
    await w.matches.emit(s.run_id, "matches.run.rooms_requested", {
      run_id: s.run_id,
      rooms: [
        { room_key: "team:tm_1", name: "Team 1", team_id: "tm_1" },
        { room_key: "team:tm_2", name: "Team 2", team_id: "tm_2" },
      ],
    });
    await take(s.run_id, "make_teams");
    expect(json(await w.call("p3", "GET", "/api/tournament/me/summary")).cards).toEqual([
      { key: `match:${s.id}-m1`, title: "Your match", text: "Team 2 vs Team 1 · Team 2", ...play },
    ]);
    expect(json(await w.call("p3", "GET", "/api/tournament/me/matches"))).toMatchObject({
      matches: [
        {
          session: { id: s.id, name: "Demo Game 5v5" },
          match: { id: `${s.id}-m1`, label: "Demo Game", state: "waiting" },
          team: { name: "Team 2", mates: [{ name: "Player 4" }] },
          room: { name: "Team 2" },
          opponents: [{ name: "Team 1" }],
          urgent: false,
        },
      ],
    });
    await take(s.run_id, "announce");
    const mine = json(await w.call("p3", "GET", "/api/tournament/me/matches")).matches as unknown[];
    expect(mine).toMatchObject([{ match: { state: "called" }, urgent: true }]);
    summary = json(await w.call("p3", "GET", "/api/tournament/me/summary"));
    expect(summary).toMatchObject({
      where_to_go: {
        session_id: s.id,
        session_name: "Demo Game 5v5",
        match_label: "Demo Game",
        team: "Team 2",
        room: "Team 2",
      },
    });
    expect(summary.cards).toMatchObject([{ title: "Your match is called" }]);
    await w.matches.lock(s.run_id);
    await w.matches.settle(s.run_id);
    expect(json(await w.call("p3", "GET", "/api/tournament/me/matches"))).toEqual({ matches: [] });
    expect(json(await w.call("p3", "GET", "/api/tournament/me/summary"))).toMatchObject({
      next: null,
      where_to_go: null,
      registered_count: 0,
      open_count: 1,
      cards: [],
    });
    expect(other.status).toBe("registration_open");
  });

  test("a bracket match announced but not started is called and urgent (#948)", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 1, template: "single_elimination", label: "Cup" }); // prettier-ignore
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    await w.matches.lock(s.run_id, true);
    const run = runOf(s.run_id);
    const mine = run.matches.find((m) => m.sides.some((x) => x.name === "Player 1"));
    if (mine === undefined) throw new Error("no match for Player 1");
    mine.state = "waiting";
    await pool.query(`UPDATE tournament_matches SET called_at = now() WHERE id = $1`, [mine.id]);
    run.revision += 1;
    await w.matches.emit(s.run_id, "matches.run.changed", { changed: [] });
    const got = json(await w.call("p1", "GET", "/api/tournament/me/matches")).matches as unknown[];
    expect(got).toMatchObject([{ match: { id: mine.id, state: "called" }, urgent: true }]);
  });

  // #1657: Notify's Play words a match's name in the reader's language from its spot's parts, as
  // the screens and Moments do (#1606); a match the format does not know keeps its label alone.
  test("my match and the where to go carry the spot's parts beside the English label", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 1, template: "single_elimination", label: "Cup" }); // prettier-ignore
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    runOf(s.run_id).format = build_format({ kind: "single_elimination", best_of: 1, final_best_of: 1, third_place: false }, 4) as unknown as NonNullable<RunView["format"]>; // prettier-ignore
    await w.matches.lock(s.run_id, true);
    const spot = { round_side: "single", round_place: "semi-final", match_number: 1 };
    expect(json(await w.call("p1", "GET", "/api/tournament/me/matches"))).toMatchObject({
      matches: [{ match: { label: "Round 1 · Match 1", ...spot } }],
    });
    expect(json(await w.call("p1", "GET", "/api/tournament/me/summary"))).toMatchObject({
      where_to_go: { match_label: "Round 1 · Match 1", ...spot },
    });
    const heat = await createSession(w, { label: "Heat" });
    await signUp(w, heat.id, "p5", "p6", "p7");
    runOf(heat.run_id).format = build_format({ kind: "heat" }, 3) as unknown as NonNullable<RunView["format"]>; // prettier-ignore
    await w.matches.lock(heat.run_id);
    const one = { round_side: "heat", round_place: null, match_number: null };
    expect(json(await w.call("p5", "GET", "/api/tournament/me/matches"))).toMatchObject({
      matches: [{ match: one }],
    });
    expect(json(await w.call("p5", "GET", "/api/tournament/me/summary"))).toMatchObject({
      where_to_go: one,
    });
    // No format: the label is all there is, and the parts say so.
    runOf(heat.run_id).format = null;
    runOf(heat.run_id).revision += 1;
    await w.matches.emit(heat.run_id, "matches.run.changed", { changed: [] });
    const none = { round_side: null, round_place: null, match_number: null };
    expect(json(await w.call("p5", "GET", "/api/tournament/me/matches"))).toMatchObject({
      matches: [{ match: { label: "Demo Game", ...none } }],
    });
    expect(json(await w.call("p5", "GET", "/api/tournament/me/summary"))).toMatchObject({
      where_to_go: none,
    });
  });

  // A card is the caller's things still to come or going on (contracts/README.md, Your own
  // things): a player knocked out of a bracket that still runs has no match left.
  test("a player out of a running bracket keeps only the session's card, not a match", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 1, template: "single_elimination", label: "Cup" }); // prettier-ignore
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    await w.matches.lock(s.run_id, true);
    const run = runOf(s.run_id);
    const mine = run.matches.find((m) => m.sides.some((x) => x.name === "Player 1"));
    const winner = mine?.sides.find((x) => x.name !== "Player 1");
    if (mine === undefined || winner === undefined) throw new Error("no match for Player 1");
    expect(json(await w.call("p1", "GET", "/api/tournament/me/summary")).cards).toMatchObject([
      { key: `match:${mine.id}`, title: "Your match is called" },
    ]);
    mine.state = "scored";
    mine.winner = winner.side_id;
    run.revision += 1;
    await w.matches.emit(s.run_id, "matches.run.changed", { changed: [] });
    expect(json(await w.call("p1", "GET", "/api/tournament/me/summary")).cards).toEqual([
      {
        key: `session:${s.id}`,
        at: new Date(s.starts_at).toISOString(),
        title: "You're signed up",
        text: "Demo Game Cup",
        url: "/notify/play",
      },
    ]);
  });

  test("solo: no team, the lobby as the room once it opens", async () => {
    const s = await createSession(w, { label: "Heat" });
    await signUp(w, s.id, "p1", "p2");
    await w.matches.emit(s.run_id, "matches.run.rooms_requested", {
      run_id: s.run_id,
      rooms: [{ room_key: "lobby", name: "Demo Game lobby", team_id: null }],
    });
    await w.matches.lock(s.run_id);
    expect(json(await w.call("p1", "GET", "/api/tournament/me/matches"))).toMatchObject({
      matches: [
        {
          match: { state: "playing" },
          team: null,
          room: { name: "Demo Game lobby" },
          opponents: [{ name: "Player 2" }],
          urgent: true,
        },
      ],
    });
  });
});
