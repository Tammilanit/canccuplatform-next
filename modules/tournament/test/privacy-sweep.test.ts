// The privacy sweep (#1010): one person, seeded through the module's real flows as player, walk-in
// and crew, then `DELETE /api/tournament/me`. Every text and jsonb column of the schema (read from
// information_schema by the kit, never a hand list) is searched for their user id, Discord id,
// name and in-game names, so a column added later is covered without editing this test.
// A new shape of personal data (a name with odd characters, a name the person had before, a row
// keyed by it) is added to this seed, not tested one by one: the sweep then holds every place it
// reaches.
import type pg from "pg";
import type { LightMyRequestResponse } from "fastify";
import { ServiceIdentity } from "@lanstage/kit";
import { deliverAs, findStoredValues, tenantEvent } from "@lanstage/kit/testing";
import type { StoredValue } from "@lanstage/kit/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  SERVICE_KEY,
  TRUNCATE,
  at,
  createSession,
  discordOf,
  freshDatabase,
  grantRights,
  json,
  NAMES,
  nameOf,
  signUp,
  world,
  type World,
} from "./helpers.js";
import { CREW, RUN_MANAGE, RUN_READ, SETTINGS } from "../src/http.js";
import type { RunView } from "../src/types.js";
import { handleBotEvent } from "../src/where-to-go.js";
import { fileOf, multipart, share } from "./footage-world.js";
import { lockRoster, lockedHeat, player, png, runOf, sideOf, upload } from "./scoring-world.js";

const WHO = "p4242";
// Capitals outside ASCII, which Postgres's lower() leaves as they are under a C collation (#1021):
// the sweep runs on such a database, and looks for each name lowercased too.
NAMES[WHO] = "Äijä Pöllö";
const PERSON = { user_id: `u_${WHO}`, discord_user_id: discordOf(WHO), name: nameOf(WHO) };
// Personal data too (contracts/README.md, Privacy), and unlike any other text the seed stores.
const GAME_NAME = "ÖRKKI_Q42";
// Their in-game name before it: jsonb's text escapes its quote and backslash, so the sweep looks
// for that escaped form too.
const OLD_NAME = 'Ze"ph\\yr';
const OLD_NAMES = [OLD_NAME, JSON.stringify(OLD_NAME).slice(1, -1)];
const VALUES = [
  ...new Set(
    [PERSON.user_id, PERSON.discord_user_id, PERSON.name, GAME_NAME, ...OLD_NAMES].flatMap((v) => [
      v,
      v.toLowerCase(),
    ]),
  ),
];

let pool: pg.Pool;
let w: World;

const ok = async (r: Promise<LightMyRequestResponse>, status = 200) => {
  const got = await r;
  expect(got.statusCode, got.body).toBe(status);
  return got;
};

/** A team session, announced, with the person not in voice and missing from the lobby. */
async function teamSession() {
  const s = await createSession(w, { mode: "team_best_of_n", team_size: 2, label: "Teams" });
  await signUp(w, s.id, WHO, "p1", "p2", "p3");
  w.matches.makeTeams(s.run_id, 2);
  const run = w.matches.runs.get(s.run_id) as RunView;
  run.requests.push({ id: "rq_announce", kind: "moves", match_id: null, state: "sent", sent_at: w.now.toISOString() }); // prettier-ignore
  run.revision += 1;
  await w.matches.emit(s.run_id, "matches.run.changed", { changed: [] });
  const room = { room_key: "team:tm_1", channel_id: "3000", name: "Team 1" };
  const me = run.entrants.find((e) => e.user_id === PERSON.user_id);
  const moved = tenantEvent("demo", "bot.voice_members.moved", {
    ref: { module: "matches", id: "rq_announce" },
    moved: [],
    not_in_voice: [{ ...me, team: "Team 1", room }],
    not_moved: [],
  });
  await deliverAs((e) => handleBotEvent(w.deps, e), moved);
  await w.matches.emit(s.run_id, "matches.run.roster_captured", {
    run_id: s.run_id,
    roster: {
      id: "ro_lobby",
      kind: "lobby",
      source: "bot",
      captured_at: w.now.toISOString(),
      rows: run.entrants.map((e) => ({
        entrant_id: e.id,
        person: { user_id: e.user_id, discord_user_id: e.discord_user_id, name: e.name },
        status: e.user_id === PERSON.user_id ? "missing" : "present",
        room_key: "lobby",
      })),
    },
  });
  return s;
}

/** A solo heat the person plays, whose score screen shows them as `name`; read, not yet scored. */
async function readHeat(name: string) {
  const { s, base } = await lockedHeat(w, [WHO, "p1", "p2"]);
  lockRoster(w, s, [WHO, "p1", "p2"]);
  w.reader.screen = { players: [player(name, 1), player("Player 1", 2), player("Player 2", 3)], teams: [] }; // prettier-ignore
  const sent = json(await ok(upload(w, WHO, `${base}/score-screens`, await png()), 201)).screen as {
    id: string;
  };
  await ok(w.call(WHO, "POST", `/api/tournament/score-screens/${sent.id}/read`, {}));
  const sides = [WHO, "p1", "p2"].map((p) => sideOf(w, s, p)) as [string, string, string];
  return { base, sides };
}

/**
 * The person's earlier in-game name, before `scoredHeat` links the one the game keeps. The person
 * turns the reader on and sets its key. In the first heat nobody links the name: its row, keyed by
 * the name (`s:<name>`), is skipped. In the second the crew link it to the person. Another crew
 * member presses Score ready on both, so their saved answers show the name.
 */
async function earlierName() {
  await ok(w.call(WHO, "PUT", "/api/tournament/reader", { enabled: true }));
  await ok(w.call(WHO, "PUT", "/api/tournament/reader/key", { api_key: "sk-test-key-0123456789-abcd" })); // prettier-ignore
  const first = await readHeat(OLD_NAME);
  await ok(
    w.call(WHO, "PUT", `${first.base}/scoring`, {
      rows: { [`e:${first.sides[0]}`]: { status: "played" }, [`s:${OLD_NAME.toLowerCase()}`]: { status: "skip" } }, // prettier-ignore
      games: [first.sides],
    }),
  );
  await ok(w.call("mika", "POST", `${first.base}/scoring/ready`, {}));
  const second = await readHeat(OLD_NAME);
  await ok(
    w.call(WHO, "PUT", `${second.base}/scoring`, {
      links: { [OLD_NAME.toLowerCase()]: PERSON.user_id },
      games: [second.sides],
    }),
  );
  await ok(w.call("mika", "POST", `${second.base}/scoring/ready`, {}));
}

/**
 * A solo heat the person plays, sends a score screen to, and scores and corrects as crew. Another
 * crew member presses Score ready, so their saved answer shows the person's in-game name. Its link
 * makes this name the one the game keeps for the person.
 */
async function scoredHeat() {
  const { s, base } = await lockedHeat(w, [WHO, "p1", "p2"]);
  lockRoster(w, s, [WHO, "p1", "p2"]);
  w.reader.screen = {
    players: [player(GAME_NAME, 1, { kills: 7 }), player("Player 1", 2), player("Player 2", 3)],
    teams: [],
  };
  const sent = json(await ok(upload(w, WHO, `${base}/score-screens`, await png()), 201)).screen as {
    id: string;
  };
  // A crew member's own screen is saved as sent: no decision to take.
  await ok(w.call(WHO, "POST", `/api/tournament/score-screens/${sent.id}/read`, {}));
  const [me, a, b] = [WHO, "p1", "p2"].map((p) => sideOf(w, s, p)) as [string, string, string];
  await ok(
    w.call(WHO, "PUT", `${base}/scoring`, {
      links: { [GAME_NAME.toLowerCase()]: PERSON.user_id },
      games: [[me, a, b]],
      awards: [{ key: `e:${me}`, award_id: null, name: "MVP", points: 1 }],
    }),
  );
  expect((await ok(w.call("mika", "POST", `${base}/scoring/ready`, {}))).body).toContain(GAME_NAME);
  await ok(
    w.call(WHO, "POST", `/api/tournament/sessions/${s.id}/corrections`, {
      reason: "The screen was misread",
      players: [
        { user_id: PERSON.user_id, rank: 2 },
        { user_id: "u_p1", rank: 1 },
      ],
    }),
  );
  return s;
}

/**
 * A solo heat of others whose score screen shows the person's in-game name: they sat in for a
 * player. Nobody links the name, so its row is keyed by it, and the crew's saved answer holds the
 * person by that name, never by their id.
 */
async function satIn() {
  const { s, base } = await lockedHeat(w, ["p1", "p2", "p3"]);
  lockRoster(w, s, ["p1", "p2", "p3"]);
  w.reader.screen = { players: [player("Player 1", 1), player(GAME_NAME, 2), player("Player 3", 3)], teams: [] }; // prettier-ignore
  const shot = await ok(upload(w, "mika", `${base}/score-screens`, await png()), 201);
  const sent = json(shot).screen as { id: string };
  await ok(w.call("mika", "POST", `/api/tournament/score-screens/${sent.id}/read`, {}));
  const sides = ["p1", "p2", "p3"].map((p) => sideOf(w, s, p));
  await ok(
    w.call("mika", "PUT", `${base}/scoring`, {
      rows: { [`e:${sides[1]}`]: { status: "played" }, [`s:${GAME_NAME.toLowerCase()}`]: { status: "skip" } }, // prettier-ignore
      games: [sides],
    }),
  );
  await ok(w.call("mika", "POST", `${base}/scoring/ready`, {}));
}

/** A solo heat of others where the person walks in, is scored from the Lock roster, and scores it. */
async function walkIn() {
  const { s, base } = await lockedHeat(w, ["p1", "p2", "p3"]);
  lockRoster(w, s, ["p1", "p2", "p3"], [WHO]);
  const [a, b, c] = ["p1", "p2", "p3"].map((p) => sideOf(w, s, p)) as [string, string, string];
  const key = `p:${PERSON.user_id}`;
  await ok(
    w.call("mika", "PUT", `${base}/scoring`, {
      placed: [key, a, b, c],
      rows: { [key]: { status: "played" } },
      awards: [{ key, award_id: null, name: "Best play", points: 1 }],
    }),
  );
  // The person presses Score ready, so the sheet names them as its last editor.
  await ok(w.call(WHO, "POST", `${base}/scoring/ready`, {}));
  return s;
}

/** The season's end: a tie-break and the finalists the person confirms, and a photo. */
async function finals(tournament: string) {
  const t = `/api/tournament/tournaments/${tournament}`;
  await ok(w.call(WHO, "PUT", `${t}/tie-break`, { user_ids: [PERSON.user_id, "u_p1"] }));
  await ok(w.call(WHO, "PUT", `${t}/finalists`, { user_ids: [PERSON.user_id, "u_p1"] }));
  await ok(
    w.app.inject({
      method: "PUT",
      url: `${t}/photos/moment`,
      headers: { host: "demo.test", cookie: `lanstage_session=${WHO}`, "content-type": "image/png", "idempotency-key": "photo-0001" }, // prettier-ignore
      payload: await png(),
    }),
  );
  const screen = new ServiceIdentity({ module: "screen", key: SERVICE_KEY });
  const feed = await w.app.inject({
    method: "GET",
    url: "/internal/tournament/screen?tenant_id=demo",
    headers: { host: "tournament:8080", ...screen.headers("tournament") },
  });
  expect(feed.body).toContain(PERSON.name);
}

/** Sign-up still open, and a closed session the person asks to join and decides on for another. */
async function signUps() {
  const open = await createSession(w, { label: "Later" });
  await signUp(w, open.id, WHO);
  const closed = await createSession(w, {
    label: "Closed",
    starts_at: at(30).toISOString(),
    registration_closes_at: at(-1).toISOString(),
  });
  const path = `/api/tournament/sessions/${closed.id}`;
  await ok(w.call(WHO, "PUT", `${path}/interest/me`, {}));
  await ok(w.call(WHO, "POST", `${path}/join-requests`, {}), 201);
  const other = json(await ok(w.call("p5", "POST", `${path}/join-requests`, {}), 201));
  const id = (other.join_request as { id: string }).id;
  await ok(w.call(WHO, "POST", `/api/tournament/join-requests/${id}/decide`, { decision: "decline" })); // prettier-ignore
}

/**
 * Footage (#951): the person sends a photo tagging another player, is tagged in one, approves it
 * as crew, and posts a clip in #tournaments the bot hands in under their Discord id.
 */
async function footage(session: string) {
  const sent = await share(w, WHO, [
    { name: "session_id", value: session },
    { name: "tagged", value: "u_p1" },
    fileOf("mine.png", await png(), "image/png"),
  ]);
  expect(sent.statusCode, sent.body).toBe(201);
  const tagged = json(
    await ok(
      share(w, "p1", [
        { name: "session_id", value: session },
        { name: "tagged", value: PERSON.user_id },
        fileOf("theirs.png", await png(), "image/png"),
      ]),
      201,
    ),
  ).footage as { id: string };
  await ok(w.call(WHO, "PUT", `/api/tournament/footage/${tagged.id}`, { state: "approved" }));
  const bot = new ServiceIdentity({ module: "bot", key: SERVICE_KEY });
  const body = multipart([
    { name: "source", value: "discord" },
    { name: "source_ref", value: "1300000000000004242" },
    { name: "discord_user_id", value: PERSON.discord_user_id },
    { name: "session_id", value: session },
    fileOf("clip.png", await png(), "image/png"),
  ]);
  const posted = await w.app.inject({
    method: "POST",
    url: "/internal/tournament/footage?tenant_id=demo",
    headers: { host: "tournament:8080", "content-type": body.type, ...bot.headers("tournament") },
    payload: body.payload,
  });
  expect(posted.statusCode, posted.body).toBe(201);
}

const where = (hits: StoredValue[]) =>
  [...new Set(hits.map((h) => `${h.table}.${h.column}`))].sort();

/**
 * Where the export shows each place the person is stored: an export section, and for a crew
 * member's act its `crew_actions` entry. A place the sweep finds that is in neither list fails the
 * export test, so a new column gets a decision: export it, or say here why not.
 */
const EXPORTED: Record<string, string> = {
  "tournament_registrations.user_id": "registrations",
  "tournament_registrations.discord_user_id": "registrations",
  "tournament_registrations.name": "registrations",
  // A run's entrants are the sign-ups; matches' own export holds the run.
  "tournament_sessions.run": "registrations",
  "tournament_sessions.lobby_roster": "presence",
  "tournament_sessions.not_in_voice": "presence",
  "tournament_interests.user_id": "interests",
  "tournament_interests.discord_user_id": "interests",
  "tournament_interests.name": "interests",
  "tournament_join_requests.user_id": "join_requests",
  "tournament_join_requests.discord_user_id": "join_requests",
  "tournament_join_requests.name": "join_requests",
  "tournament_join_requests.decided_by_user_id": "crew_actions:join_request.decided",
  "tournament_points.user_id": "results",
  "tournament_points.discord_user_id": "results",
  "tournament_points.name": "results",
  "tournament_points.side_name": "results",
  // Copies of the result the points hold: the session's, the match's, the reveal, each version
  // and the sheets' rows (a walk-in's too) that Score ready turned into the points.
  "tournament_sessions.results": "results",
  "tournament_sessions.reveal": "results",
  "tournament_matches.results": "results",
  "tournament_result_versions.results": "results",
  "tournament_sheets.decisions": "results",
  "tournament_sheets.published": "results",
  "tournament_sheets.updated_by_user_id": "crew_actions:sheet.updated",
  "tournament_result_versions.actor_user_id": "crew_actions:result.version",
  "tournament_result_versions.actor_name": "crew_actions:result.version",
  "tournament_game_names.user_id": "game_names",
  "tournament_game_names.name": "game_names",
  // The name as the code keys it (lower case, migration 012): the export shows the name.
  "tournament_game_names.name_key": "game_names",
  // A score screen's read names the person by their in-game name, which game_names shows.
  "tournament_screens.read": "game_names",
  "tournament_screens.uploaded_by_user_id": "score_screens",
  "tournament_screens.uploaded_by_name": "score_screens",
  "tournament_finalists.user_id": "finalists",
  "tournament_finalists.name": "finalists",
  "tournament_finalists.confirmed_by_user_id": "crew_actions:finalists.confirmed",
  "tournament_history.actor_user_id": "history",
  "tournament_history.actor_name": "history",
  "tournament_history.data": "history",
  // A tie-break's order is recorded in the history too.
  "tournament_tournaments.tie_break": "history",
  "tournament_photos.uploaded_by_user_id": "crew_actions:photo.uploaded",
  "tournament_reader.set_by_user_id": "crew_actions:reader_key.set",
  "tournament_reader.set_by_name": "crew_actions:reader_key.set",
  "tournament_footage.user_id": "footage",
  "tournament_footage.discord_user_id": "footage",
  "tournament_footage.name": "footage",
  "tournament_footage.tagged": "footage",
  "tournament_footage.decided_by_user_id": "crew_actions:footage.decided",
};

/** Places the export leaves out on purpose, and why. The delete still clears them. */
const NOT_EXPORTED: Record<string, string> = {
  "tournament_idempotency.caller":
    "a write's key, kept 24 hours so a retry gets the same answer: the person's own requests",
  "tournament_idempotency.body": "that stored answer, which the person was already given",
};

describe.skipIf(!DATABASE_URL)("the privacy sweep", () => {
  let before: StoredValue[] = [];

  beforeAll(async () => {
    pool = await freshDatabase({ collation: "C" });
    await pool.query(TRUNCATE);
    w = await world(pool);
    grantRights(WHO, [SETTINGS, CREW, RUN_READ, RUN_MANAGE, "admin.integrations.write"]);
    const team = await teamSession();
    await earlierName();
    await scoredHeat();
    await satIn();
    const walked = await walkIn();
    expect(runOf(w, walked).entrants.map((e) => e.user_id)).not.toContain(PERSON.user_id);
    await finals(team.tournament_id);
    await footage(team.id);
    await signUps();
    before = await findStoredValues(pool, { tablePrefix: "tournament_", values: VALUES });
  });
  afterAll(async () => {
    await pool.end();
  });

  test("the seed reaches the places the reviews found missing from the delete", () => {
    expect(where(before)).toEqual(
      expect.arrayContaining([
        "tournament_history.data",
        "tournament_tournaments.tie_break",
        "tournament_sheets.updated_by_user_id",
        "tournament_sheets.decisions",
        "tournament_sessions.reveal",
        "tournament_sessions.lobby_roster",
        "tournament_sessions.not_in_voice",
        "tournament_footage.tagged",
        "tournament_footage.decided_by_user_id",
        "tournament_footage.discord_user_id",
      ]),
    );
  });

  test("the seed stores the earlier in-game name, though the game keeps only the new one", () => {
    const old = before.filter((h) => OLD_NAMES.includes(h.value));
    expect(where(old)).toEqual(
      expect.arrayContaining([
        "tournament_screens.read",
        "tournament_sheets.decisions",
        "tournament_sheets.published",
        "tournament_idempotency.body",
      ]),
    );
    expect(where(old)).not.toContain("tournament_game_names.name");
  });

  test("the export shows every place the person is stored", async () => {
    const out = json(await ok(w.call(WHO, "GET", "/api/tournament/me/export")));
    const places = where(before);
    expect(places.filter((p) => !(p in EXPORTED) && !(p in NOT_EXPORTED))).toEqual([]);
    const shown = (p: string) => {
      const [section = "", action] = (EXPORTED[p] ?? "").split(":");
      const rows = out[section];
      if (!Array.isArray(rows) || rows.length === 0) return false;
      return action === undefined || rows.some((r) => (r as { action?: string }).action === action);
    };
    expect(places.filter((p) => p in EXPORTED && !shown(p))).toEqual([]);
    expect(out.presence).toEqual([
      expect.objectContaining({ lobby: "missing", not_in_voice: [expect.objectContaining({ team: "Team 1", room: "Team 1" })] }), // prettier-ignore
    ]);
  });

  test("after the delete no table or column holds the person's id, Discord id, name or in-game name", async () => {
    await ok(w.call(WHO, "DELETE", "/api/tournament/me"), 204);
    const left = await findStoredValues(pool, { tablePrefix: "tournament_", values: VALUES });
    expect(left.map((h) => `${h.table}.${h.column} holds ${h.value}`)).toEqual([]);
    const out = json(await ok(w.call(WHO, "GET", "/api/tournament/me/export")));
    expect(Object.values(out).flat()).toEqual([]);
  });
});
