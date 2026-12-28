/** Studio → Moments → Scenes (sheet 12) and the scene on On air (mockup 14), as a browser uses them. */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { loadScenes } from "../src/scene-store.js";
import { DATABASE_URL, freshDatabase } from "./helpers.js";
import { appWorld } from "./app.js";
import type { AppWorld } from "./app.js";

const run = DATABASE_URL ? describe : describe.skip;
const form = { form: true };

run("the Scenes page", () => {
  let pool: pg.Pool | undefined;
  let w: AppWorld;
  let agendaDown = false;
  beforeEach(async () => {
    agendaDown = false;
    if (pool !== undefined) {
      await w.app.close();
      await pool.end();
    }
    pool = await freshDatabase();
    w = await appWorld(pool, {
      kinds: () =>
        agendaDown
          ? Promise.reject(new Error("the agenda does not answer"))
          : Promise.resolve([
              { key: "tournament", name: "Tournament" },
              { key: "ceremony", name: "Prize ceremony" },
              { key: "doors", name: "Doors" },
            ]),
      agenda: () =>
        Promise.resolve({
          agenda_version: 1,
          items: [
            {
              id: "ai_1",
              kind: "tournament",
              zone: null,
              visibility: "public",
              status: "scheduled",
              starts_at: "2026-01-01T20:00:00Z",
              ends_at: "2026-01-01T22:00:00Z",
            },
          ],
        }),
    });
    await w.tx("demo", (c) =>
      c.query(`INSERT INTO moments_zones (zone_key) VALUES ('main'), ('stage')`),
    );
  });
  afterAll(async () => {
    await w.app.close();
    await pool?.end();
  });

  const stored = () => w.tx("demo", (c) => loadScenes(c));

  it("draws the top card, the list in order in words, read-only for a reader", async () => {
    const page = await w.call("reader", "GET", "/scenes");
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("Scenes change the screens by themselves as the day goes on.");
    expect(page.body).toContain('class="moments-band');
    const order = ["Quiet", "Wind down", "Doors", "Peak", "Daytime"].map((n) =>
      page.body.indexOf(`>${n}<`),
    );
    expect(order.every((at, i) => at > 0 && (i === 0 || at > (order[i - 1] ?? 0)))).toBe(true);
    // The list names the kinds by the event's names with no editor open, too.
    expect(page.body).toContain("Tournament or Prize ceremony is on, or the crew button");
    expect(page.body).toContain("Always, when nothing above fits");
    for (const writing of ["Reset to default", "Peak now", "+ New", "Save scene", "▲"])
      expect(page.body).not.toContain(writing);
    // A reader gets no link to an editor that never opens; the row says what the scene changes.
    expect(page.body).not.toContain("scenes?edit=");
    expect(page.body).toContain("a step livelier · stage: peak");
  });

  it("keeps the kinds' stored words in the list when the agenda does not answer", async () => {
    agendaDown = true;
    const page = await w.call("reader", "GET", "/scenes");
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("Tournament or Ceremony is on, or the crew button");
  });

  it("opens New, adds and removes a reason without saving, then saves it above the catch-all", async () => {
    const fresh = await w.call("admin", "GET", "/scenes?new=1");
    expect(fresh.body).toContain('name="new" value="yes"');
    expect(fresh.body).toContain("Always, when nothing above fits.");
    expect(fresh.body).not.toContain(`action="/moments/scenes/delete"`);
    const base = { new: "yes", key: "", revision: "0", name: "Late peak", reasons: "0" };
    const added = await w.call("admin", "POST", "/scenes/draft", { ...base, add: "agenda" }, form);
    expect(added.statusCode).toBe(200);
    expect(added.body).toContain('name="c0_type" value="agenda"');
    // The first kind the event has is picked, by its name, and the rest wait under "+ Kind".
    expect(added.body).toMatch(/name="c0_kinds"\s+value="tournament"\s+checked/);
    expect(added.body).toContain("+ Kind");
    expect((await stored()).copied).toBe(false);
    const dropped = await w.call(
      "admin",
      "POST",
      "/scenes/draft",
      { ...base, reasons: "1", c0_type: "agenda", c0_kinds: "tournament", drop: "0" },
      form,
    );
    expect(dropped.body).not.toContain('name="c0_type"');
    expect(dropped.body).toContain('value="Late peak"');
    const none = await w.call(
      "admin",
      "POST",
      "/scenes/save",
      { ...base, reasons: "1", c0_type: "agenda", c0_mode: "on" },
      form,
    );
    expect(none.statusCode).toBe(200);
    expect(none.body).toContain("Pick at least one kind for the run of show");
    const entries = [
      ...Object.entries({ ...base, reasons: "3" }),
      ["zone_mode", "some"],
      ["zone", "stage"],
      ["c0_type", "time"],
      ["c0_from", "22:00"],
      ["c0_to", "03:00"],
      ["c1_type", "agenda"],
      ["c1_kinds", "ceremony"],
      ["c1_kinds", "tournament"],
      ["c1_mode", "within"],
      ["c1_within", "15"],
      ["c2_type", "crew"],
      ["c2_minutes", "45"],
      ["motion", "party"],
      ["stage_mood", "peak"],
      ["layout_main", "dashboard"],
      ["layout_stage", ""],
      ["palette_primary_on", "yes"],
      ["palette_primary", "#112233"],
      ["palette_accent", "#445566"],
      ["sound", "off"],
      ["hero_off", "playlist"],
      ["hold_minutes", "20"],
      ["blend_seconds", "30"],
    ];
    const save = await w.call("admin", "POST", "/scenes/save", entries, form);
    expect(save.statusCode).toBe(303);
    expect(save.headers.location).toMatch(/^\/moments\/scenes\?edit=late-peak&done=/);
    const list = (await stored()).scenes;
    expect(list.map((s) => s.key)).toEqual([
      "quiet",
      "wind_down",
      "doors",
      "peak",
      "late-peak",
      "daytime",
    ]);
    expect(list[4]).toEqual({
      key: "late-peak",
      name: "Late peak",
      preset: null,
      zones: ["stage"],
      when: [
        { type: "time", from: "22:00", to: "03:00" },
        { type: "agenda", kinds: ["ceremony", "tournament"], starts_within_minutes: 15 },
        { type: "crew", minutes: 45 },
      ],
      then: {
        motion: "party",
        layouts: { main: "dashboard" },
        stage_mood: "peak",
        palette: { primary: "#112233" },
        sound: false,
        quiet: false,
        hero_off: ["playlist"],
      },
      hold_minutes: 20,
      blend_seconds: 30,
    });
    const page = await w.call("admin", "GET", "/scenes?edit=late-peak");
    expect(page.body).toContain("moments-scene-row--chosen");
    expect(page.body).toContain("Between 22:00 and 03:00, or Prize ceremony or Tournament start");
  });

  // #1709 review: a draft round trip keeps the revision the form was opened at, so a stale draft
  // still meets the conflict instead of saving over another organiser's change.
  it("keeps the form's revision through a draft, so a stale save is refused", async () => {
    const peak = { key: "peak", name: "Peak", reasons: "1", c0_type: "crew", c0_minutes: "30" };
    const b = await w.call(
      "admin",
      "POST",
      "/scenes/save",
      { ...peak, revision: "0", name: "Peak B" },
      form,
    );
    expect(b.statusCode).toBe(303);
    const a = { ...peak, revision: "0", name: "Peak A" };
    const draft = await w.call("admin", "POST", "/scenes/draft", { ...a, add: "time" }, form);
    expect(draft.statusCode).toBe(200);
    expect(draft.body).toMatch(/action="\/moments\/scenes\/save"[\s\S]*?name="revision" value="0"/);
    const save = await w.call("admin", "POST", "/scenes/save", a, form);
    expect(save.statusCode).toBe(200);
    expect(save.body).toContain("Not saved");
    expect(save.body).toMatch(/action="\/moments\/scenes\/save"[\s\S]*?name="revision" value="0"/);
    expect((await stored()).scenes.find((s) => s.key === "peak")?.name).toBe("Peak B");
  });

  it("refuses in words, moves, deletes and resets", async () => {
    const bad = await w.call(
      "admin",
      "POST",
      "/scenes/save",
      {
        key: "peak",
        revision: "0",
        name: "Peak",
        reasons: "1",
        c0_type: "time",
        c0_from: "25:00",
        c0_to: "03:00",
      },
      form,
    );
    expect(bad.statusCode).toBe(200);
    expect(bad.body).toContain("Not saved");
    expect(bad.body).not.toContain("`");
    const up = await w.call(
      "admin",
      "POST",
      "/scenes/move",
      { key: "peak", by: "-1", revision: "0" },
      form,
    );
    expect(up.headers.location).toContain("done=");
    expect((await stored()).scenes.map((s) => s.key)).toEqual([
      "quiet",
      "wind_down",
      "peak",
      "doors",
      "daytime",
    ]);
    await w.call("admin", "POST", "/scenes/delete", { key: "peak", revision: "1" }, form);
    expect((await stored()).scenes.map((s) => s.key)).not.toContain("peak");
    const reset = await w.call("admin", "POST", "/scenes/reset", { revision: "2" }, form);
    expect(reset.headers.location).toContain("done=");
  });

  it("shows each zone's scene on On air and puts Peak on with one tap", async () => {
    await w.call("admin", "POST", "/scenes/reset", { revision: "0" }, form);
    const onAir = await w.call("crew", "GET", "/on-air");
    expect(onAir.body).toContain("Scene: Daytime");
    expect(onAir.body).toContain("Peak now");
    const tap = await w.call(
      "crew",
      "POST",
      "/scenes/peak/take",
      { from: "on-air", idempotency_key: "tap-0000001" },
      form,
    );
    expect(tap.statusCode).toBe(303);
    expect(tap.headers.location).toMatch(/^\/moments\/on-air\?done=/);
    const after = await w.call("crew", "GET", "/on-air");
    expect(after.body).toContain("Scene: Peak");
    expect(after.body).toContain("the crew pressed it");
    expect(after.body).toContain("End Peak");
    const reader = await w.call("reader", "POST", "/scenes/peak/take", { from: "on-air" }, form);
    expect(reader.statusCode).toBe(403);
  });
});
