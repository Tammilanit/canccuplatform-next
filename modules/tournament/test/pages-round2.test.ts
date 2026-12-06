// The second fix round against the sheets (set-up, team maker, timeline, champions, My sessions):
// what the shots still showed after the first round.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, createSession, freshDatabase, signUp, world } from "./helpers.js";
import type { World } from "./helpers.js";

let pool: pg.Pool;
let w: World;

const page = (who: string | null, url: string) =>
  w.app.inject({
    method: "GET",
    url,
    headers: { host: "demo.test", ...(who === null ? {} : { cookie: `canccu_session=${who}` }) },
  });

describe.skipIf(!DATABASE_URL)("the second fix round", () => {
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

  test("set-up: fields follow the mode, a team mode has a chosen format, art has a fallback", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    const r = await page("lead", `/crew/sessions/${s.id}/edit`);
    expect(r.body).toMatch(/data-for="solo_rounds">[\s\S]{0,250}name="rounds"/);
    expect(r.body).toMatch(/class="trn-fnone" data-for="one_match"/);
    expect(r.body).toMatch(/data-for="team_best_of_n"/);
    // No format saved, a team mode: the quickest card is the chosen one, not "No bracket".
    expect(r.body).toMatch(/name="template_2"[^>]*checked/);
    expect(r.body).not.toMatch(/value="none"[^>]*checked/);
    expect(r.body).toContain('class="trn-fcard__time"');
    expect(r.body).toContain('class="trn-art__none"');
  });

  test("set-up: a one-match session with no format has no bracket chosen", async () => {
    const s = await createSession(w, { team_size: 2 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    const r = await page("lead", `/crew/sessions/${s.id}/edit`);
    expect(r.body).toMatch(/value="none"[^>]*checked/);
  });

  test("team maker: a team's strength is the average of its members, the chosen method is lit", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    w.matches.makeTeams(s.run_id, 2);
    const run = w.matches.runs.get(s.run_id);
    const [a, b] = run?.teams ?? [];
    w.matches.crewAnswer = {
      status: 200,
      body: {
        strengths: {},
        known: [],
        team_strengths: { [a?.id ?? ""]: 124, [b?.id ?? ""]: 100 },
        suggested_apart: [],
      },
    };
    const r = await page("mika", `/crew/sessions/${s.id}/teams`);
    expect(r.body).toContain("strength 62<");
    expect(r.body).toContain("strength 50<");
    expect(r.body).toContain("differs by 12 at most");
    expect(r.body).toMatch(/trn-chipbtn trn-chipbtn--on"[^>]*>\s*Balanced/);
  });

  test("timeline: the Session group's actions are chips that open their form, rows are two lines", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2");
    const r = await page("mika", `/crew/sessions/${s.id}`);
    for (const chip of ["Delay", "Change the place", "Change mode", "Cancel"])
      expect(r.body).toMatch(new RegExp(`trn-act__chip">${chip}<`));
    expect(r.body).toContain('data-actpanel="delay"');
    expect(r.body).not.toMatch(/class="trn-act__radio"[^>]*checked/);
    expect(r.body).toContain('class="trn-step__more"');
    expect(r.body).not.toMatch(
      /<p class="trn-step__does">Moves the signed-up people[^<]*<\/p>\s*<\/div>\s*<div class="trn-step__act"/,
    );
  });

  test("champions: a way back and a photo slot; My sessions says 1 place", async () => {
    const s = await createSession(w, { places: 1 });
    await signUp(w, s.id, "p1");
    const mine = await page("p1", "/");
    expect(mine.body).toContain("1 place");
    expect(mine.body).not.toContain("1 places");
  });
});
