/** Studio → Moments: On air, Spotlight, Priorities and History, drawn and used as a browser does. */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { DEFAULT_ORDER } from "../src/arbiter.js";
import { applyClaims } from "../src/placements.js";
import { addZone } from "../src/store.js";
import { DATABASE_URL, claims, freshDatabase } from "./helpers.js";
import { appWorld, idOf, json } from "./app.js";
import type { AppWorld } from "./app.js";

const run = DATABASE_URL ? describe : describe.skip;
const form = { form: true };

run("the Moments pages", () => {
  let pool: pg.Pool | undefined;
  let w: AppWorld;
  beforeEach(async () => {
    // The world of the test before, if any: both are set together.
    if (pool !== undefined) {
      await w.app.close();
      await pool.end();
    }
    pool = await freshDatabase();
    w = await appWorld(pool);
  });
  afterAll(async () => {
    await w.app.close();
    await pool?.end();
  });

  it("sends a signed-out browser to sign in and back, and opens On air while live, Priorities before", async () => {
    const out = await w.call(null, "GET", "/on-air?zone=main");
    expect(out.statusCode).toBe(303);
    expect(out.headers.location).toBe("/admin/sign-in?next=%2Fmoments%2Fon-air%3Fzone%3Dmain");
    expect((await w.call("reader", "GET", "/")).headers.location).toBe("/moments/on-air");
    expect(
      (await w.call("reader", "GET", "/", undefined, { host: "draft.test" })).headers.location,
    ).toBe("/moments/priorities");
    expect((await w.call("nobody", "GET", "/on-air")).headers.location).toBe("/admin/sign-in");
  });

  it("draws On air per zone with what is placed, what waits and why, and the crew's actions", async () => {
    await w.call("crew", "POST", "/api/moments/spotlight", {
      show: "message",
      title: "Pizza is here",
    });
    const low = await w.call("crew", "POST", "/api/moments/spotlight", {
      show: "message",
      title: "Waiting one",
    });
    await w.tx("demo", async (c) => {
      await addZone(c, "main");
      await applyClaims(c, claims("main", [[`${idOf(low)}.main`, "hero"]]), w.now, w.engine);
    });
    const page = await w.call("crew", "GET", "/on-air");
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-security-policy"]).toContain("frame-src 'self'");
    expect(page.body).toContain("Pizza is here");
    // The newer spotlight cut the first, which waits in the zone's queue (#777).
    expect(page.body).toContain("Waiting");
    expect(page.body).toContain("Move forward");
    expect(page.body).toContain("End in zone");
    expect(page.body).toContain("Spotlight…");
    expect(page.body).not.toContain("Press and hold 2 s");
    const admin = await w.call("admin", "GET", "/on-air");
    expect(admin.body).toContain("Press and hold 2 s");
    const reader = await w.call("reader", "GET", "/on-air");
    expect(reader.body).not.toContain("End in zone");
  });

  it("starts a spotlight from the form on the zones ticked, and says so", async () => {
    await w.tx("demo", (c) =>
      c.query(`INSERT INTO moments_zones (zone_key) VALUES ('main'), ('stage')`),
    );
    const formPage = await w.call("crew", "GET", "/spotlight");
    expect(formPage.body).toContain('name="idempotency_key"');
    const body = new URLSearchParams({
      idempotency_key: "form-key-0001",
      show: "message",
      title: "Doors open",
      duration_seconds: "600",
    });
    body.append("zone", "main");
    body.append("zone", "stage");
    const r = await w.app.inject({
      method: "POST",
      url: "/spotlight",
      headers: {
        host: "demo.test",
        cookie: "lanstage_session=crew",
        "content-type": "application/x-www-form-urlencoded",
      },
      payload: body.toString(),
    });
    expect(r.statusCode).toBe(303);
    expect(r.headers.location).toBe("/moments/on-air?done=Spotlight%20on%20air.");
    const [e, f] = w.events("demo");
    expect(f?.data.override).toMatchObject({ zones: ["stage"] });
    expect(e?.data.override).toMatchObject({
      zones: ["main"],
      content: { title: "Doors open", from_crew: true },
    });
    expect(e?.data.override).toMatchObject({
      expires_at: new Date(w.now.getTime() + 600_000).toISOString(),
    });
  });

  it("asks once more for an emergency sent without the hold, and starts it after", async () => {
    const ask = await w.call(
      "admin",
      "POST",
      "/emergency",
      { idempotency_key: "emergency-001" },
      form,
    );
    expect(ask.statusCode).toBe(200);
    expect(ask.body).toContain("Start the emergency");
    expect(w.events("demo")).toHaveLength(0);
    const go = await w.call(
      "admin",
      "POST",
      "/emergency",
      { idempotency_key: "emergency-001", held: "yes" },
      form,
    );
    expect(go.statusCode).toBe(303);
    expect(w.events("demo")[0]?.data.override).toMatchObject({ rank: 100 });
    const page = await w.call("admin", "GET", "/on-air");
    expect(page.body).toContain("End emergency");
  });

  it("previews a split moment by the override its zone holds", async () => {
    await w.tx("demo", (c) => c.query(`INSERT INTO moments_zones (zone_key) VALUES ('main')`));
    const own = [
      "emergency",
      "spotlight",
      "stream",
      "announcement",
      "storyboard",
      "tournament",
      "finals",
      "hot_game",
      "reactions",
      "ticker",
    ];
    await w.call("admin", "PUT", "/api/moments/priorities", {
      order: [...DEFAULT_ORDER],
      zones: [{ zone_key: "main", order: own }],
      revision: 0,
    });
    const spot = await w.call("crew", "POST", "/api/moments/spotlight", {
      show: "message",
      title: "Split",
    });
    // The draft gives main the event's order back: the zone still holds `<id>.main`.
    const page = await w.call(
      "admin",
      "GET",
      `/priorities?scope=main&order=${DEFAULT_ORDER.join(",")}`,
    );
    expect(page.body).toContain(`${idOf(spot)}.main&quot;:70`);
  });

  it("moves a class in a draft order, previews it with its ranks, and saves it live", async () => {
    await w.tx("demo", (c) => c.query(`INSERT INTO moments_zones (zone_key) VALUES ('main')`));
    const spot = await w.call("crew", "POST", "/api/moments/spotlight", {
      show: "message",
      title: "Live",
    });
    const page = await w.call(
      "admin",
      "GET",
      "/priorities?scope=&order=emergency,spotlight,stream,announcement,storyboard,tournament,finals,hot_game,reactions,ticker",
    );
    expect(page.body).toContain("Not saved yet");
    expect(page.body).toContain('src="/screen/zones/main"');
    expect(page.body).toContain(`${idOf(spot)}.main&quot;:90`);
    const save = await w.call(
      "admin",
      "POST",
      "/priorities",
      {
        scope: "",
        order:
          "emergency,spotlight,stream,announcement,storyboard,tournament,finals,hot_game,reactions,ticker",
        revision: "0",
        do: "save",
      },
      form,
    );
    expect(save.statusCode).toBe(303);
    expect(save.headers.location).toContain("done=");
    expect(w.events("demo").at(-1)?.data).toMatchObject({ changed: ["rank"] });
    const zone = await w.call(
      "admin",
      "POST",
      "/priorities",
      {
        scope: "main",
        order:
          "emergency,stream,announcement,spotlight,storyboard,tournament,finals,hot_game,reactions,ticker",
        revision: "1",
        do: "save",
      },
      form,
    );
    expect(zone.headers.location).toContain("done=");
    const rules = await w.call("reader", "GET", "/priorities");
    expect(rules.body).toContain("Built-in rules");
    expect(rules.body).not.toContain("Save order");
  });

  it("edits the airtime on Priorities: the floor, the gap and each class's stale time (D13)", async () => {
    const page = await w.call("admin", "GET", "/priorities");
    expect(page.body).toContain('id="moments-airtime"');
    expect(page.body).toContain('name="min_on_air_seconds"');
    expect(page.body).toContain('name="stale_hot_game"');
    const save = await w.call(
      "admin",
      "POST",
      "/priorities",
      {
        do: "airtime",
        revision: "0",
        min_on_air_seconds: "75",
        gap_seconds: "5",
        stale_hot_game: "12",
        stale_finals: "60",
      },
      form,
    );
    expect(save.headers.location).toContain("done=");
    const api = await w.call("reader", "GET", "/api/moments/priorities");
    expect(JSON.parse(api.body)).toMatchObject({
      order: [...DEFAULT_ORDER],
      revision: 1,
      airtime: {
        min_on_air_seconds: 75,
        gap_seconds: 5,
        stale_after_minutes: { hot_game: 12, finals: 60, tournament: 30 },
      },
    });
    const saved = (await w.call("admin", "GET", "/priorities")).body;
    expect(saved).toContain('value="12"');
    expect(saved).toContain("is dropped after its class's “Drop after” minutes");
    expect(saved).not.toContain("goes stale");
    const bad = await w.call(
      "admin",
      "POST",
      "/priorities",
      { do: "airtime", revision: "1", min_on_air_seconds: "30", gap_seconds: "5" },
      form,
    );
    expect(bad.headers.location).toContain("error=");
    // The refusal says the field's own words, never "goes stale" (#1675).
    const zero = await w.call(
      "admin",
      "POST",
      "/priorities",
      {
        do: "airtime",
        revision: "1",
        min_on_air_seconds: "75",
        gap_seconds: "5",
        stale_finals: "0",
      },
      form,
    );
    const back = (zero.headers.location as string).replace(/^\/moments/, "");
    const said = await w.call("admin", "GET", back);
    expect(said.body).toContain("Drop after takes 1 to 240 minutes.");
    const reader = await w.call("reader", "GET", "/priorities");
    expect(reader.body).not.toContain('id="moments-airtime"');
    expect(reader.body).toContain("Drop after 30 min");
  });

  it("sets the event's times on Priorities, in groups with their units (#1485)", async () => {
    const page = (await w.call("admin", "GET", "/priorities")).body;
    expect(page).toContain('id="moments-times"');
    for (const [name, value] of [
      ["updated_seconds", 60],
      ["all_clear_seconds", 60],
      ["hype_build_minutes", 60],
      ["hype_fall_minutes", 20],
    ])
      expect(page).toMatch(new RegExp(`name="${String(name)}"[^>]*value="${String(value)}"`));
    expect(page).toContain("Announcements");
    expect(page).toContain("The hype around a big item");
    // The hype's times follow each other: the shared strip says them in order.
    expect(page).toMatch(/lanstage-strip__part"\s*>\s*builds 60 min/);
    const save = await w.call(
      "admin",
      "POST",
      "/priorities",
      {
        do: "times",
        revision: "0",
        updated_seconds: "90",
        all_clear_seconds: "120",
        hype_build_minutes: "45",
        hype_fall_minutes: "0",
      },
      form,
    );
    expect(save.headers.location).toContain("done=Times%20saved");
    const api = json(await w.call("reader", "GET", "/api/moments/priorities"));
    expect(api.times).toEqual({
      updated_seconds: 90,
      all_clear_seconds: 120,
      hype_build_minutes: 45,
      hype_fall_minutes: 0,
    });
    // Nothing else changed with them.
    expect(api).toMatchObject({ order: [...DEFAULT_ORDER], revision: 1 });
    expect((await w.call("admin", "GET", "/priorities")).body).toMatch(
      /lanstage-strip__part"\s*>\s*builds 45 min/,
    );
    const bad = await w.call(
      "admin",
      "POST",
      "/priorities",
      { do: "times", revision: "1", updated_seconds: "5" },
      form,
    );
    expect(decodeURIComponent(bad.headers.location as string)).toContain(
      "How long an edited announcement shows Updated is 10 to 600 s.",
    );
    const reader = (await w.call("reader", "GET", "/priorities")).body;
    expect(reader).not.toContain('id="moments-times"');
    expect(reader).toMatch(/name="all_clear_seconds"[^>]*value="120"[^>]*disabled/);
  });

  it("lists the history with its filters and the CSV export", async () => {
    await w.call("crew", "POST", "/api/moments/spotlight", {
      show: "message",
      title: "In the history",
    });
    const page = await w.call("reader", "GET", "/history?origin=crew");
    expect(page.body).toContain("In the history");
    expect(page.body).toContain('href="/api/moments/history.csv?origin=crew"');
    expect((await w.call("reader", "GET", "/history?origin=x")).statusCode).toBe(400);
  });

  it("draws only the collection and board pages wide (amendment 3); the rest keep 64rem", async () => {
    const wide = async (path: string) => {
      const page = await w.call("admin", "GET", path);
      expect(page.statusCode, path).toBe(200);
      return page.body.includes("lanstage-main--wide");
    };
    for (const path of ["/on-air", "/storyboards", "/cues/library"]) {
      expect(await wide(path), path).toBe(true);
    }
    for (const path of [
      "/priorities",
      "/history",
      "/scenes",
      "/cues",
      "/cues/limits",
      "/cues/log",
      "/spotlight",
      "/announce",
    ]) {
      expect(await wide(path), path).toBe(false);
    }
  });

  it("serves the pages' own static files", async () => {
    for (const name of ["ui.css", "moments.css", "organiser.css", "moments.js"]) {
      expect((await w.call("reader", "GET", `/static/${name}`)).statusCode).toBe(200);
    }
    expect((await w.call("reader", "GET", "/static/other.js")).statusCode).toBe(404);
  });
});
