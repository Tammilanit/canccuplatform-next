// The tournament's window on the screens (#1089, contracts/tournament.md, The screens' read): the
// session's planned heat length, its how-to-join line, its place and its number in the cup; when
// the phase began; who is already in at the last call; each player's cup standing and voice; the
// race's moves; what is next. The pure parts here, the read's wiring at the end.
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
  tick,
  world,
  type World,
} from "./helpers.js";
import { roundAt } from "../src/screen-extras.js";
import { moveOf, nextUp, standingOf, voiceOf } from "../src/screen-window.js";
import type { Loaded } from "../src/store.js";
import type { StandingRow } from "../src/points.js";
import type { RunView } from "../src/types.js";

const person = (name: string, user_id: string | null = `u_${name}`) => ({
  user_id,
  discord_user_id: null,
  name,
});
const row = (rank: number, name: string, points: number): StandingRow => ({
  rank,
  tied: false,
  person: person(name),
  points,
  firsts: 0,
  played: 1,
  is_finalist: false,
});
const STANDINGS = [row(1, "Nova", 16), row(2, "Juno", 14), row(3, "Kestrel", 13)];

describe("the window's pure parts", () => {
  test("a player's cup standing after the nick, by account, else by name; none without points", () => {
    expect(standingOf(STANDINGS, person("Kestrel"))).toEqual({ rank: 3, points: 13, text: "3rd · 13 pts" }); // prettier-ignore
    expect(standingOf(STANDINGS, person("Juno", null))).toMatchObject({ text: "2nd · 14 pts" });
    expect(standingOf(STANDINGS, person("Pike"))).toBeNull();
  });

  test("a move since the last session: up, down, or nothing at all", () => {
    const before = [row(1, "Juno", 12), row(2, "Kestrel", 11), row(3, "Nova", 10)];
    expect(moveOf(before, STANDINGS[0] as StandingRow)).toEqual({ dir: "up", by: 2 });
    expect(moveOf(before, STANDINGS[2] as StandingRow)).toEqual({ dir: "down", by: 1 });
    expect(moveOf([], STANDINGS[0] as StandingRow)).toBeNull();
    expect(moveOf([row(1, "Nova", 3)], STANDINGS[0] as StandingRow)).toBeNull();
  });

  test("voice from the bot: the lobby's roster, and after Announce who it found not in voice", () => {
    const l = (s: Partial<Loaded["s"]>) => ({ s: { lobby_roster: null, not_in_voice: [], run: null, ...s } }) as unknown as Loaded; // prettier-ignore
    const roster = { captured_at: "x", present: ["Nova"], missing: ["Pike"] };
    expect(voiceOf(l({ lobby_roster: roster }), "Nova")).toBe("in");
    expect(voiceOf(l({ lobby_roster: roster }), "Pike")).toBe("out");
    expect(voiceOf(l({ lobby_roster: roster }), "Juno")).toBeNull();
    expect(voiceOf(l({}), "Nova")).toBeNull();
    const away = [{ name: "Nova", team: "Team 1", room: "Team 1" }];
    expect(voiceOf(l({ lobby_roster: roster, not_in_voice: away }), "Nova")).toBe("out");
  });

  test("a round's planned start: the session's start, a match's minutes a round before, the delay", () => {
    const l = { s: { starts_at: new Date("2026-12-11T22:00:00Z"), settings: { match_minutes: 20 } } } as unknown as Loaded; // prettier-ignore
    const run = { delay_minutes: 5 } as RunView;
    expect(roundAt(l, run, 1)).toBe("2026-12-11T22:05:00.000Z");
    expect(roundAt(l, run, 3)).toBe("2026-12-11T22:45:00.000Z");
  });

  test("next up: the run's waiting matches, then tonight's next sessions, then the final", () => {
    const now = Date.parse("2026-12-11T21:29:00Z");
    const session = (id: string, over: Record<string, unknown>) =>
      ({
        s: { id, label: "", game_name: "Demo Kart", starts_at: new Date("2026-12-11T22:50:00Z"), status: "registration_open", is_final: false, settings: { match_minutes: 20 }, run: null, ...over }, // prettier-ignore
        t: { settings: { final_size: 4 } },
        registrations: [],
      }) as unknown as Loaded;
    const run = {
      delay_minutes: 0,
      entrants: [],
      matches: [
        { id: "m1", round: 1, label: "Match 1", state: "playing", sides: [], steps: [] },
        { id: "m3", round: 2, label: "Upper semi-final 1", state: "waiting", sides: [{ name: "Team Delta" }, { name: "Winner M1" }], steps: [] }, // prettier-ignore
      ],
    };
    const here = session("ts_here", {
      game_name: "Demo Arena",
      label: "2v2",
      run,
      status: "running",
    });
    const later = session("ts_later", {});
    const final = session("ts_final", { is_final: true, game_name: "The cup final", starts_at: new Date("2026-12-12T11:00:00Z") }); // prettier-ignore
    const rows = nextUp(here, [here, later], final, now);
    expect(rows.map((r) => r.title)).toEqual(["Upper semi-final 1", "Demo Kart", "The cup final"]);
    expect(rows[0]).toMatchObject({ approx: true, line: "Team Delta vs Winner M1", note: "this session" }); // prettier-ignore
    expect(rows[2]).toMatchObject({ approx: false, line: "top 4 of the standings", note: "the final" }); // prettier-ignore
  });
});

let pool: pg.Pool;
let w: World;
const SCREEN = new ServiceIdentity({ module: "screen", key: SERVICE_KEY });

async function feed() {
  const r = await w.app.inject({
    method: "GET",
    url: "/internal/tournament/screen?tenant_id=demo",
    headers: { host: "tournament:8080", ...SCREEN.headers("tournament") },
  });
  expect(r.statusCode).toBe(200);
  return r.json<{ phase: Record<string, unknown> | null }>();
}

describe.skipIf(!DATABASE_URL)("the window in the screens' read", () => {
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

  test("the session's heat length, how to join and number; the last call's start and who is in", async () => {
    const s = await createSession(w, {
      heat_minutes: 12,
      how_to_join: "Open Demo Game, then Custom game",
      places: 16,
    });
    await signUp(w, s.id, "p1", "p2", "p3");
    w.now = at(31);
    await tick(w);
    const f = await feed();
    expect(f.phase).toMatchObject({
      kind: "last_call",
      since: w.now.toISOString(),
      session: {
        heat_minutes: 12,
        how_to_join: "Open Demo Game, then Custom game",
        place: null,
        places: 16,
        team_size: 1,
        number: 1,
        of: 1,
      },
      already_in: [{ name: "Player 1" }, { name: "Player 2" }, { name: "Player 3" }],
    });
    expect((f.phase?.points as { ranks: number[] }).ranks.length).toBeGreaterThan(0);
  });

  test("the heat length and the how-to-join line are optional, checked, and cleared with null", async () => {
    const s = await createSession(w, {});
    const path = `/api/tournament/sessions/${s.id}`;
    const bad = await w.call("lead", "PATCH", path, { heat_minutes: 0 });
    expect(bad.statusCode).toBe(400);
    const long = await w.call("lead", "PATCH", path, { how_to_join: "x".repeat(121) });
    expect(long.statusCode).toBe(400);
    const set = await w.call("lead", "PATCH", path, { heat_minutes: 15, how_to_join: "Join" });
    expect(set.json<{ session: unknown }>().session).toMatchObject({
      heat_minutes: 15,
      how_to_join: "Join",
    });
    const cleared = await w.call("lead", "PATCH", path, { heat_minutes: null, how_to_join: null });
    expect(cleared.json<{ session: unknown }>().session).toMatchObject({
      heat_minutes: null,
      how_to_join: null,
    });
  });
});

describe.skipIf(!DATABASE_URL)("the window's players in the screens' read", () => {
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

  test("the teams carry each player's voice from the lobby's roster; the phase says since when", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2, label: "2v2" });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    w.matches.makeTeams(s.run_id, 2);
    const run = w.matches.runs.get(s.run_id) as RunView;
    const [a, b, c] = run.entrants;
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
        ],
      },
    });
    const step = run.steps.find((x) => x.step === "make_teams");
    if (step !== undefined) Object.assign(step, { state: "done", taken_at: w.now.toISOString() });
    run.revision += 1;
    await w.matches.emit(s.run_id, "matches.run.step_taken", {
      step: "make_teams",
      match_id: null,
    });
    const f = await feed();
    expect(f.phase).toMatchObject({ kind: "teams", since: w.now.toISOString() });
    // The first match at round 1's planned start (#1098, r2-04's "First match").
    expect(f.phase?.first_match_at).toBe(new Date(Date.parse(String(s.starts_at)) + run.delay_minutes * 60_000).toISOString()); // prettier-ignore
    const members = (f.phase?.teams as { members: { name: string; voice: unknown; standing: unknown }[] }[]).flatMap((t) => t.members); // prettier-ignore
    const voice = Object.fromEntries(members.map((m) => [m.name, m.voice]));
    expect(voice).toEqual({ "Player 1": "in", "Player 2": "in", "Player 3": "out", "Player 4": null }); // prettier-ignore
    // Nobody has cup points yet: no standing after the nick.
    expect(members.every((m) => m.standing === null)).toBe(true);
  });
});

describe.skipIf(!DATABASE_URL)("the window's two session fields on the form and in a clone", () => {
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

  test("the set-up form saves them, and a clone keeps them", async () => {
    const form = (who: string, url: string, fields: Record<string, string>) =>
      w.app.inject({
        method: "POST",
        url,
        headers: { host: "demo.test", "content-type": "application/x-www-form-urlencoded", cookie: `canccu_session=${who}` }, // prettier-ignore
        payload: new URLSearchParams({ idempotency_key: `form-${String(Math.random()).slice(2, 12)}`, ...fields }).toString(), // prettier-ignore
      });
    const blank = await w.app.inject({ method: "GET", url: "/crew/new", headers: { host: "demo.test", cookie: "canccu_session=lead" } }); // prettier-ignore
    expect(blank.body).toContain('name="heat_minutes"');
    expect(blank.body).toContain('name="how_to_join"');
    const made = await form("lead", "/crew/new", {
      game_name: "Demo Game",
      label: "Open",
      starts_at: "2026-10-29T21:30",
      mode: "one_match",
      team_size: "1",
      template: "",
      match_minutes: "20",
      heat_minutes: "12",
      how_to_join: "Open the game, then Custom game",
    });
    expect(made.statusCode).toBe(303);
    w.series = { demo: true };
    const r = await w.call("lead", "POST", "/api/tournament/clone", { source_tenant_id: "demo", shift_seconds: 3600 }, { host: "two.test" }); // prettier-ignore
    expect(r.statusCode).toBe(201);
    const list = (await w.call(null, "GET", "/api/tournament/sessions", undefined, { host: "two.test" })).json<{ sessions: unknown[] }>().sessions; // prettier-ignore
    expect(list).toMatchObject([{ heat_minutes: 12, how_to_join: "Open the game, then Custom game" }]); // prettier-ignore
  });
});
