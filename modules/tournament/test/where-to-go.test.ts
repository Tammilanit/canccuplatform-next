// The urgent "where to go" (#948, moved from #129): a registered player the bot found not in
// voice at Announce, or missing from the Lock roster of a solo session, and each re-send on the
// people knob, become one personal `tournament.player.where_to_go` each, which Notify's
// `tournament` topic delivers by its rules (contracts/notify.md; Notify's tests hold the DM rules).
import type pg from "pg";
import { deliverAs, tenantEvent } from "@lanstage/kit/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  createSession,
  freshDatabase,
  signUp,
  world,
  type World,
} from "./helpers.js";
import { handleBotEvent } from "../src/where-to-go.js";
import type { RunView } from "../src/types.js";

let pool: pg.Pool;
let w: World;

const runOf = (id: string) => w.matches.runs.get(id) as RunView;
const sent = () => w.typed("tournament.player.where_to_go").map((e) => e.data);

/** The run as matches carries it once it has asked the bot to move people (`rq_<kind>`). */
async function asked(runId: string, id: string) {
  const run = runOf(runId);
  run.requests.push({
    id,
    kind: "moves",
    match_id: null,
    state: "sent",
    sent_at: w.now.toISOString(),
  });
  run.revision += 1;
  await w.matches.emit(runId, "matches.run.changed", { changed: [] });
}

const moved = (ref: string, notInVoice: Record<string, unknown>[], id?: string) => {
  const e = tenantEvent("demo", "bot.voice_members.moved", {
    ref: { module: "matches", id: ref },
    moved: [],
    not_in_voice: notInVoice,
    not_moved: [],
  });
  return deliverAs((x) => handleBotEvent(w.deps, x), id === undefined ? e : { ...e, id });
};

describe.skipIf(!DATABASE_URL)("where to go", () => {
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

  test("Announce: each registered player not in voice gets their team and room, once", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2, label: "5v5" });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    w.matches.makeTeams(s.run_id, 2);
    await asked(s.run_id, "rq_announce");
    const run = runOf(s.run_id);
    const room = { room_key: "team:tm_2", channel_id: "3000", name: "Team 2" };
    const p3 = { ...run.entrants[2], team: "Team 2", room };
    const stranger = {
      user_id: null,
      discord_user_id: "999",
      name: "No Account",
      team: "Team 2",
      room,
    };
    await moved("rq_announce", [p3, stranger], "ev_moved_1");
    await moved("rq_announce", [p3, stranger], "ev_moved_1");
    expect(sent()).toEqual([
      expect.objectContaining({
        session: expect.objectContaining({ id: s.id, name: "Demo Game 5v5" }) as unknown,
        reason: "announce",
        user_ids: ["u_p3"],
        person: expect.objectContaining({ user_id: "u_p3", name: "Player 3" }) as unknown,
        team: "Team 2",
        room: { room_key: "team:tm_2", name: "Team 2" },
        match_id: null,
      }),
    ]);
  });

  test("a move to the lobby tells nobody: only an announce is urgent", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2");
    await asked(s.run_id, "rq_lobby");
    const run = runOf(s.run_id);
    await moved("rq_lobby", [
      {
        ...run.entrants[0],
        team: null,
        room: { room_key: "lobby", channel_id: "1", name: "Lobby" },
      },
    ]);
    expect(sent()).toEqual([]);
  });

  test("another run's request, or another module's, is not ours", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2");
    const run = runOf(s.run_id);
    await moved("rq_unknown", [{ ...run.entrants[0], team: "Team 1", room: null }]);
    expect(sent()).toEqual([]);
  });

  test("the bot's second answer with nobody missing empties the match's rows (#948)", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    w.matches.makeTeams(s.run_id, 2);
    await asked(s.run_id, "rq_again");
    const p3 = { ...runOf(s.run_id).entrants[2], team: "Team 2", room: null };
    await moved("rq_again", [p3]);
    const rows = async () =>
      (await pool.query(`SELECT not_in_voice FROM tournament_sessions WHERE id = $1`, [s.id])).rows[0] as { not_in_voice: unknown[] }; // prettier-ignore
    expect((await rows()).not_in_voice).toHaveLength(1);
    await moved("rq_again", []);
    expect((await rows()).not_in_voice).toEqual([]);
  });

  // #1253: a lobby move's answer carries no team: it says nothing of who is missing from a team.
  test("a lobby move's answer for an announced match keeps its not-in-voice rows", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    w.matches.makeTeams(s.run_id, 2);
    await asked(s.run_id, "rq_announce");
    await asked(s.run_id, "rq_lobby");
    const run = runOf(s.run_id);
    await moved("rq_announce", [{ ...run.entrants[2], team: "Team 2", room: null }]);
    const rows = async () =>
      (await pool.query(`SELECT not_in_voice FROM tournament_sessions WHERE id = $1`, [s.id])).rows[0] as { not_in_voice: unknown[] }; // prettier-ignore
    expect((await rows()).not_in_voice).toHaveLength(1);
    const lobby = { room_key: "lobby", channel_id: "1", name: "Lobby" };
    const e = tenantEvent("demo", "bot.voice_members.moved", {
      ref: { module: "matches", id: "rq_lobby" },
      moved: [{ ...run.entrants[0], team: null, room: lobby }],
      not_in_voice: [],
      not_moved: [],
    });
    await deliverAs((x) => handleBotEvent(w.deps, x), e);
    expect((await rows()).not_in_voice).toHaveLength(1);
  });

  test("an answer that knows no room for the key still tells the player, with room null", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    w.matches.makeTeams(s.run_id, 2);
    await asked(s.run_id, "rq_noroom");
    await moved("rq_noroom", [{ ...runOf(s.run_id).entrants[2], team: "Team 2", room: null }]);
    // Notify's topic then sends its room-less text (contracts/notify.md).
    expect(sent()).toEqual([
      expect.objectContaining({ user_ids: ["u_p3"], team: "Team 2", room: null }),
    ]);
  });

  test("a late answer after the session was cancelled keeps no presence data", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    w.matches.makeTeams(s.run_id, 2);
    await asked(s.run_id, "rq_late");
    runOf(s.run_id).state = "cancelled";
    await w.matches.emit(s.run_id, "matches.run.cancelled", { reason: "No server." });
    await moved("rq_late", [{ ...runOf(s.run_id).entrants[2], team: "Team 2", room: null }]);
    const { rows } = await pool.query(
      `SELECT status, not_in_voice FROM tournament_sessions WHERE id = $1`,
      [s.id],
    );
    expect(rows[0]).toEqual({ status: "cancelled", not_in_voice: [] });
  });

  test("the people knob's re-send: the message again, with the room's name", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2");
    await w.matches.emit(s.run_id, "matches.run.rooms_requested", {
      run_id: s.run_id,
      rooms: [{ room_key: "team:tm_1", name: "Team 1", team_id: "tm_1" }],
    });
    const p1 = runOf(s.run_id).entrants[0];
    await w.matches.emit(s.run_id, "matches.run.messages_requested", {
      run_id: s.run_id,
      request_id: "rq_msg",
      match_id: null,
      messages: [{ person: p1, team: "Team 1", to: { room_key: "team:tm_1", channel_id: null } }],
    });
    expect(sent()).toEqual([
      expect.objectContaining({
        reason: "resend",
        user_ids: ["u_p1"],
        team: "Team 1",
        room: { room_key: "team:tm_1", name: "Team 1" },
      }),
    ]);
  });

  test("a solo session's Lock roster: who is missing is told the lobby", async () => {
    const s = await createSession(w, { label: "Heat" });
    await signUp(w, s.id, "p1", "p2");
    await w.matches.emit(s.run_id, "matches.run.rooms_requested", {
      run_id: s.run_id,
      rooms: [{ room_key: "lobby", name: "Demo Game lobby", team_id: null }],
    });
    const [a, b] = runOf(s.run_id).entrants;
    const roster = (kind: string) => ({
      run_id: s.run_id,
      roster: {
        id: `ro_${kind}`,
        kind,
        source: "bot",
        captured_at: w.now.toISOString(),
        rows: [
          { entrant_id: a?.id, person: a, status: "present", room_key: "lobby" },
          { entrant_id: b?.id, person: b, status: "missing", room_key: null },
        ],
      },
    });
    await w.matches.emit(s.run_id, "matches.run.roster_captured", roster("lobby"));
    expect(sent()).toEqual([]);
    await w.matches.emit(s.run_id, "matches.run.roster_captured", roster("lock"));
    expect(sent()).toEqual([
      expect.objectContaining({
        reason: "lock",
        user_ids: ["u_p2"],
        team: null,
        room: { room_key: "lobby", name: "Demo Game lobby" },
      }),
    ]);
  });

  test("a late lobby roster after the session finished keeps no names", async () => {
    const s = await createSession(w, { label: "Heat" });
    await signUp(w, s.id, "p1", "p2");
    await w.matches.lock(s.run_id);
    await w.matches.settle(s.run_id);
    const [a] = runOf(s.run_id).entrants;
    await w.matches.emit(s.run_id, "matches.run.roster_captured", {
      run_id: s.run_id,
      roster: {
        id: "ro_late",
        kind: "lobby",
        source: "bot",
        captured_at: w.now.toISOString(),
        rows: [{ entrant_id: a?.id, person: a, status: "present", room_key: "lobby" }],
      },
    });
    const { rows } = await pool.query(
      `SELECT status, lobby_roster FROM tournament_sessions WHERE id = $1`,
      [s.id],
    );
    expect(rows[0]).toEqual({ status: "finished", lobby_roster: null });
  });
});
