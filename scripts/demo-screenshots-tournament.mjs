// The tournament's pages for scripts/demo-screenshots.mjs (group `tournament`; #127, mockups
// plan-timeline, plan-team-maker, plan-bracket-preview, 08, 14, 21, 22): a Demo Game Cup made by
// the CI session as its lead, a solo warm-up played to its end through matches as the crew, and a
// team session whose teams are made; then the crew's sessions, a session's timeline, the team
// maker, the set-up with its preview and the standings, and the player's My sessions and the
// champions, each at phone and desktop width (amendment 5). A shard of its own: its sessions'
// events reach the screens.
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { DEMO_HOST, SCREEN, SESSION, expect } from "../modules/screen/test/stack/client.mjs";
import { DESK, PHONE, firstLine } from "./demo-screenshots-shot.mjs";

const PLAYERS = ["canccu_session=demo-player-1", "canccu_session=demo-player-2", "canccu_session=demo-player-3"];
const GUEST = null;
const SOLO = "<solo>";
const TEAMS = "<teams>";

/** [name, path, viewport, cookie]: the crew's pages as the CI session, the player's as Player 1. */
const LISTED = [
  ["tournament-crew-phone", "/tournament/crew", PHONE],
  ["tournament-crew-session-phone", `/tournament/crew/sessions/${TEAMS}`, PHONE],
  ["tournament-crew-session-played-phone", `/tournament/crew/sessions/${SOLO}`, PHONE],
  ["tournament-crew-teams-phone", `/tournament/crew/sessions/${TEAMS}/teams`, PHONE],
  ["tournament-crew-setup-phone", `/tournament/crew/sessions/${TEAMS}/edit`, PHONE],
  ["tournament-crew-new-phone", "/tournament/crew/new", PHONE],
  ["tournament-crew-standings-phone", "/tournament/crew/standings", PHONE],
  ["tournament-crew-settings-phone", "/tournament/crew/settings", PHONE],
  ["tournament-my-sessions-phone", "/tournament/", PHONE, PLAYERS[0]],
  ["tournament-my-sessions-guest-phone", "/tournament/", PHONE, GUEST],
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

export async function tournamentShots({ shot, fail }) {
  let solo;
  let teams;
  try {
    solo = await session({
      game: { id: null, name: "Demo Game" },
      label: "Warm-up",
      starts_at: minutes(20),
      registration_closes_at: minutes(10),
    });
    teams = await session({
      game: { id: null, name: "Demo Arena" },
      label: "2v2",
      mode: "team_best_of_n",
      team_size: 2,
      best_of: 3,
      places: 8,
      starts_at: minutes(90),
      registration_closes_at: minutes(60),
    });
    await signUp(solo.id, PLAYERS);
    await signUp(teams.id, [...PLAYERS, SESSION]);
    await play(solo.run_id);
    await finished(solo.id);
    expect(await api("POST", `/api/matches/runs/${teams.run_id}/teams/build`, { how: "balanced" }), 200, "the teams");
  } catch (err) {
    fail(`tournament: ${firstLine(err)}`);
    return;
  }
  for (const [name, path, viewport, cookie = SESSION] of SHOTS) {
    await shot(name, path.replace(SOLO, solo.id).replace(TEAMS, teams.id), viewport, cookie, { touch: viewport === PHONE });
  }
}
