// The tournament's pages for scripts/demo-screenshots.mjs (group `tournament`; #127, mockups
// plan-timeline, plan-team-maker, plan-bracket-preview, 08, 14, 21, 22): a Demo Game Cup made by
// the CI session as its lead, a solo warm-up played to its end through matches as the crew, and a
// team session whose teams are made; then the crew's sessions, a session's timeline, the team
// maker, the set-up with its preview and the standings, and the player's My sessions and the
// champions, each at phone and desktop width (amendment 5). A shard of its own: its sessions'
// events reach the screens.
import { randomBytes } from "node:crypto";
import { deflateSync, crc32 } from "node:zlib";
import { request } from "node:http";
import { DEMO_HOST, SCREEN, SESSION, expect } from "../modules/screen/test/stack/client.mjs";
import { DESK, PHONE, firstLine } from "./demo-screenshots-shot.mjs";

const PLAYERS = ["canccu_session=demo-player-1", "canccu_session=demo-player-2", "canccu_session=demo-player-3"];
const GUEST = null;
const SOLO = "<solo>";
const TEAMS = "<teams>";
const LIVE = "<live>";
/** People the crew adds by hand to the warm-up and the team session, so ties, leftovers and pairs show. */
const GUESTS = Array.from({ length: 6 }, (_, i) => [`demo-guest-${i + 1}`, `Player ${i + 5}`]);

/** [name, path, viewport, cookie]: the crew's pages as the CI session, the player's as Player 1. */
const LISTED = [
  ["tournament-crew-phone", "/tournament/crew", PHONE],
  ["tournament-crew-session-phone", `/tournament/crew/sessions/${TEAMS}`, PHONE],
  ["tournament-crew-session-played-phone", `/tournament/crew/sessions/${SOLO}`, PHONE],
  ["tournament-crew-session-live-phone", `/tournament/crew/sessions/${LIVE}`, PHONE],
  ["tournament-crew-setup-solo-phone", `/tournament/crew/sessions/${SOLO}/edit`, PHONE],
  ["tournament-crew-teams-phone", `/tournament/crew/sessions/${TEAMS}/teams`, PHONE],
  ["tournament-crew-setup-phone", `/tournament/crew/sessions/${TEAMS}/edit`, PHONE],
  ["tournament-crew-new-phone", "/tournament/crew/new", PHONE],
  ["tournament-crew-standings-phone", "/tournament/crew/standings", PHONE],
  ["tournament-crew-settings-phone", "/tournament/crew/settings", PHONE],
  ["tournament-my-sessions-phone", "/tournament/", PHONE, PLAYERS[0]],
  ["tournament-my-sessions-guest-phone", "/tournament/", PHONE, GUEST],
  ["tournament-standings-phone", "/tournament/standings", PHONE, GUEST],
  ["tournament-champions-phone", "/tournament/champions", PHONE, GUEST],
];
/** Every page at both widths: a phone shot gets its desk twin next. */
export const SHOTS = LISTED.flatMap((s) => [s, [s[0].replace(/-phone$/, ""), s[1], DESK, ...s.slice(3)]]);

export function tournamentListed(at) {
  return SHOTS.map(([name, path, { width, height }]) => `  ${name}.png  ${at(path)}  (${width}×${height}, the demo cup)`);
}

/** A call through Caddy as the CI session (or `cookie`), each write with a fresh key. */
function api(method, path, body, cookie = SESSION) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = request(
      {
        ...SCREEN,
        method,
        path,
        timeout: 10_000,
        headers: {
          host: DEMO_HOST,
          cookie,
          ...(method === "GET" ? {} : { "idempotency-key": randomBytes(12).toString("base64url") }),
          ...(payload === undefined ? {} : { "content-type": "application/json" }),
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
      },
    );
    req.on("timeout", () => req.destroy(new Error(`${method} ${path} timed out`)));
    req.on("error", reject);
    req.end(payload);
  });
}

/** A portrait PNG (3:4) of soft stripes, standing in for a crew member's photo of a person. */
function portraitPng(w = 120, h = 160) {
  const row = (y) => Buffer.from([0, ...Array.from({ length: w }, (_, x) => [40 + ((x + y) % 60), 90 + (y % 80), 160 - (x % 50)]).flat()]);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.concat(Array.from({ length: h }, (_, y) => row(y)));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** The champion's portrait photo, as the crew page sends it. */
function putPhoto(tournament, slot, png) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        ...SCREEN,
        method: "PUT",
        path: `/api/tournament/tournaments/${tournament}/photos/${slot}`,
        timeout: 10_000,
        headers: { host: DEMO_HOST, cookie: SESSION, "content-type": "image/png", "idempotency-key": randomBytes(12).toString("base64url") },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      },
    );
    req.on("error", reject);
    req.end(png);
  });
}

const minutes = (m) => new Date(Date.now() + m * 60_000).toISOString();

async function session(body) {
  return expect(await api("POST", "/api/tournament/sessions", body), 201, `making ${body.label}`).body.session;
}

async function signUp(id, cookies) {
  for (const cookie of cookies)
    expect(await api("PUT", `/api/tournament/sessions/${id}/registration/me`, { registered: true }, cookie), 200, "signing up");
}

/** The run's steps through matches, as the crew presses them, to Score ready. */
async function play(runId) {
  const step = async (s) => expect(await api("POST", `/api/matches/runs/${runId}/steps/${s}`, {}), 200, s);
  await step("lock_and_start");
  const run = expect(await api("GET", `/api/matches/runs/${runId}`), 200, "the run").body.run;
  const m = run.matches[0];
  expect(await api("POST", `/api/matches/runs/${runId}/matches/${m.id}/games`, { result: m.sides.map((x) => x.side_id) }), 200, "the result");
  await step("start_scoring");
  await step("score_ready");
}

/**
 * The tournament follows the run's events on the bus: wait until it has. On a fresh stack the
 * event's matches stream appears with these first events, and the kit finds a new tenant stream
 * on its next rescan (30 s), so this waits up to a minute.
 */
async function finished(id) {
  for (let i = 0; i < 240; i++) {
    const s = expect(await api("GET", `/api/tournament/sessions/${id}`), 200, "the session").body.session;
    if (s.status === "finished") return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("the warm-up never finished");
}

/** People added by the crew (a latecomer), who count like anyone who signed up. */
async function addCrew(id, people) {
  for (const [user_id, name] of people)
    expect(await api("POST", `/api/tournament/sessions/${id}/players`, { user_id, name }), 200, "adding a player");
}

const runOf = async (runId) => expect(await api("GET", `/api/matches/runs/${runId}`), 200, "the run").body.run;
const sessionStep = async (runId, step) => expect(await api("POST", `/api/matches/runs/${runId}/steps/${step}`, {}), 200, step);

/** Two people of the run, by name, as a keep-apart pair. */
async function keepApart(runId, a, b) {
  const { entrants } = await runOf(runId);
  const id = (name) => entrants.find((e) => e.name === name)?.id;
  expect(await api("POST", `/api/matches/runs/${runId}/keep-apart`, { pairs: [[id(a), id(b)]] }), 200, "keeping apart");
}

/**
 * The cup the pages show: a warm-up played by nine (places 3 and on tie on the cut), a time trial that moves some of them, an earlier team
 * session of the game with a kept-apart pair (the suggestion), a team session with teams, a pair
 * kept apart and a leftover, one running session, the final played to its end, and sessions in each
 * state My sessions words: you are in, closed, full, reopened.
 */
async function seed() {
  // The warm-up is of the team session's game, so its places are the strengths the team maker balances.
  const solo = await session({ game: { id: null, name: "Demo Arena" }, label: "Warm-up", starts_at: minutes(20), registration_closes_at: minutes(10) });
  await signUp(solo.id, PLAYERS);
  await addCrew(solo.id, GUESTS);
  await play(solo.run_id);
  await finished(solo.id);
  // A second, later result moves people on the table: the trend arrows.
  const trial = await session({ game: { id: null, name: "Demo Racer" }, label: "Time trial", starts_at: minutes(25), registration_closes_at: minutes(15) });
  await signUp(trial.id, PLAYERS.slice(1));
  await addCrew(trial.id, GUESTS.slice(0, 2));
  await play(trial.run_id);
  await finished(trial.id);
  const arena = { game: { id: null, name: "Demo Arena" }, mode: "team_best_of_n", team_size: 3, best_of: 3 };
  const earlier = await session({ ...arena, label: "Earlier", starts_at: minutes(70), registration_closes_at: minutes(50) });
  await signUp(earlier.id, [...PLAYERS, SESSION]);
  await addCrew(earlier.id, GUESTS);
  const first = (await runOf(earlier.run_id)).entrants.map((e) => e.name);
  await keepApart(earlier.run_id, first[0], first[1]);
  const teams = await session({ ...arena, label: "3v3", places: 12, starts_at: minutes(90), registration_closes_at: minutes(60) });
  await signUp(teams.id, [...PLAYERS, SESSION]);
  await addCrew(teams.id, GUESTS);
  const second = (await runOf(teams.run_id)).entrants.map((e) => e.name);
  await keepApart(teams.run_id, second[2], second[3]);
  expect(await api("POST", `/api/matches/runs/${teams.run_id}/teams/build`, { how: "balanced" }), 200, "the teams");
  await sessionStep(teams.run_id, "move_to_lobby");
  await sessionStep(teams.run_id, "take_roster");
  const live = await session({ game: { id: null, name: "Demo Racer" }, label: "Heat", starts_at: minutes(40), registration_closes_at: minutes(30) });
  await signUp(live.id, PLAYERS);
  await sessionStep(live.run_id, "lock_and_start");
  // My sessions' row states, each a session of its own.
  const party = await session({ game: { id: null, name: "Demo Party" }, starts_at: minutes(180), registration_closes_at: minutes(150) });
  await signUp(party.id, [PLAYERS[0]]);
  const karts = await session({ game: { id: null, name: "Demo Karts" }, places: 1, starts_at: minutes(200), registration_closes_at: minutes(170) });
  await signUp(karts.id, [PLAYERS[1]]);
  const cards = await session({ game: { id: null, name: "Demo Cards" }, starts_at: minutes(220), registration_closes_at: minutes(190) });
  const chess = await session({ game: { id: null, name: "Demo Chess" }, starts_at: minutes(240), registration_closes_at: minutes(210) });
  for (const s of [cards, chess]) expect(await api("POST", `/api/tournament/sessions/${s.id}/registration/close`, {}), 200, "closing");
  expect(await api("POST", `/api/tournament/sessions/${chess.id}/registration/reopen`, { minutes: 15 }), 200, "reopening");
  // The final: the confirmed finalists are its players, played to its end.
  const final = await session({ game: { id: null, name: "Demo Racer" }, label: "Final", is_final: true, starts_at: minutes(300), registration_closes_at: minutes(290) });
  const proposed = expect(await api("GET", `/api/tournament/tournaments/${solo.tournament_id}/finalists`), 200, "the finalists").body.proposed;
  expect(await api("PUT", `/api/tournament/tournaments/${solo.tournament_id}/finalists`, { user_ids: proposed.map((p) => p.user_id) }), 200, "confirming the finalists");
  await play(final.run_id);
  await finished(final.id);
  // The champions page and the standings' photo tiles show a portrait photo in the Winner slot.
  expect({ status: await putPhoto(solo.tournament_id, "winner", portraitPng()) }, 200, "the winner photo");
  return { solo, teams, live };
}

export async function tournamentShots({ shot, fail }) {
  let made;
  try {
    made = await seed();
  } catch (err) {
    fail(`tournament: ${firstLine(err)}`);
    return;
  }
  const at = (path) => path.replace(SOLO, made.solo.id).replace(TEAMS, made.teams.id).replace(LIVE, made.live.id);
  for (const [name, path, viewport, cookie = SESSION] of SHOTS) {
    await shot(name, at(path), viewport, cookie, { touch: viewport === PHONE });
  }
}
