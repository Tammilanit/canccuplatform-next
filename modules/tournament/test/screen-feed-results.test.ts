// The venue screen's read at the session's end and the final (#948, contracts/tournament.md, The
// screens' read): a bracket round being scored, the reveal's score, where the winner goes on and
// the MVP's stat, the finalist intro and the champion with the podium. screen-feed.test.ts has
// the phases before them.
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import { build_format } from "@lanstage/tourney-core";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  SERVICE_KEY,
  TRUNCATE,
  at,
  createSession,
  freshDatabase,
  signUp,
  world,
  type World,
} from "./helpers.js";
import type { RunView } from "../src/types.js";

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
  return r.json<{ phase: Record<string, unknown> | null; finalists: unknown } & Record<string, unknown>>(); // prettier-ignore
}

const runOf = (id: string) => w.matches.runs.get(id) as RunView;

describe.skipIf(!DATABASE_URL)("the venue screen's read: results and the final", () => {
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

  test("a bracket round over: scoring with every match of the round tagged", async () => {
    const s = await createSession(w, {
      mode: "team_best_of_n",
      team_size: 1,
      template: "single_elimination",
      label: "Cup",
    });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    await w.matches.lock(s.run_id, true);
    const run = runOf(s.run_id);
    // The core's own format for four, so each match's spot comes in parts too (#1606).
    run.format = build_format({ kind: "single_elimination", best_of: 1, final_best_of: 1, third_place: false }, 4) as unknown as NonNullable<RunView["format"]>; // prettier-ignore
    for (const m of run.matches) m.state = "scoring";
    run.revision += 1;
    await w.matches.emit(s.run_id, "matches.run.changed", { changed: [] });
    expect((await feed()).phase).toMatchObject({
      kind: "scoring",
      matches: [
        { label: "Round 1 · Match 1", state: "scoring", round_side: "single", round_place: "semi-final", match_number: 1 }, // prettier-ignore
        { label: "Round 1 · Match 2", state: "scoring", round_side: "single", round_place: "semi-final", match_number: 2 }, // prettier-ignore
      ],
    });
    // One still playing: the round is not over, the bracket stays live.
    const first = run.matches[0];
    if (first !== undefined) first.state = "playing";
    run.revision += 1;
    await w.matches.emit(s.run_id, "matches.run.changed", { changed: [] });
    expect((await feed()).phase).toMatchObject({ kind: "live" });
  });

  test("the reveal names where the winner goes on and the MVP's stat", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 1, label: "Heat" });
    await signUp(w, s.id, "p1", "p2");
    await w.matches.lock(s.run_id);
    // A best of three to the first side, two games to one.
    const m = runOf(s.run_id).matches[0] as RunView["matches"][number];
    const [one, two] = [m.sides[0]?.side_id ?? "", m.sides[1]?.side_id ?? ""];
    m.games = [
      [one, two],
      [two, one],
      [one, two],
    ].map((result, i) => ({ number: i + 1, result }));
    m.winner = one;
    await w.matches.settle(s.run_id);
    const { rows } = await pool.query(`SELECT reveal FROM tournament_sessions WHERE id = $1`, [s.id]); // prettier-ignore
    const kept = (rows[0] as { reveal: { results: { players: { game_stats: unknown }[] }[] } }).reveal; // prettier-ignore
    const p1 = kept.results[0]?.players[0];
    if (p1 !== undefined) p1.game_stats = { kills: 24, deaths: 3, assists: 5, score: null };
    const award = { person: { user_id: "u_p1", name: "Player 1" }, name: "MVP", points: 1 };
    await pool.query(`UPDATE tournament_sessions SET reveal = $2 WHERE id = $1`, [
      s.id,
      JSON.stringify({ ...kept, awards: [award] }),
    ]);
    expect((await feed()).phase).toMatchObject({
      kind: "reveal",
      advances_to: null,
      advances_side: null,
      advances_place: null,
      round_side: null,
      drops_to_lower: false,
      score: { winner: 2, other: 1 },
      awards: [{ name: "Player 1", award: "MVP", points: 1, stat: "24 kills", stat_kind: "kills", stat_value: 24 }], // prettier-ignore
    });
  });

  test("the finalist intro before the final, then the champion with the photo", async () => {
    const t = await createSession(w, { label: "One" });
    await signUp(w, t.id, "p1", "p2", "p3");
    await w.matches.lock(t.run_id);
    await w.matches.settle(t.run_id);
    const final = await createSession(w, {
      label: "Final",
      is_final: true,
      starts_at: at(45).toISOString(),
      registration_closes_at: at(40).toISOString(),
    });
    const tid = final.tournament_id;
    expect(
      (
        await w.call("lead", "PUT", `/api/tournament/tournaments/${tid}/finalists`, {
          user_ids: ["u_p1", "u_p2"],
        })
      ).statusCode,
    ).toBe(200);
    // Inside the finalist intro's default 10 min before the final at 45.
    w.now = at(38);
    let f = await feed();
    expect(f.phase).toMatchObject({
      kind: "finalists",
      cards: [
        {
          name: "Player 1",
          points: 3,
          badges: [{ text: "Podium", kind: "podium", n: 1 }, { text: "First win", kind: "first_win", n: 1 }], // prettier-ignore
          best: { place: "1st", rank: 1, session: "Demo Game One" },
        },
        { name: "Player 2", points: 2 },
      ],
    });
    expect(f.finalists).toMatchObject({
      title: "The finalists",
      title_kind: "finalists",
      final: { id: final.id },
      cards: [{ name: "Player 1" }, { name: "Player 2" }],
    });
    await w.matches.lock(final.run_id);
    await w.matches.settle(final.run_id);
    f = await feed();
    expect(f.phase).toMatchObject({
      kind: "champion",
      hype: "after",
      card: { name: "Player 1", points: 3, best: { place: "1st" } },
      photo_url: null,
      // The other finalists by the final's ranks, cheered at the champion's sides.
      podium: [{ place: "2nd", rank: 2, name: "Player 2", initial: "P" }],
      // Everyone with cup points (#1184, r5-06: "3 played the cup").
      played: 3,
    });
    expect(f.finalists).toBeNull();
  });
  test("the evening's stories from two finished sessions (#950)", async () => {
    const one = await createSession(w, { label: "One" });
    await signUp(w, one.id, "p1", "p2", "p3");
    await w.matches.lock(one.run_id);
    await w.matches.settle(one.run_id, [2, 1, 3]);
    const two = await createSession(w, { label: "Two", starts_at: at(100).toISOString() });
    await signUp(w, two.id, "p1", "p2", "p3");
    await w.matches.lock(two.run_id);
    await w.matches.settle(two.run_id, [1, 2, 3]);
    await pool.query(
      `UPDATE tournament_points SET game_stats = '{"kills": 24}' WHERE session_id = $1 AND user_id = 'u_p1'`,
      [two.id],
    );
    w.now = at(130);
    const f = await feed();
    expect(f.rivalry).toMatchObject({ a: { name: "Player 1", wins: 1 }, played: 2, text: "1–1 tonight" }); // prettier-ignore
    expect(f.stat_highlights).toMatchObject({
      cards: [{ title: "Most kills tonight", name: "Player 1", text: "24 kills", session: "Demo Game Two" }], // prettier-ignore
    });
    expect(f.recap).toMatchObject({
      session: { id: two.id, name: "Demo Game Two" },
      podium: [{ place: "1st", name: "Player 1" }, { place: "2nd", name: "Player 2" }, { place: "3rd" }], // prettier-ignore
    });
    // Each of the two winners won for the first time tonight; Player 3's evening has no story.
    const cards = (f.spotlights as { cards: { name: string; headline: string }[] }).cards;
    expect(cards.map((c) => [c.name, c.headline]).sort()).toEqual([
      ["Player 1", "First win ever"],
      ["Player 2", "First win ever"],
    ]);
    const moments = f.best_moments as { photo_url: string | null; moments: { headline: string }[] };
    expect(moments.photo_url).toBeNull();
    expect(moments.moments.map((m) => m.headline)).toEqual([
      "Player 1 takes 1st",
      "24 kills",
      "Player 2 takes 1st",
    ]);
    // Nobody stood anywhere before the evening: no one climbed.
    expect(f.climber).toBeNull();
    // A player who deleted their data is in no story (D16).
    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const after = await feed();
    const stories = [
      "spotlights",
      "stat_highlights",
      "rivalry",
      "climber",
      "recap",
      "best_moments",
    ];
    expect(JSON.stringify(stories.map((k) => after[k]))).not.toContain("Player 1");
  });

  // #1253: the intro begins when the finalists are confirmed inside its window, so it still gets
  // its full-screen opening from `since`.
  test("finalists confirmed inside the intro's window start the intro then", async () => {
    const t = await createSession(w, { label: "One" });
    await signUp(w, t.id, "p1", "p2");
    await w.matches.lock(t.run_id);
    await w.matches.settle(t.run_id);
    const final = await createSession(w, {
      label: "Final",
      is_final: true,
      starts_at: at(45).toISOString(),
      registration_closes_at: at(40).toISOString(),
    });
    // The window opens at 35, ten minutes before the final; the lead confirms at 40.
    w.now = at(40);
    await w.call("lead", "PUT", `/api/tournament/tournaments/${final.tournament_id}/finalists`, {
      user_ids: ["u_p1", "u_p2"],
    });
    w.now = at(41);
    expect((await feed()).phase).toMatchObject({ kind: "finalists", since: at(40).toISOString() });
  });
});
