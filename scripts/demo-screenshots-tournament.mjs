// The tournament's pages for scripts/demo-screenshots.mjs (group `tournament`; #127, mockups
// plan-timeline, plan-team-maker, plan-bracket-preview, 08, 14, 21, 22): a Demo Game Cup made by
// the CI session as its lead, a solo warm-up played to its end through matches as the crew, and a
// team session whose teams are made; then the crew's sessions, a session's timeline, the team
// maker, the set-up with its preview and the standings, the player's My sessions, the champions
// and the hub's Play tab (#948, sheet 10), each at phone and desktop width (amendment 5). A shard of its own: its sessions'
// events reach the screens.
import { randomBytes } from "node:crypto";
import { deflateSync, crc32 } from "node:zlib";
import { request } from "node:http";
import { DEMO_HOST, SCREEN, SESSION, expect } from "../modules/screen/test/stack/client.mjs";
import { DESK, PHONE, firstLine } from "./demo-screenshots-shot.mjs";
import { sendAsBot } from "./demo-screenshots-bus.mjs";

const PLAYERS = ["canccu_session=demo-player-1", "canccu_session=demo-player-2", "canccu_session=demo-player-3"];
const GUEST = null;
const SOLO = "<solo>";
const TEAMS = "<teams>";
const LIVE = "<live>";
const CLIPS = "<clips>";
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
  // #128: the heat being scored (three sources, marked rows, a player's draft) and the warm-up's result after a correction.
  ["tournament-crew-scoring-phone", `/tournament/crew/sessions/${LIVE}/score/${LIVE}-m1`, PHONE],
  ["tournament-crew-scoring-result-phone", `/tournament/crew/sessions/${SOLO}/score/${SOLO}-m1`, PHONE],
  ["tournament-crew-scoring-correct-phone", `/tournament/crew/sessions/${SOLO}/score/${SOLO}-m1?correct=1`, PHONE],
  ["tournament-crew-setup-phone", `/tournament/crew/sessions/${TEAMS}/edit`, PHONE],
  ["tournament-crew-new-phone", "/tournament/crew/new", PHONE],
  ["tournament-crew-standings-phone", "/tournament/crew/standings", PHONE],
  ["tournament-crew-settings-phone", "/tournament/crew/settings", PHONE],
  ["tournament-my-sessions-phone", "/tournament/", PHONE, PLAYERS[0]],
  ["tournament-my-sessions-guest-phone", "/tournament/", PHONE, GUEST],
  ["tournament-standings-phone", "/tournament/standings", PHONE, GUEST],
  ["tournament-champions-phone", "/tournament/champions", PHONE, GUEST],
  // The hub's Play tab (#948): Player 1's matches with the team made, and their next sessions.
  ["tournament-play-phone", "/notify/play", PHONE, PLAYERS[0]],
  // #951, mockup 25: Share a moment with Player 1's items, and the crew's queue and approved tab.
  ["tournament-footage-phone", `/tournament/footage?session=${CLIPS}`, PHONE, PLAYERS[0]],
  ["tournament-crew-footage-phone", "/tournament/crew/footage", PHONE],
  ["tournament-crew-footage-approved-phone", "/tournament/crew/footage?state=approved", PHONE],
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

/** A picture body, as the crew page sends it: the champion's photo, a score screen. */
function putPhoto(tournament, slot, png, o = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        ...SCREEN,
        method: o.method ?? "PUT",
        path: o.path ?? `/api/tournament/tournaments/${tournament}/photos/${slot}`,
        timeout: 10_000,
        headers: { host: DEMO_HOST, cookie: o.cookie ?? SESSION, "content-type": "image/png", "idempotency-key": randomBytes(12).toString("base64url") },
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

/**
 * The game's art copied to the event's files (#1039; the stack's fake finds a Steam header): a
 * path on the event's hostname that a guest reads as an image, as the screens' cover check
 * (modules/screen/src/stage/art.ts) and the pages' `img-src 'self'` need.
 */
async function artOnTheEventsHost(s) {
  const url = s.game?.art_url;
  if (typeof url !== "string" || !url.startsWith("/api/tournament/art/"))
    throw new Error(`${s.name}: the game's art is not on the event's host: ${String(url)}`);
  const type = await new Promise((resolve, reject) => {
    const req = request({ ...SCREEN, method: "GET", path: url, timeout: 10_000, headers: { host: DEMO_HOST } }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode === 200 ? res.headers["content-type"] : `HTTP ${res.statusCode}`));
    });
    req.on("timeout", () => req.destroy(new Error(`GET ${url} timed out`)));
    req.on("error", reject);
    req.end();
  });
  if (type !== "image/webp") throw new Error(`${s.name}: a guest reads the game's art as ${type}`);
}

/** A page's HTML as `cookie` sees it. */
function page(path, cookie) {
  return new Promise((resolve, reject) => {
    const req = request({ ...SCREEN, method: "GET", path, timeout: 10_000, headers: { host: DEMO_HOST, cookie } }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve(text));
    });
    req.on("error", reject);
    req.end();
  });
}

/** A Share a moment form, as the hub's page sends it: `fields` and one file. */
function share(cookie, fields, file) {
  const boundary = `canccu${randomBytes(8).toString("hex")}`;
  const part = (head, body) => Buffer.concat([Buffer.from(`--${boundary}\r\n${head}\r\n\r\n`), body, Buffer.from("\r\n")]);
  const body = Buffer.concat([
    ...fields.map(([name, value]) => part(`Content-Disposition: form-data; name="${name}"`, Buffer.from(value))),
    part(`Content-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}`, file.bytes),
    Buffer.from(`--${boundary}--\r\n`),
  ]);
  return new Promise((resolve, reject) => {
    const headers = { host: DEMO_HOST, cookie, "content-type": `multipart/form-data; boundary=${boundary}`, "idempotency-key": randomBytes(12).toString("base64url") };
    const req = request({ ...SCREEN, method: "POST", path: "/api/tournament/footage", timeout: 10_000, headers }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

/**
 * A session being scored with the people's footage (#951, mockup 25): photos from three players,
 * one tagging another, a clip the codec step cannot read (its warning), one approved and pinned,
 * one rejected with its reason. Waits until the tournament has the match in scoring, so My
 * sessions asks for footage.
 */
async function footage() {
  const clips = await session({ game: { id: null, name: "Demo Arena" }, label: "5v5", starts_at: minutes(5), registration_closes_at: minutes(1) });
  await signUp(clips.id, PLAYERS);
  await sessionStep(clips.run_id, "lock_and_start");
  const m = (await runOf(clips.run_id)).matches[0];
  expect(await api("POST", `/api/matches/runs/${clips.run_id}/matches/${m.id}/games`, { result: m.sides.map((x) => x.side_id) }), 200, "the result");
  await sessionStep(clips.run_id, "start_scoring");
  const photo = (name, w, h) => ({ name, type: "image/png", bytes: portraitPng(w, h) });
  const sent = async (cookie, fields, file) => expect(await share(cookie, [["session_id", clips.id], ...fields], file), 201, `sharing ${file.name}`).body.footage;
  await sent(PLAYERS[0], [["tagged", "u_demo_02"]], photo("team-photo.png", 320, 180));
  const clip = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypmp42"), Buffer.alloc(64, 7)]);
  await sent(PLAYERS[1], [], { name: "nova-clutch.mp4", type: "video/mp4", bytes: clip });
  const best = await sent(PLAYERS[2], [], photo("best-moment.png", 320, 180));
  const blurry = await sent(PLAYERS[0], [], photo("blurry.png", 180, 240));
  expect(await api("PUT", `/api/tournament/footage/${best.id}`, { state: "approved", pinned: true }), 200, "approving");
  expect(await api("PUT", `/api/tournament/footage/${blurry.id}`, { state: "rejected", reason: "Too blurry to read the score" }), 200, "rejecting");
  for (let i = 0; i < 240; i++) {
    if ((await page("/tournament/", PLAYERS[0])).includes("the scores are being settled")) return clips;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("the tournament never saw the match being scored");
}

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

/** The bot's answer to the lobby move, two people in voice it could not move: the desk lists them (#1118). */
async function notMoved(s) {
  const run = await runOf(s.run_id);
  const move = run.requests.find((q) => q.kind === "moves");
  const room = { room_key: "lobby", channel_id: null, name: "Demo Arena lobby" };
  const people = run.entrants.map(({ user_id, discord_user_id, name }) => ({ user_id, discord_user_id, name, team: null, room }));
  await sendAsBot("bot.voice_members.moved", { ref: { module: "matches", id: move.id }, moved: people.slice(2), not_in_voice: [], not_moved: people.slice(0, 2) });
  for (let i = 0; i < 240; i++) {
    if ((await page(`/tournament/crew/sessions/${s.id}`, SESSION)).includes("In voice but not moved")) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("the desk never listed who the bot could not move");
}

/** Two people of the run, by name, as a keep-apart pair. */
async function keepApart(runId, a, b) {
  const { entrants } = await runOf(runId);
  const id = (name) => entrants.find((e) => e.name === name)?.id;
  expect(await api("POST", `/api/matches/runs/${runId}/keep-apart`, { pairs: [[id(a), id(b)]] }), 200, "keeping apart");
}

/**
 * The heat being scored (#128, mockup plan-scoring): the Lock roster marked by hand with a walk-in,
 * the reader on with the fake reader (CI), the crew's score screen read, two names linked so their
 * rows agree, an MVP given, and a player's own screenshot waiting as a draft.
 */
async function scoring(live) {
  const run = await runOf(live.run_id);
  const present = run.entrants.filter((e) => e.name !== "Player 3").map((e) => e.id);
  expect(await api("POST", `/api/matches/runs/${live.run_id}/rosters`, { kind: "lock", present, possible: ["Player 9"] }), 200, "the roster");
  expect(await api("PUT", "/api/tournament/reader", { enabled: true, daily_reads: 50 }), 200, "the reader on");
  expect(await api("PUT", "/api/tournament/reader/key", { api_key: "sk-demo-not-a-real-key-0000" }), 200, "the reader key");
  const base = `/api/tournament/sessions/${live.id}/matches/${live.id}-m1`;
  const shot = (cookie) => putPhoto(null, null, portraitPng(192, 108), { method: "POST", path: `${base}/score-screens`, cookie });
  expect({ status: await shot(SESSION) }, 201, "the crew's score screen");
  const screens = expect(await api("GET", `${base}/scoring`), 200, "the sheet").body.screens;
  expect(await api("POST", `/api/tournament/score-screens/${screens[0].id}/read`, {}), 200, "the read");
  const key = `e:${run.entrants.find((e) => e.name === "Player 1").id}`;
  const linked = { links: { nova_x: "u_demo_01", "kest.rel": "u_demo_02" }, awards: [{ key, award_id: null, name: "MVP", points: 1, reason: "24 kills" }] };
  expect(await api("PUT", `${base}/scoring`, linked), 200, "the links and the MVP");
  expect({ status: await shot(PLAYERS[1]) }, 201, "a player's score screen");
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
  await artOnTheEventsHost(solo);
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
  // Its instructions link (D23 A, #1065) shows on its set-up form, Player 1's My sessions row and match card, and the crew page.
  const teams = await session({ ...arena, label: "3v3", places: 12, instructions_url: "https://demo.example/how-to-join-demo-arena", starts_at: minutes(90), registration_closes_at: minutes(60) });
  await signUp(teams.id, [...PLAYERS, SESSION]);
  await addCrew(teams.id, GUESTS);
  const second = (await runOf(teams.run_id)).entrants.map((e) => e.name);
  await keepApart(teams.run_id, second[2], second[3]);
  expect(await api("POST", `/api/matches/runs/${teams.run_id}/teams/build`, { how: "balanced" }), 200, "the teams");
  await sessionStep(teams.run_id, "move_to_lobby");
  await sessionStep(teams.run_id, "take_roster");
  await notMoved(teams);
  const live = await session({ game: { id: null, name: "Demo Racer" }, label: "Heat", starts_at: minutes(40), registration_closes_at: minutes(30) });
  await signUp(live.id, PLAYERS);
  await sessionStep(live.run_id, "lock_and_start");
  await scoring(live);
  const clips = await footage();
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
  // A correction after publishing, with its reason (D7): the result's page and the leaderboards show it.
  const placed = expect(await api("GET", `/api/tournament/sessions/${solo.id}`), 200, "the warm-up").body.results;
  const [won, runnerUp] = [1, 2].map((rank) => placed.find((r) => r.rank === rank && r.user_ids.length > 0));
  expect(
    await api("POST", `/api/tournament/sessions/${solo.id}/corrections`, {
      reason: `The stage PC shows ${runnerUp.name} won`,
      players: [{ user_id: won.user_ids[0], rank: 2 }, { user_id: runnerUp.user_ids[0], rank: 1 }],
    }),
    200,
    "a correction",
  );
  // The champions page and the standings' photo tiles show a portrait photo in the Winner slot.
  expect({ status: await putPhoto(solo.tournament_id, "winner", portraitPng()) }, 200, "the winner photo");
  return { solo, teams, live, clips };
}

export async function tournamentShots({ shot, fail }) {
  let made;
  try {
    made = await seed();
  } catch (err) {
    fail(`tournament: ${firstLine(err)}`);
    return;
  }
  const at = (path) => path.replaceAll(SOLO, made.solo.id).replaceAll(TEAMS, made.teams.id).replaceAll(LIVE, made.live.id).replaceAll(CLIPS, made.clips.id);
  for (const [name, path, viewport, cookie = SESSION] of SHOTS) {
    await shot(name, at(path), viewport, cookie, { touch: viewport === PHONE });
  }
}
