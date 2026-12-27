// The second fix round against the sheets (set-up, team maker, timeline, champions, My sessions):
// what the shots still showed after the first round.
import { readFileSync } from "node:fs";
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
    headers: { host: "demo.test", ...(who === null ? {} : { cookie: `lanstage_session=${who}` }) },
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

  test("the standings page: the confirmed finalists are player cards, photo tiles are portrait", async () => {
    const s = await createSession(w, { label: "Opener" });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    await w.matches.lock(s.run_id);
    await w.matches.settle(s.run_id, [1, 2, 3, 4]);
    await w.call("lead", "PUT", `/api/tournament/tournaments/${s.tournament_id}/finalists`, {
      user_ids: ["u_p1", "u_p2", "u_p3", "u_p4"],
    });
    const r = await page("lead", "/crew/standings");
    expect(r.body.match(/<article class="trn-pcard trn-pcard--a\d"/g)?.length).toBe(4);
    expect(r.body).not.toContain("Confirmed:");
    expect(r.body).toContain("First win");
    // The finalists' row is full width, above the Photos panel, not inside the band with it.
    expect(r.body.indexOf('aria-label="The finalists"')).toBeLessThan(r.body.indexOf("Photos"));
    expect(r.body).not.toMatch(
      /lanstage-band">\s*<div class="lanstage-card">\s*<h2[^>]*>The final:/,
    );
    expect(r.body).toContain("season points");
    expect(r.body.match(/class="trn-tile trn-tile--portrait"/g)?.length).toBe(3);
    expect(r.body).toContain('class="trn-tile"');
  });
});

describe("the fix round's styles", () => {
  const css = (f: string) => readFileSync(new URL(`../static/${f}`, import.meta.url), "utf8");
  test("a format card has one button: Choose is shown, Chosen only on the checked card", () => {
    const f = css("format.css");
    expect(f).toMatch(/\.trn-fcard__on \{\s*display: none;/);
    expect(f).toMatch(/\.trn-fcard__off \{\s*display: block;/);
    expect(f).toMatch(/checked \+ \.trn-fcard__body \.trn-fcard__off \{\s*display: none;/);
    // setup.css loads before format.css: no second rule there may fight these.
    expect(css("setup.css")).not.toMatch(/\.trn-fcard__(on|off)/);
  });
  test("the match count is the big number", () => {
    expect(css("format.css")).toMatch(/\.trn-fcard__num \{\s*font-size: 3rem/);
  });
  test("the step's ? is a small round icon, not the 44px summary", () => {
    const d = css("desk.css");
    const rule = d.slice(d.indexOf(".trn-step__more > summary {"));
    expect(rule.slice(0, rule.indexOf("}"))).toMatch(/min-height: 0;/);
    expect(rule.slice(0, rule.indexOf("}"))).toMatch(/width: 1\.5rem;\s*height: 1\.5rem;/);
  });
  test("the Winner, Second and Third photos are 3:4 with cover", () => {
    expect(css("setup.css")).toMatch(
      /trn-tile--portrait \.trn-tile__pick \{\s*aspect-ratio: 3 \/ 4;/,
    );
    expect(css("card.css")).toMatch(
      /\.trn-pcard__photo \{[^}]*aspect-ratio: 3 \/ 4;[^}]*object-fit: cover/,
    );
    expect(css("hub.css")).toMatch(
      /\.trn-ranking__photo \{[^}]*aspect-ratio: 3 \/ 4;[^}]*object-fit: cover/,
    );
  });

  test("keeps the card's best result on one line, its badges in one row and its points big (sheet 08)", () => {
    const card = css("card.css");
    expect(card).toMatch(
      /\.trn-pcard__best span \{[^}]*white-space: nowrap;[^}]*text-overflow: ellipsis/,
    );
    expect(card).toMatch(/\.trn-pcard__badges \{[^}]*flex-wrap: nowrap;/);
    // The champions' hero has the room: its badges wrap, never cut mid-word on a phone (#1644).
    expect(card).toMatch(/\.trn-pcard--hero \.trn-pcard__badges \{[^}]*flex-wrap: wrap;/);
    expect(card).toMatch(
      /\.trn-pcard__big \{[^}]*font-size: calc\(1\.6 \* var\(--lanstage-text-2xl\)\)/,
    );
  });
});
