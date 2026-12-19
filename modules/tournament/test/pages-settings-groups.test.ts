// The Settings tab grouped as frame r5-08b (#1230, the product owner on 2026-12-16): one wide card
// for the tournament's own settings, each group's fields on one row with its unit beside the box,
// the read-only rules as their own block after Save, and "Another tournament" with "Copy from the
// last event" in one card beside the AI reader, so no two cards of uneven height share a row.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, createSession, freshDatabase, world, type World } from "./helpers.js"; // prettier-ignore

let pool: pg.Pool;
let w: World;

const settings = async () =>
  (
    await w.app.inject({
      method: "GET",
      url: "/crew/settings",
      headers: { host: "demo.test", cookie: "lanstage_session=lead" },
    })
  ).body;

/** The markup from `from` up to the next card's opening, or to the end. */
function cardAt(body: string, from: number): string {
  const next = body.indexOf('<div class="lanstage-card', from + 1);
  return body.slice(from, next === -1 ? undefined : next);
}

describe.skipIf(!DATABASE_URL)("the tournament's Settings tab", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    w.series = { demo_old: true };
    await createSession(w);
  });

  test("the tournament's own settings are one wide card, above the band of the others", async () => {
    const body = await settings();
    const own = body.indexOf('<div class="lanstage-card trn-settings"');
    const band = body.indexOf('<div class="lanstage-band trn-settings-band">');
    expect(own).toBeGreaterThan(-1);
    expect(band).toBeGreaterThan(own);
    expect(body.slice(own, band)).toContain('name="champion_minutes"');
  });

  test("each group's fields share one row, the unit beside its box", async () => {
    const body = await settings();
    const rows = [...body.matchAll(/<div class="trn-boxes">([\s\S]*?)<\/div>\s*(?=<p|<div class="lanstage-strip|<details)/g)].map((m) => m[1] ?? ""); // prettier-ignore
    const names = (row: string) => [...row.matchAll(/name="(\w+)"/g)].map((m) => m[1]);
    expect(rows.map(names)).toContainEqual(["lobby_minutes", "last_call_minutes", "final_size"]);
    expect(rows.map(names)).toContainEqual(["champion_minutes", "finalist_intro_minutes", "finalist_card_seconds"]); // prettier-ignore
    expect(body).toMatch(/<span class="trn-box__field"\s*><input[^>]*name="champion_minutes"[^>]*\/><small class="trn-unit">min<\/small><\/span/); // prettier-ignore
    expect(body).toContain('href="/tournament/static/settings.css"');
    const css = await w.app.inject({ method: "GET", url: "/static/settings.css", headers: { host: "demo.test" } }); // prettier-ignore
    expect(css.statusCode).toBe(200);
    expect(css.body).toMatch(/\.trn-box__field \{\s*display: flex;/);
  });

  test("the read-only rules are their own block, after the form and its Save", async () => {
    const body = await settings();
    const own = body.indexOf('<div class="lanstage-card trn-settings"');
    const card = cardAt(body, own);
    const save = card.indexOf(">Save<");
    const formEnd = card.indexOf("</form>");
    const rules = card.indexOf('class="trn-rules"');
    expect(save).toBeGreaterThan(-1);
    expect(formEnd).toBeGreaterThan(save);
    expect(rules).toBeGreaterThan(formEnd);
    expect(card.slice(rules)).toContain("Registration closes");
    expect(card.slice(rules)).toContain("Tie-break");
    expect(card.slice(0, formEnd)).not.toContain("Tie-break");
  });

  test("Another tournament and the copy from the last event are one card", async () => {
    const body = await settings();
    // The band's two cards share one height (settings.css), so no gap opens under the shorter.
    expect(body).toMatch(/<div class="lanstage-band trn-settings-band">\s*<div class="lanstage-card trn-more"/); // prettier-ignore
    const css = await w.app.inject({ method: "GET", url: "/static/settings.css", headers: { host: "demo.test" } }); // prettier-ignore
    expect(css.body).toMatch(
      /\.lanstage-band\.trn-settings-band > \.lanstage-card \{\s*align-self: stretch;/,
    );
    const card = cardAt(body, body.indexOf('<div class="lanstage-card trn-more"'));
    expect(card).toContain("Another tournament");
    expect(card).toContain("Copy from the last event");
    expect(card).toContain('id="clone"');
    expect(card).toContain('<option value="demo_old"');
  });
});
