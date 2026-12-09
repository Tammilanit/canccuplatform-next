// The scoring API (contracts/tournament.md, Scoring): the sheet with its three sources, the
// game master's decisions, Score ready to matches with the reveal, players' screenshots as drafts
// (D26 B), in-game names remembered (design section 7) and the E13 regressions.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  createSession,
  errorCode,
  freshDatabase,
  json,
  signUp,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";
import {
  lockRoster,
  lockedHeat,
  player,
  png,
  readerOn,
  runOf,
  sideOf,
  upload,
} from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

interface Row {
  key: string;
  person: { user_id: string | null; name: string } | null;
  state: string;
  status: string | null;
  open: boolean;
  screen_name: string | null;
  sources: Record<string, boolean | null>;
}
const rows = (body: Record<string, unknown>) => body.rows as Row[];
const row = (body: Record<string, unknown>, name: string) =>
  rows(body).find((r) => (r.person?.name ?? r.screen_name) === name) as Row;

describe.skipIf(!DATABASE_URL)("scoring a match", () => {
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

  test("three sources, the game master's decisions, Score ready to matches, points and the reveal", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2", "p3", "p4"]);
    lockRoster(w, s, ["p1", "p2", "p3"], ["p9"]);
    await readerOn(w);
    w.reader.screen = {
      players: [
        player("Player 2", 1, { kills: 20 }),
        player("Player 1", 2, { kills: 11 }),
        player("Player 3", 3, { kills: 5, deaths: 9 }),
        player("Player 9", 4, { kills: 2 }),
      ],
      teams: [],
    };
    const up = await upload(w, "mika", `${base}/score-screens`, await png());
    expect(up.statusCode).toBe(201);
    const shot = json(up).screen as { id: string; state: string; source: string };
    expect(shot).toMatchObject({ state: "saved", source: "crew" });
    // matches keeps the same screenshot by reference, saved by the game master.
    expect(w.matches.screenshots).toEqual([
      expect.objectContaining({
        file: `tournament/screens/${shot.id}`,
        source: "crew",
        state: "saved",
      }),
    ]);
    const read = await w.call("mika", "POST", `/api/tournament/score-screens/${shot.id}/read`, {});
    expect(read.statusCode).toBe(200);
    expect(w.reader.sent[0]?.game).toBe("Demo Game");

    const sheet = json(await w.call("mika", "GET", `${base}/scoring`));
    expect(sheet.match).toMatchObject({ kind: "placements" });
    expect(row(sheet, "Player 1")).toMatchObject({ state: "agree", status: "played" });
    expect(row(sheet, "Player 4")).toMatchObject({ state: "no_show_suggested", open: true });
    expect(row(sheet, "Player 9")).toMatchObject({ state: "possible", open: true, key: "p:u_p9" });
    expect(sheet).toMatchObject({
      open: 2,
      order: [sideOf(w, s, "p2"), sideOf(w, s, "p1"), sideOf(w, s, "p3")],
      order_from: "read",
    });
    expect(sheet.suggestions).toEqual([
      { kind: "mvp", name: "Player 2", grounds: "20 kills, the most in the match" },
      { kind: "most_deaths", name: "Player 3", grounds: "9 deaths" },
    ]);

    const early = await w.call("mika", "POST", `${base}/scoring/ready`, {});
    expect(early.statusCode).toBe(409);
    expect(errorCode(early)).toBe("scoring_open");

    const p2 = `e:${sideOf(w, s, "p2")}`;
    const saved = await w.call("mika", "PUT", `${base}/scoring`, {
      rows: { [`e:${sideOf(w, s, "p4")}`]: { status: "no_show" }, "p:u_p9": { status: "played" } },
      awards: [{ key: p2, award_id: null, name: "MVP", points: 2, reason: "20 kills" }],
    });
    expect(saved.statusCode).toBe(200);
    expect(json(saved).open).toBe(0);
    // The live preview: Player 2 leads with 3 + 2 points before anything is saved for good.
    expect(
      (
        json(saved).preview as {
          person: { name: string };
          after: { rank: number; points: number };
        }[]
      )[0],
    ).toMatchObject({
      person: { name: "Player 2" },
      after: { rank: 1, points: 5 },
    });
    expect(w.typed("tournament.match.finished")).toHaveLength(0);

    const ready = await w.call("mika", "POST", `${base}/scoring/ready`, {});
    expect(ready.statusCode).toBe(200);
    const run = runOf(w, s);
    const posted = w.matches.crewCalls
      .filter((c) => c.method !== "GET")
      .map((c) => [c.method, c.path, c.body]);
    expect(posted).toContainEqual([
      "POST",
      `${run.id}/matches/${run.matches[0]?.id ?? ""}/games`,
      { result: ["p2", "p1", "p3", "p4"].map((p) => sideOf(w, s, p)) },
    ]);
    expect(posted).toContainEqual(["POST", `${run.id}/steps/score_ready`, {}]);

    const results = json(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`)).results as {
      rank: number | null;
      name: string;
      points: number;
      no_show?: boolean;
      awards: { name: string; points: number }[];
      players: { name: string; game_stats: Record<string, number>; sources: unknown }[];
    }[];
    const by = (n: string) => results.find((r) => r.name === n);
    expect(by("Player 2")).toMatchObject({
      rank: 1,
      points: 5,
      awards: [{ name: "MVP", points: 2 }],
    });
    expect(by("Player 2")?.players[0]).toMatchObject({
      game_stats: { kills: 20 },
      sources: { registered: true, voice: true, screenshot: true },
    });
    expect(by("Player 1")).toMatchObject({ rank: 2, points: 2 });
    expect(by("Player 4")).toMatchObject({ rank: null, points: 0, no_show: true });
    // The walk-in counts, and is registered now that the game master scored them.
    expect(by("Player 9")).toMatchObject({ rank: null, points: 1, no_show: false });
    const players = json(await w.call("mika", "GET", `/api/tournament/sessions/${s.id}/players`));
    expect(
      (players.players as { user_id: string; added_by: string }[]).find(
        (p) => p.user_id === "u_p9",
      ),
    ).toMatchObject({
      added_by: "crew",
    });

    const reveal = w.typed("tournament.result.revealed")[0]?.data;
    expect(reveal).toMatchObject({
      session: { id: s.id },
      match_id: `${s.id}-m1`,
      awards: [{ person: { name: "Player 2" }, name: "MVP", points: 2 }],
    });
    expect((reveal?.moves as { person: { name: string }; after: number }[])[0]).toMatchObject({
      person: { name: "Player 2" },
      after: 1,
    });
    const versions = json(
      await w.call("lead", "GET", `/api/tournament/sessions/${s.id}/results/versions`),
    );
    expect(versions.versions).toEqual([expect.objectContaining({ version: 1, reason: null })]);
    // After Score ready the sheet is published: no more changes but a correction.
    const late = await w.call("mika", "PUT", `${base}/scoring`, { placed: [] });
    expect(errorCode(late)).toBe("match_scored");
  });

  test("players' screenshots land as drafts and count only on the game master's save (D26 B)", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2"]);
    const mine = await upload(w, "p1", `${base}/score-screens`, await png());
    expect(mine.statusCode).toBe(201);
    const shot = json(mine).screen as { id: string; state: string; source: string };
    expect(shot).toMatchObject({ state: "draft", source: "player" });
    const stranger = await upload(w, "p7", `${base}/score-screens`, await png());
    expect(errorCode(stranger)).toBe("not_a_player");
    // A player cannot read or decide; the crew's queue shows the draft, outside the merge.
    expect(
      (await w.call("p1", "POST", `/api/tournament/score-screens/${shot.id}/read`, {})).statusCode,
    ).toBe(403);
    await readerOn(w);
    w.reader.screen = { players: [player("Player 1", 1), player("Player 2", 2)], teams: [] };
    await w.call("mika", "POST", `/api/tournament/score-screens/${shot.id}/read`, {});
    const before = json(await w.call("mika", "GET", `${base}/scoring`));
    expect(before.screens).toEqual([
      expect.objectContaining({ id: shot.id, state: "draft", merged: false }),
    ]);
    expect(row(before, "Player 1").sources.screenshot).toBeNull();
    // The decision is required (scoring.openapi.yaml): an empty body saves nothing.
    const empty = await w.call("mika", "POST", `/api/tournament/score-screens/${shot.id}/decide`, {}); // prettier-ignore
    expect(errorCode(empty)).toBe("invalid_request");
    const add = await w.call("mika", "POST", `/api/tournament/score-screens/${shot.id}/decide`, {
      decision: "saved",
    });
    expect(add.statusCode).toBe(200);
    const after = json(await w.call("mika", "GET", `${base}/scoring`));
    expect(row(after, "Player 1").sources.screenshot).toBe(true);
    expect(after.order).toEqual([sideOf(w, s, "p1"), sideOf(w, s, "p2")]);
    expect(w.matches.screenshots.map((x) => [x.source, x.state])).toEqual([["player", "saved"]]);
  });

  test("an in-game name is remembered per person per game after the first link", async () => {
    const { base } = await lockedHeat(w, ["p1", "p2"]);
    await readerOn(w);
    w.reader.screen = { players: [player("NOVA_x", 1), player("Player 2", 2)], teams: [] };
    const shot = json(await upload(w, "mika", `${base}/score-screens`, await png())).screen as {
      id: string;
    };
    await w.call("mika", "POST", `/api/tournament/score-screens/${shot.id}/read`, {});
    const first = json(await w.call("mika", "GET", `${base}/scoring`));
    expect(row(first, "NOVA_x")).toMatchObject({ key: "s:nova_x", state: "suspicious" });
    await w.call("mika", "PUT", `${base}/scoring`, { links: { nova_x: "u_p1" } });

    const next = await lockedHeat(w, ["p1", "p2"], { label: "Round two" });
    const shot2 = json(await upload(w, "mika", `${next.base}/score-screens`, await png()))
      .screen as { id: string };
    await w.call("mika", "POST", `/api/tournament/score-screens/${shot2.id}/read`, {});
    const second = json(await w.call("mika", "GET", `${next.base}/scoring`));
    expect(row(second, "Player 1")).toMatchObject({ screen_name: "NOVA_x", state: "warning" });
    expect(rows(second).some((r) => r.key === "s:nova_x")).toBe(false);
    const mine = json(await w.call("p1", "GET", "/api/tournament/me/export"));
    expect(mine.game_names).toEqual([expect.objectContaining({ game: "g_demo", name: "NOVA_x" })]);
  });

  test("best of three: the game master taps each map's winner; Score ready sends the games", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2, best_of: 3 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    w.matches.makeTeams(s.run_id, 2);
    await w.matches.lock(s.run_id);
    const base = `/api/tournament/sessions/${s.id}/matches/${s.id}-m1/scoring`;
    const games = [
      ["tm_1", "tm_2"],
      ["tm_2", "tm_1"],
      ["tm_1", "tm_2"],
    ];
    const sheet = json(await w.call("mika", "PUT", base, { games }));
    expect(sheet.match).toMatchObject({ kind: "series" });
    expect(sheet.wins).toEqual({ tm_1: 2, tm_2: 1 });
    expect((await w.call("mika", "POST", `${base}/ready`, {})).statusCode).toBe(200);
    const run = runOf(w, s);
    expect(run.matches[0]?.games.map((g) => g.result)).toEqual(games);
    const results = json(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`)).results as {
      rank: number;
      team_id: string;
      points: number;
    }[];
    expect(results.map((r) => [r.team_id, r.rank, r.points])).toEqual([
      ["tm_1", 1, 3],
      ["tm_2", 2, 2],
    ]);
  });

  test("solo rounds: places summed with shared places, previewed before Score ready", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2", "p3"], { mode: "solo_rounds", rounds: 2 });
    const [a, b, c] = ["p1", "p2", "p3"].map((p) => sideOf(w, s, p));
    const sheet = json(
      await w.call("mika", "PUT", `${base}/scoring`, {
        games: [
          [a, b, c],
          [b, a, c],
        ],
      }),
    );
    expect(sheet.match).toMatchObject({ kind: "rounds" });
    // 1 + 2 and 2 + 1: Player 1 and Player 2 share 1st; Player 3 is 3rd.
    expect(sheet.places).toEqual({ [a as string]: 1, [b as string]: 1, [c as string]: 3 });
  });

  test("solo rounds averaged over the rounds played; a player of no round took part", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2", "p3", "p4"], {
      mode: "solo_rounds",
      rounds: 2,
      solo_scoring: "average",
    });
    const [a, b, c] = ["p1", "p2", "p3"].map((p) => sideOf(w, s, p)) as [string, string, string];
    const sheet = json(
      await w.call("mika", "PUT", `${base}/scoring`, {
        games: [
          [c, a, b],
          [a, b],
        ],
      }),
    );
    // Summed, Player 3's missed round counts 3: 2 + 1, 1 + 3, 3 + 2 put Player 1 first. Averaged:
    // Player 3 1, Player 1 1.5, Player 2 2.5. Player 4 played no round: no place.
    expect(sheet.places).toEqual({ [c]: 1, [a]: 2, [b]: 3 });
  });

  test("an in-game name is linked only to a person of the match", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2"]);
    lockRoster(w, s, ["p1", "p2"], ["p9"]);
    await signUp(w, (await createSession(w, { label: "B" })).id, "p5");
    const other = await w.call("mika", "PUT", `${base}/scoring`, { links: { nova_x: "u_p5" } });
    expect(errorCode(other)).toBe("invalid_request");
    const walkIn = await w.call("mika", "PUT", `${base}/scoring`, { links: { nova_x: "u_p9" } });
    expect(walkIn.statusCode).toBe(200);
    const mine = await w.call("mika", "PUT", `${base}/scoring`, { links: { zed: "u_p1" } });
    expect(json(mine).decisions).toMatchObject({ links: { nova_x: "u_p9", zed: "u_p1" } });
    const names = await pool.query<{ user_id: string }>(
      `SELECT user_id FROM tournament_game_names ORDER BY user_id`,
    );
    expect(names.rows.map((r) => r.user_id)).toEqual(["u_p1", "u_p9"]);
  });

  test("E13: the first room is never pre-picked as the winner; Score ready needs a result", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2, best_of: 1 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    w.matches.makeTeams(s.run_id, 2);
    await w.matches.lock(s.run_id);
    const base = `/api/tournament/sessions/${s.id}/matches/${s.id}-m1/scoring`;
    const sheet = json(await w.call("mika", "GET", base));
    expect(sheet).toMatchObject({ order: [], games: [], order_from: "none" });
    expect(sheet.wins).toEqual({ tm_1: 0, tm_2: 0 });
    const ready = await w.call("mika", "POST", `${base}/ready`, {});
    expect(errorCode(ready)).toBe("no_result");
    expect(w.matches.crewCalls.filter((c) => c.method === "POST")).toEqual([]);
  });

  test("only the crew scores; a match that is not the session's is not found", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2"]);
    expect((await w.call("p1", "GET", `${base}/scoring`)).statusCode).toBe(403);
    expect((await w.call("reader", "PUT", `${base}/scoring`, {})).statusCode).toBe(403);
    const other = await w.call(
      "mika",
      "GET",
      `/api/tournament/sessions/${s.id}/matches/nope/scoring`,
    );
    expect(other.statusCode).toBe(404);
    const bad = await w.call("mika", "PUT", `${base}/scoring`, {
      rows: { "e:x": { status: "won" } },
    });
    expect(errorCode(bad)).toBe("invalid_request");
  });

  test("a roster marked by hand (E3): its walk-ins name no room and still show as possible", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2", "p3"]);
    w.matches.rosters.set(s.run_id, [
      {
        id: "ro_hand",
        kind: "lock",
        source: "manual",
        captured_at: new Date().toISOString(),
        rows: [
          {
            entrant_id: sideOf(w, s, "p1"),
            person: { user_id: "u_p1", discord_user_id: null, name: "Player 1" },
            status: "present",
            room_key: null,
            dwell_seconds: null,
          },
          {
            entrant_id: null,
            person: { user_id: null, discord_user_id: null, name: "Player 9" },
            status: "possible",
            room_key: null,
            dwell_seconds: null,
          },
        ],
      },
    ]);
    const sheet = json(await w.call("mika", "GET", `${base}/scoring`));
    expect(row(sheet, "Player 9")).toMatchObject({
      key: "p:player 9",
      state: "possible",
      open: true,
    });
    expect(row(sheet, "Player 1").sources.voice).toBe(true);
    expect(row(sheet, "Player 2").sources.voice).toBe(false);
  });
});
