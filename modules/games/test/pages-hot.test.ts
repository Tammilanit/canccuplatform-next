/** The Games page's Hot games tab (#1266, O2, the pack's sheet 06): settings through admin, the preview. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { ADMIN_SETTINGS, DATABASE_URL, TRUNCATE, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { location, open, post, text } from "./page-helpers.js";

describe.skipIf(!DATABASE_URL)("the Hot games tab", () => {
  let pool: pg.Pool;
  let w: World;
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    await w.refresh();
  });

  /** Five players come to Racing League over five minutes, an hour ago: one surge at the defaults. */
  async function aSurge() {
    const start = w.now.getTime() - 3600_000;
    for (let m = 0; m < 6; m += 1) {
      w.now = new Date(start + m * 60_000);
      await w.counted("demo", [
        { application_id: "100000000000000001", name: "Racing League", players: m },
      ]);
    }
    w.now = new Date(start + 3600_000);
  }

  it("shows the settings as admin keeps them, with the last 24 hours", async () => {
    await aSurge();
    Object.assign(ADMIN_SETTINGS, { version: 3, values: { surge_threshold: 4, surge_rise: "2" } });
    const r = await open(w, "admin", "/crew/hot");
    expect(r.statusCode).toBe(200);
    const t = text(r);
    for (const part of [
      "Hot games",
      "Players it takes",
      "Only while it is rising",
      "Before the same game again",
      "The last 24 hours with these settings",
    ])
      expect(t).toContain(part);
    expect(t).toMatch(/1 hot game\b/);
    expect(t).toContain("Racing League");
    expect(r.body).toMatch(/name="settings_version" value="3"/);
    expect(r.body).toMatch(
      /type="range"[^>]*name="surge_threshold"|name="surge_threshold"[^>]*type="range"/,
    );
  });

  it("draws no hot game as the big 0 on the day's line, its hours marked, no dots", async () => {
    const r = await open(w, "admin", "/crew/hot");
    const t = text(r);
    expect(t).toMatch(/0 hot games none in the last 24 hours/);
    expect(r.body).not.toContain("gms-day__dot");
    // Four hour ticks with their times in the event's zone, then now (T0 is 18:00 in Helsinki).
    expect(
      [...r.body.matchAll(/class="gms-day__tick[^"]*"[^>]*>([^<]*)</g)].map((m) => m[1]?.trim()),
    ).toEqual(["18:00", "00:00", "06:00", "12:00", "18:00"]);
  });

  it("previews other settings before they are saved", async () => {
    await aSurge();
    const t = text(
      await open(w, "admin", "/crew/hot?surge_threshold=9&surge_rise=2&surge_cooldown_minutes=15"),
    );
    expect(t).toMatch(/0 hot games/);
    expect(t).toContain("Not saved yet");
  });

  it("falls back to the saved value, not the default, for a tried value out of range", async () => {
    Object.assign(ADMIN_SETTINGS, {
      version: 3,
      values: { surge_threshold: 7, surge_rise: "4", surge_cooldown_minutes: 30 },
    });
    for (const q of [
      "surge_threshold=abc&surge_rise=x&surge_cooldown_minutes=0",
      "surge_threshold=900&surge_rise=4&surge_cooldown_minutes=30",
    ]) {
      const r = await open(w, "admin", `/crew/hot?${q}`);
      expect(r.body).toMatch(
        /name="surge_threshold"[^>]*value="7"|value="7"[^>]*name="surge_threshold"/,
      );
      expect(text(r)).not.toContain("Not saved yet");
    }
  });

  /** The switch's own input tag, to read whether it is drawn ticked. */
  const switchTag = (body: string) => /<input[^>]*id="gms-surges"[^>]*>/.exec(body)?.[0] ?? "";

  it("keeps the switch as tried while the preview reloads", async () => {
    Object.assign(ADMIN_SETTINGS, { version: 1, values: { surges: true } });
    const off = await open(w, "admin", "/crew/hot?surges=off&surge_threshold=6");
    expect(switchTag(off.body)).not.toBe("");
    expect(switchTag(off.body)).not.toMatch(/\bchecked\b/);
    const offOnly = await open(w, "admin", "/crew/hot?surges=off&surge_threshold=4");
    expect(text(offOnly)).toContain("Not saved yet");
    // The hidden "off" comes first and the ticked switch's "on" after it: the last one wins.
    const on = await open(w, "admin", "/crew/hot?surges=off&surges=on&surge_threshold=6");
    expect(switchTag(on.body)).toMatch(/\bchecked\b/);
  });

  it("lets a moderator without the write right try settings in the preview, never save", async () => {
    await aSurge();
    const r = await open(w, "previewer", "/crew/hot");
    expect(r.statusCode).toBe(200);
    expect(r.body).not.toMatch(/<input[^>]*name="surge_threshold"[^>]*disabled/);
    expect(r.body).not.toMatch(/<input[^>]*id="gms-surges"[^>]*disabled/);
    expect(r.body).not.toMatch(/type="submit">\s*Save/);
    expect(text(r)).toMatch(/1 hot game/);
    const tried = await open(w, "previewer", "/crew/hot?surges=off&surges=on&surge_threshold=9");
    expect(text(tried)).toMatch(/0 hot games/);
    expect(text(tried)).toContain("Not saved yet");
  });

  it("saves through admin's settings API with the version read", async () => {
    Object.assign(ADMIN_SETTINGS, { version: 2, values: { surges: true, surge_threshold: 4 } });
    const r = await post(w, "admin", "/crew/hot", {
      settings_version: "2",
      surges: "on",
      surge_threshold: "6",
      surge_rise: "4",
      surge_cooldown_minutes: "60",
    });
    expect(r.statusCode).toBe(303);
    expect(location(r)).not.toContain("error=");
    expect(ADMIN_SETTINGS.values).toEqual({
      surges: true,
      surge_threshold: 6,
      surge_rise: "4",
      surge_cooldown_minutes: 60,
    });
  });

  it("turns hot games off with the switch", async () => {
    await post(w, "admin", "/crew/hot", {
      settings_version: "0",
      surges: "off",
      surge_threshold: "4",
      surge_rise: "2",
      surge_cooldown_minutes: "15",
    });
    expect(ADMIN_SETTINGS.values.surges).toBe(false);
  });

  it("says someone saved meanwhile on a stale version", async () => {
    Object.assign(ADMIN_SETTINGS, { version: 5, values: {} });
    const r = await post(w, "admin", "/crew/hot", { settings_version: "4", surge_threshold: "6" });
    expect(decodeURIComponent(location(r))).toContain("Someone saved meanwhile");
  });

  it("says so in words when admin cannot be read", async () => {
    ADMIN_SETTINGS.down = true;
    const r = await open(w, "admin", "/crew/hot");
    expect(text(r)).toContain("can't be read right now");
  });

  it("shows the settings read only, without the preview, to a settings reader", async () => {
    const r = await open(w, "admin", "/crew/hot");
    expect(r.body).toMatch(/Save/);
    // The games' other crew see them read-only (#746); a member of no part sees nothing.
    const crew = await open(w, "crew", "/crew/hot");
    expect(crew.statusCode).toBe(200);
    expect(crew.body).toMatch(/<input[^>]*name="surge_threshold"[^>]*disabled/);
    expect(crew.body).not.toMatch(/type="submit">\s*Save/);
    expect((await open(w, "member", "/crew/hot")).statusCode).toBe(403);
  });

  it("lets the games lead save the settings through admin (#746)", async () => {
    const r = await post(w, "lead", "/crew/hot", {
      settings_version: "0",
      surges: "on",
      surge_threshold: "7",
      surge_rise: "2",
      surge_cooldown_minutes: "15",
    });
    expect(r.statusCode).toBe(303);
    expect(location(r)).not.toContain("error=");
    expect(ADMIN_SETTINGS.values.surge_threshold).toBe(7);
  });

  it("refuses a save without the settings write right", async () => {
    const r = await post(w, "moderator", "/crew/hot", {
      settings_version: "0",
      surge_threshold: "6",
    });
    expect(r.statusCode).toBe(403);
    expect(ADMIN_SETTINGS.puts).toEqual([]);
  });
});
