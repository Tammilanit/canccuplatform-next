// The pages against the approved sheets (docs/briefs/step-7-tournament): the timeline's runner card,
// done and future steps and side-action chips; the sessions by day; the team maker's rows, pairs and
// leftovers; the set-up's sections; the standings' cut, ties and photo tiles; the
// settings' boxes and the clone's picker; My sessions' ticks and the champions' hero.
import { pageProblems } from "@lanstage/ui";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  at,
  createSession,
  freshDatabase,
  json,
  sessionOf,
  signUp,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const page = (who: string | null, url: string) =>
  w.app.inject({
    method: "GET",
    url,
    headers: { host: "demo.test", ...(who === null ? {} : { cookie: `lanstage_session=${who}` }) },
  });
const post = (who: string, url: string, fields: Record<string, string>) =>
  w.app.inject({
    method: "POST",
    url,
    headers: {
      host: "demo.test",
      "content-type": "application/x-www-form-urlencoded",
      cookie: `lanstage_session=${who}`,
    },
    payload: new URLSearchParams({
      idempotency_key: `k-${String(Math.random()).slice(2, 12)}`,
      ...fields,
    }).toString(),
  });

describe.skipIf(!DATABASE_URL)("the pages against the sheets", () => {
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

  test("timeline: the runner card, done steps with who and when, later steps dimmed, one primary", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    const run = w.matches.runs.get(s.run_id);
    if (run === undefined) throw new Error("no run");
    run.runner = { user_id: "u_sanna", name: "Sanna", since: at(-10).toISOString() };
    const [lobby, roster] = run.steps;
    Object.assign(lobby ?? {}, {
      state: "done",
      taken_by: run.runner,
      taken_at: at(-8).toISOString(),
      undoable: false,
    });
    Object.assign(roster ?? {}, {
      state: "done",
      taken_by: run.runner,
      taken_at: at(-5).toISOString(),
      undoable: true,
    });
    const r = await page("mika", `/crew/sessions/${s.id}`);
    expect(r.body).toContain("Run by Sanna");
    expect(r.body).toMatch(/since \d\d:\d\d · you are crew/);
    expect(r.body).toContain("Take over");
    expect(r.body).toContain("Sanna · ");
    expect(r.body).toContain("Take again");
    expect(r.body).toContain("Undo");
    const steps = /<ol class="trn-steps">[\s\S]*?<\/ol>/.exec(r.body)?.[0] ?? "";
    expect(steps.match(/lanstage-button--primary/g)).toHaveLength(1);
    expect(steps).toMatch(
      /<a class="lanstage-button lanstage-button--primary"[^>]*>\s*Open the team maker/,
    );
    expect(steps).toMatch(/<button[^>]*disabled[^>]*>\s*Announce the teams/);
    expect(steps).toMatch(/<button[^>]*disabled[^>]*>\s*Lock and start/);
    expect(r.body).toMatch(/[24]\s+steps\s+done/);
    expect(pageProblems(r.body)).toEqual([]);
  });

  test("timeline: side actions as chips, a place picker, no raw lobby id; after Lock only what is left", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2");
    const before = await page("mika", `/crew/sessions/${s.id}`);
    for (const chip of ["Session", "People", "Teams"])
      expect(before.body).toMatch(new RegExp(`class="trn-chipbtn">\\s*${chip}`));
    expect(before.body).not.toContain("Lobby id");
    expect(before.body).toContain("Change the place");
    expect(before.body).toContain("The bot is up");
    expect(before.body).not.toMatch(/class="trn-chipbtn">\s*During play/);
    await w.matches.lock(s.run_id, true);
    const after = await page("mika", `/crew/sessions/${s.id}`);
    expect(after.body).toContain("After Lock: only Cancel, Delay or Restart.");
    expect(after.body).toMatch(/class="trn-chipbtn">\s*During play/);
    expect(after.body).toMatch(/class="trn-chipbtn">\s*Scoring/);
    expect(after.body).not.toMatch(/class="trn-chipbtn">\s*People/);
    expect(after.body).toContain("Restart match");
  });

  test("sessions: day chips, a heading with its count, rows with the end, state, next step, Edit", async () => {
    const a = await createSession(w, { label: "Opener", ends_at: at(150).toISOString() });
    await createSession(w, {
      label: "Later",
      starts_at: at(60 * 30).toISOString(),
      registration_closes_at: at(60 * 29).toISOString(),
    });
    await signUp(w, a.id, "p1", "p2");
    const r = await page("lead", "/crew");
    expect(r.body).toMatch(/2 sessions · 2 open · 2 players registered/);
    expect(r.body).toContain('class="trn-daychips"');
    expect(r.body).toMatch(/· 1 session\s*<\/h2>/);
    expect(r.body).toMatch(/to\s+\d\d:\d\d/);
    expect(r.body).toContain("Sign-up open");
    expect(r.body).toContain("Next, automatic: sign-up closes");
    expect(r.body).toContain(">Edit<");
    expect(r.body).toContain("Copy from the last event");
    const crew = await page("mika", "/crew");
    expect(crew.body).not.toContain(">Edit<");
    expect(pageProblems(r.body)).toEqual([]);
  });

  test("team maker: compact rows with a tag and a menu, keep-apart pairs, leftovers to place", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4", "p5");
    w.matches.makeTeams(s.run_id, 2);
    const run = w.matches.runs.get(s.run_id);
    if (run === undefined) throw new Error("no run");
    const [e1, e2, , , e5] = run.entrants;
    run.keep_apart = [[e1?.id ?? "", e2?.id ?? ""]];
    run.leftovers = [e5?.id ?? ""];
    run.teams = run.teams.map((t) => ({
      ...t,
      members: t.members.filter((m) => m.entrant_id !== e5?.id),
    }));
    const r = await page("mika", `/crew/sessions/${s.id}/teams`);
    expect(r.body).toContain('draggable="true"');
    expect(r.body).toContain("kept apart");
    expect(r.body).toContain("new: counts as average");
    expect(r.body).toContain("Move to Team 2");
    expect(r.body).toContain("Menu for Player 1");
    expect(r.body).toContain("Leftovers: 1");
    expect(r.body).toContain("Place in…");
    expect(r.body).toContain("Or keep them as substitutes");
    expect(r.body).toContain("+ Add a pair");
    expect(r.body).toContain("Drag a player onto another");
    for (const gone of ["Swap two players", "Pin</button>", ">Move</button>"])
      expect(r.body).not.toContain(gone);
    expect(pageProblems(r.body)).toEqual([]);
    const done = await post("mika", `/crew/sessions/${s.id}`, { op: "step", step: "make_teams" });
    expect(done.statusCode).toBe(303);
  });

  test("set-up: sections as the sheet groups them, the preview inside the form, a size's own format", async () => {
    const s = await createSession(w, {
      mode: "team_best_of_n",
      team_size: 2,
      template: "single_elimination",
    });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    const r = await page("lead", `/crew/sessions/${s.id}/edit`);
    for (const title of ["Game and art", "When", "Format and players", "Voice", "Points and place"])
      expect(r.body).toContain(title);
    expect(r.body).toMatch(/<b>4<\/b>\s*signed up\s+so far/);
    expect(r.body).toContain('type="range"');
    expect(r.body).toContain('name="best_of"');
    expect(r.body).toContain('name="template_2"');
    expect(r.body.indexOf("Formats for")).toBeGreaterThan(r.body.indexOf("Format and players"));
    expect(r.body.indexOf("Formats for")).toBeLessThan(r.body.indexOf("Voice"));
    const saved = await post("lead", `/crew/sessions/${s.id}/edit`, {
      game_name: "Demo Game",
      starts_at: "2026-10-29T21:30",
      mode: "team_best_of_n",
      team_size: "2",
      template_2: "none",
      template_4: "single_elimination",
      best_of: "3",
      final_best_of: "3",
      match_minutes: "30",
      where_new: "Stage",
    });
    expect(saved.statusCode).toBe(303);
    const got = sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`));
    expect(got).toMatchObject({
      where: "Stage",
      settings: { template: null, best_of: 3, match_minutes: 30 },
    });
  });

  test("set-up after Lock: a new start time saves, the unchanged game and format do not block it", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2");
    await w.matches.lock(s.run_id, true);
    const was = sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`));
    const st = was.settings as Record<string, number | null>;
    const saved = await post("lead", `/crew/sessions/${s.id}/edit`, {
      game_id: (was.game as { id: string }).id,
      starts_at: "2026-10-29T21:30",
      mode: "team_best_of_n",
      team_size: "2",
      template_2: "none",
      best_of: String(st.best_of),
      final_best_of: String(st.final_best_of),
      match_minutes: String(st.match_minutes),
      where_new: "Stage",
    });
    expect(saved.headers.location).not.toContain("error");
    expect(saved.statusCode).toBe(303);
    const got = sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`));
    expect(got).toMatchObject({ where: "Stage" });
    expect(got.starts_at).not.toBe(was.starts_at);
  });

  test("standings: the cut, drawn rows, the tie callout, a trend, CSV and Show on the screens", async () => {
    let n = 0;
    const play = async (order: number[]) => {
      n += 10;
      const s = await createSession(w, { starts_at: at(90 + n).toISOString() });
      await signUp(w, s.id, "p1", "p2");
      await w.matches.lock(s.run_id);
      await w.matches.settle(s.run_id, order);
      return s;
    };
    await play([1, 2]);
    await play([2, 1]);
    const last = await play([2, 1]);
    const r = await page("lead", "/crew/standings");
    expect(r.body).toContain("<th>Tie-break</th>");
    expect(r.body).toContain("<th>Sessions</th>");
    expect(r.body).toContain("<th>Wins</th>");
    expect(r.body).toContain("▼1");
    expect(r.body).toContain("Confirm the 2 finalists");
    expect(r.body).toContain("Export CSV");
    expect(r.body).toContain("Show on the screens");
    expect(r.body).toContain("trn-tile");
    expect(r.body).toContain("+ Add");
    // As a word: ids and form tokens in the page are random and can hold the letters "D3".
    expect(r.body).not.toMatch(/\bD3\b/);
    expect(r.body).not.toContain("Choose File");
    expect(pageProblems(r.body)).toEqual([]);
    const csv = await page("mika", "/crew/standings.csv");
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.body.split("\r\n")[0]).toBe("Place,Player,Points,Sessions,Wins");
    expect(csv.body).toContain("Player 2");
    const shown = await post("mika", "/crew/standings/show", {});
    expect(shown.headers.location).toContain("done=The%20standings%20are%20on%20the%20screens.");
    expect(w.typed("tournament.leaderboard.changed").length).toBeGreaterThan(0);
    // A tie on every rule: drawn, the callout and the record form.
    const pool2 = await createSession(w);
    await signUp(w, pool2.id, "p1", "p2");
    await w.matches.lock(pool2.run_id);
    await w.matches.settle(pool2.run_id, [1, 2]);
    const tied = await page("lead", "/crew/standings");
    expect(tied.body).toContain("are tied on every rule");
    expect(tied.body).toContain("drawn: crew decides");
    expect(tied.body).toContain("Record the tie-break");
    expect(last.id).not.toBe("");
  });

  test("settings: points as boxes, saved through them; the clone picks an event by name", async () => {
    w.series = { demo_old: true, demo_other: false };
    await createSession(w);
    const r = await page("lead", "/crew/settings");
    for (const box of ["rank_1", "rank_2", "rest", "no_show"])
      expect(r.body).toContain(`name="${box}"`);
    for (const label of ["Winner", "Runner-up", "Played", "No-show", "Lobby opens", "Last call"])
      expect(r.body).toContain(label);
    // The final's timings on the screens (#1184, r5-08b), each with its range.
    for (const label of [
      "Big moments on the screens",
      "Champion holds",
      "Finalist intro starts",
      "Each finalist&#39;s card",
    ])
      // prettier-ignore
      expect(r.body).toContain(label);
    expect(r.body).toMatch(/min="1"\s+max="60"\s+name="champion_minutes"/);
    expect(r.body).toMatch(/min="5"\s+max="60"\s+name="finalist_card_seconds"/);
    // The timing strip under them (r5-08b): the intro, the final, its result, the champion lit.
    const strip = [...r.body.matchAll(/<div class="lanstage-strip"[^>]*>([\s\S]*?)<\/div>/g)].map((m) => m[1] ?? "").find((x) => x.includes("the final")) ?? ""; // prettier-ignore
    const parts = strip.replace(/<[^>]+>/g, "|").replace(/\s+/g, " ").split("|").map((x) => x.trim()).filter(Boolean); // prettier-ignore
    expect(parts).toEqual(["intro: the 4 finalists&#39; cards in turn, 10 s each", "the final", "result", "Champion, full screen · 10 min"]); // prettier-ignore
    expect(strip).toContain('class="lanstage-strip__part lanstage-strip__part--full"');
    expect(r.body).toContain("With 4 finalists one round of cards takes 40 s, so the intro plays them 15 times."); // prettier-ignore
    expect(r.body).not.toContain('name="ranks"');
    expect(r.body).toContain('<option value="demo_old"');
    expect(r.body).not.toContain("demo_other");
    expect(r.body).not.toContain("The earlier event");
    const t =
      (await w.call(null, "GET", "/api/tournament/tournaments")).json<{
        tournaments: { id: string }[];
      }>().tournaments[0]?.id ?? "";
    const saved = await post("lead", "/crew/settings", {
      tournament_id: t,
      name: "Demo Game Cup",
      rank_1: "5",
      rank_2: "3",
      rest: "2",
      no_show: "1",
      final_size: "4",
      lobby_minutes: "15",
      last_call_minutes: "30",
      champion_minutes: "20",
      finalist_intro_minutes: "0",
      finalist_card_seconds: "12",
      reason: "Bigger stakes.",
    });
    expect(String(saved.headers.location)).not.toContain("error");
    const got = (await w.call(null, "GET", "/api/tournament/tournaments")).json<{
      tournaments: { settings: { points: unknown } }[];
    }>().tournaments[0]?.settings.points;
    expect(got).toEqual({ ranks: [5, 3], rest: 2, no_show: 1 });
    const timings = (await w.call(null, "GET", "/api/tournament/tournaments")).json<{
      tournaments: { settings: Record<string, unknown> }[];
    }>().tournaments[0]?.settings;
    expect(timings).toMatchObject({ champion_minutes: 20, finalist_intro_minutes: 0, finalist_card_seconds: 12 }); // prettier-ignore
  });

  test("My sessions: a tick per row that saves, row states in words, the day jump bar and links", async () => {
    const open = await createSession(w, { label: "Open" });
    const full = await createSession(w, { label: "Full", places: 1 });
    const closed = await createSession(w, { label: "Closed" });
    const reopened = await createSession(w, { label: "Reopened" });
    await signUp(w, full.id, "p2");
    await signUp(w, open.id, "p1");
    await w.call("mika", "POST", `/api/tournament/sessions/${closed.id}/registration/close`, {});
    await w.call("mika", "POST", `/api/tournament/sessions/${reopened.id}/registration/close`, {});
    await w.call("mika", "POST", `/api/tournament/sessions/${reopened.id}/registration/reopen`, {
      minutes: 15,
    });
    const r = await page("p1", "/");
    expect(r.body).toContain("Each tick saves at once");
    expect(r.body).toContain('class="trn-jump"');
    expect(r.body).toContain("You are in");
    expect(r.body).toContain("Full");
    expect(r.body).toContain("Closed");
    expect(r.body).toMatch(/open again until \d\d:\d\d/);
    expect(r.body).toContain('class="trn-tick trn-tick--on"');
    expect(r.body.replace(/\s+/g, " ")).toContain(
      '<a href="/tournament/standings">Standings</a> · <a href="/tournament/footage">Share a moment</a> · <a href="/tournament/champions">Champions</a>',
    );
    expect(r.body).not.toMatch(/>\s*Leave\s*<\/button>/);
    expect(pageProblems(r.body)).toEqual([]);
    const team = await createSession(w, { label: "Teams", mode: "team_best_of_n", team_size: 5 });
    await signUp(w, team.id, "p1");
    expect((await page("p1", "/")).body).toContain("Solo: the crew places you in a team");
    const standings = await page(null, "/standings");
    expect(standings.statusCode).toBe(200);
  });

  test("champions: the hero with the final ranking, and the awards given", async () => {
    const s = await createSession(w, { label: "Opener" });
    await signUp(w, s.id, "p1", "p2", "p3");
    await w.matches.lock(s.run_id);
    await w.matches.settle(s.run_id, [1, 2, 3]);
    const t = s.tournament_id;
    const final = await createSession(w, {
      is_final: true,
      starts_at: at(300).toISOString(),
      registration_closes_at: at(290).toISOString(),
    });
    await w.call("lead", "PUT", `/api/tournament/tournaments/${t}/finalists`, {
      user_ids: ["u_p1", "u_p2", "u_p3"],
    });
    await w.matches.lock(final.run_id);
    await w.matches.settle(final.run_id, [2, 1, 3]);
    await pool.query(
      `UPDATE tournament_points SET awards = '[{"id":"mvp","name":"MVP","points":2}]' WHERE name = 'Player 3' AND session_id = $1`,
      [s.id],
    );
    const r = await page(null, "/champions");
    expect(r.body).toContain("Champion");
    expect(r.body).toContain("Player 2");
    expect(r.body).toContain("season points");
    expect(r.body).toContain("trn-pcard");
    expect(r.body).toContain("Final ranking");
    expect(r.body).toContain("‹ Tournament");
    expect(r.body).toContain("trn-pcard__avatar");
    expect(r.body).toContain("2nd</span>");
    expect(r.body).toContain("MVP");
    expect(r.body).toContain("Session winners");
    expect(
      json(await w.call(null, "GET", `/api/tournament/tournaments/${t}/champions`)).final,
    ).not.toBeNull();
  });
});
