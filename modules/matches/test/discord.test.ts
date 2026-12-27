// The Discord work as events (contracts/matches.md): what each button asks of the bot, its
// answers read back, roster snapshots, and the manual path while the bot is down (E3).
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { FakeBot } from "./fake-bot.js";
import {
  DATABASE_URL,
  TRUNCATE,
  createRun,
  errorCode,
  freshDatabase,
  json,
  players,
  runOf,
  world,
  type RunJson,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;
let bot: FakeBot;

interface Roster {
  kind: string;
  source: string;
  rows: { entrant_id: string | null; status: string; person: { name: string } }[];
}

describe.skipIf(!DATABASE_URL)("the Discord work", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    bot = new FakeBot(w);
  });

  const post = (path: string, body: unknown = {}) =>
    w.call("mika", "POST", `/api/matches/runs/${path}`, body);
  const rosters = async (run: string) =>
    json(await w.call("mika", "GET", `/api/matches/runs/${run}/rosters`)).rosters as Roster[];
  const read = async (run: string) =>
    runOf(await w.call("mika", "GET", `/api/matches/runs/${run}`));

  /** A run of 4 players in teams of 2, made and ready to announce. */
  async function teamsRun(): Promise<RunJson> {
    const run = await createRun(w, { mode: "team_best_of_n", team_size: 2, entrants: players(4) });
    await post(`${run.id}/teams/build`, { how: "random" });
    return runOf(await post(`${run.id}/steps/make_teams`));
  }

  test("the lobby, the move and the roster: requests out, the bot's answers read back", async () => {
    const run = await createRun(w, { entrants: players(3) });
    for (const p of players(2)) bot.inVoice.set(p.discord_user_id, p);
    bot.strangers.push({ user_id: null, discord_user_id: "199999999999999999", name: "Walk-in" });

    await w.internal("POST", `/internal/matches/runs/${run.id}/lobby`, {});
    await bot.answer();
    expect((await read(run.id)).rooms.map((r) => r.room_key)).toEqual(["lobby"]);

    await post(`${run.id}/steps/move_to_lobby`);
    const moves = w.events().find((e) => e.type === "matches.run.moves_requested");
    expect(moves?.data).toMatchObject({ urgent: false, run_id: run.id });
    expect((moves?.data.moves as { to: { channel_id: string } }[])[0]?.to.channel_id).toMatch(/^3/);

    await post(`${run.id}/steps/take_roster`);
    await bot.answer();
    const [lobby] = await rosters(run.id);
    expect(lobby).toMatchObject({ kind: "lobby", source: "bot" });
    expect(lobby?.rows.map((r) => r.status)).toEqual(["present", "present", "missing", "possible"]);
    expect(lobby?.rows[3]?.person.name).toBe("Walk-in");
    const after = await read(run.id);
    expect(after.requests.every((q) => q.state === "answered")).toBe(true);
    // A walk-in is never signed up by the roster.
    expect(after.entrants).toHaveLength(3);
    const captured = w.events().find((e) => e.type === "matches.run.roster_captured");
    expect(captured?.data).toMatchObject({ run_id: run.id, roster: { kind: "lobby" } });
  });

  test("announce: team rooms made, people moved, an urgent DM to those not in voice", async () => {
    const run = await teamsRun();
    const [p1] = players(1);
    if (p1) bot.inVoice.set(p1.discord_user_id, p1);
    await post(`${run.id}/steps/announce`);
    await bot.answer();
    expect(bot.answered).toEqual(["matches.run.rooms_requested", "matches.run.moves_requested"]);
    expect(bot.dms).toHaveLength(3);
    const after = await read(run.id);
    expect(after.rooms.map((r) => r.room_key).sort()).toEqual(
      run.teams.map((t) => `team:${t.id}`).sort(),
    );
  });

  test("Lock takes a roster of the team rooms; a duplicate answer changes nothing", async () => {
    const run = await teamsRun();
    for (const p of players(4)) bot.inVoice.set(p.discord_user_id, p);
    await post(`${run.id}/steps/announce`);
    await post(`${run.id}/steps/lock_and_start`);
    const ask = w.events().find((e) => e.type === "matches.run.roster_requested");
    expect(ask?.data).toMatchObject({ kind: "lock" });
    expect((ask?.data.channels as unknown[]).length).toBe(2);
    await bot.answer();
    const answer = {
      ref: { module: "matches", id: ask?.data.request_id },
      captured_at: w.now.toISOString(),
      channels: [],
    };
    const { handleBotEvent } = await import("../src/answers.js");
    const { deliverAs, tenantEvent } = await import("@lanstage/kit/testing");
    await deliverAs(
      (e) => handleBotEvent(w.deps, e),
      tenantEvent("demo", "bot.voice_roster.captured", answer),
    );
    const list = await rosters(run.id);
    expect(list.map((r) => r.kind)).toEqual(["lock"]);
    expect(list[0]?.rows.every((r) => r.status === "present")).toBe(true);
  });

  test("a down bot: every step still goes, the roster by hand, ask the bot again", async () => {
    const run = await createRun(w, { entrants: players(3) });
    // Nobody answers: the steps never wait for the bot.
    for (const s of ["move_to_lobby", "take_roster", "lock_and_start", "start_scoring"]) {
      expect((await post(`${run.id}/steps/${s}`)).statusCode).toBe(200);
    }
    const pending = (await read(run.id)).requests.filter((q) => q.state === "sent");
    expect(pending.map((q) => q.kind)).toEqual(["moves", "roster", "roster"]);

    const [a, b] = (await read(run.id)).entrants;
    const manual = await post(`${run.id}/rosters`, {
      kind: "lock",
      present: [a?.id, b?.id],
      possible: ["Walk-in"],
    });
    expect(manual.statusCode).toBe(200);
    const byHand = (await rosters(run.id)).find((r) => r.source === "manual");
    expect(byHand?.rows.map((r) => r.status)).toEqual([
      "present",
      "present",
      "missing",
      "possible",
    ]);

    const roster = pending.find((q) => q.kind === "roster");
    const before = w.events().length;
    await post(`${run.id}/requests/${roster?.id ?? ""}/retry`);
    const again = w
      .events()
      .slice(before)
      .find((e) => e.type === "matches.run.roster_requested");
    expect(again?.data.request_id).toBe(roster?.id);
    await bot.answer();
    expect((await read(run.id)).requests.find((q) => q.id === roster?.id)?.state).toBe("answered");
  });

  test("an answer from another event's bot never reaches this run", async () => {
    const run = await createRun(w, { entrants: players(3) });
    await post(`${run.id}/steps/take_roster`);
    const ask = w.events().find((e) => e.type === "matches.run.roster_requested");
    const { handleBotEvent } = await import("../src/answers.js");
    const { deliverAs, tenantEvent } = await import("@lanstage/kit/testing");
    const data = {
      ref: { module: "matches", id: ask?.data.request_id },
      captured_at: w.now.toISOString(),
      channels: [],
    };
    await deliverAs(
      (e) => handleBotEvent(w.deps, e),
      tenantEvent("two", "bot.voice_roster.captured", data),
    );
    expect(await rosters(run.id)).toEqual([]);
    expect(errorCode(await post(`nope/steps/take_roster`))).toBe("not_found");
  });

  test("re-send one player's urgent message", async () => {
    const run = await teamsRun();
    const entrant = run.entrants[0]?.id;
    await post(`${run.id}/messages`, { entrant_id: entrant });
    const msg = w.events().find((e) => e.type === "matches.run.messages_requested");
    expect(msg?.data).toMatchObject({ messages: [{ person: { name: "Player 1" } }] });
  });

  /** The names of the rooms each `rooms_requested` asked for, in order. */
  const asked = () =>
    w
      .events()
      .filter((e) => e.type === "matches.run.rooms_requested")
      .flatMap((e) => (e.data.rooms as { name: string }[]).map((r) => r.name));

  test("the lobby is named in the event's language; one already open keeps its name (#1666)", async () => {
    let lang = "fi";
    w = await world(pool, { language: () => Promise.resolve(lang) });
    bot = new FakeBot(w);
    const fi = await createRun(w, { entrants: players(3) });
    await w.internal("POST", `/internal/matches/runs/${fi.id}/lobby`, {});
    expect(asked()).toEqual(["Demo Game: puhekanava"]);
    await bot.answer();
    expect((await read(fi.id)).rooms.map((r) => r.name)).toEqual(["Demo Game: puhekanava"]);

    lang = "en";
    await post(`${fi.id}/lobby`);
    expect((await read(fi.id)).rooms.map((r) => r.name)).toEqual(["Demo Game: puhekanava"]);
    const en = await createRun(w, { entrants: players(3) });
    await post(`${en.id}/lobby`);
    expect(asked()).toEqual(["Demo Game: puhekanava", "Demo Game lobby"]);
  });

  test("the lobby is named in English while the event's language cannot be read (#1666)", async () => {
    w = await world(pool, { language: () => Promise.reject(new Error("admin is down")) });
    const run = await createRun(w, { entrants: players(3) });
    expect((await post(`${run.id}/lobby`)).statusCode).toBe(200);
    expect(asked()).toEqual(["Demo Game lobby"]);
  });

  test("Score ready and Cancel let the rooms go", async () => {
    const run = await createRun(w, { entrants: players(3) });
    await w.internal("POST", `/internal/matches/runs/${run.id}/lobby`, {});
    await bot.answer();
    await post(`${run.id}/cancel`, {});
    const released = w.events().find((e) => e.type === "matches.run.rooms_released");
    expect(released?.data).toMatchObject({ reason: "cancelled" });
    expect((released?.data.channel_ids as string[]).length).toBe(1);
  });

  test("the bot's backstop names the run: its listed rooms are forgotten", async () => {
    const run = await createRun(w, { entrants: players(3) });
    await w.internal("POST", `/internal/matches/runs/${run.id}/lobby`, {});
    await bot.answer();
    const [lobby] = (await read(run.id)).rooms;
    const backstop = (tenant: string, id: string) =>
      bot.send(
        "bot.voice_channels.removed",
        { ref: { module: "matches", id }, channel_ids: [lobby?.channel_id], reason: "backstop" },
        tenant,
      );
    await backstop("two", run.id); // another event's bot
    await backstop("demo", "run_nope");
    expect((await read(run.id)).rooms).toHaveLength(1);

    await backstop("demo", run.id);
    const after = await read(run.id);
    expect(after.rooms).toEqual([]);
    expect(after.requests.every((q) => q.state === "answered")).toBe(true);
    await backstop("demo", run.id); // delivered again
    expect((await read(run.id)).rooms).toEqual([]);
  });

  test("who was in voice but not moved stays in the answer", async () => {
    const run = await teamsRun();
    const [p1, p2] = players(2);
    for (const p of [p1, p2]) if (p) bot.inVoice.set(p.discord_user_id, p);
    if (p2) bot.stuck.add(p2.discord_user_id);
    await post(`${run.id}/steps/announce`);
    await bot.answer();
    const { rows } = await pool.query(
      `SELECT answer FROM matches_requests WHERE run_id = $1 AND kind = 'moves'`,
      [run.id],
    );
    const answer = (rows[0] as { answer: Record<string, { name: string }[]> }).answer;
    expect(answer.moved?.map((p) => p.name)).toEqual(["Player 1"]);
    expect(answer.not_moved?.map((p) => p.name)).toEqual(["Player 2"]);
    expect(answer.not_in_voice).toHaveLength(2);
    // The crew's view lists them with their team and room, so they can be moved by hand.
    const moves = (await read(run.id)).requests.find((q) => q.kind === "moves");
    const stuck = run.entrants.find((e) => e.name === "Player 2")?.id;
    const team = run.teams.find((t) => t.members.some((m) => m.entrant_id === stuck));
    expect(moves?.not_moved).toMatchObject([
      { name: "Player 2", team: team?.name, room: { room_key: `team:${team?.id}` } },
    ]);
  });
});
