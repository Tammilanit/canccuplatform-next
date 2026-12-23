/**
 * A living zone through whole composes (#1496, plan D1–D3): its shape follows the day, the change
 * waits for the minimum time and lands at T, a preview writes nothing, and every compose of the
 * same moment agrees.
 */
import { withTenant } from "@lanstage/kit";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { shapeFor } from "../src/compose/shape.js";
import type { ShapeInput } from "../src/compose/shape.js";
import { noSources } from "../src/compose/sources.js";
import { composeZone } from "../src/compose/state.js";
import type { ComposeDeps } from "../src/compose/state.js";
import type { AgendaItem } from "../src/compose/widgets.js";
import { DATABASE_URL, call, context, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

const T0 = Date.parse("2026-03-14T14:00:00Z");
const MIN = 60_000;
const item = (kind: string, title: string, from: string, to: string): AgendaItem => ({ id: `i_${kind}`, title, kind, starts_at: from, ends_at: to, delay_minutes: 0, location: null, visibility: "public" }); // prettier-ignore
const CUP = item("tournament", "Demo Game Cup", "2026-03-14T12:00:00Z", "2026-03-14T23:00:00Z");
const NIGHT = item("quiet_hours", "Quiet hours", "2026-03-14T13:00:00Z", "2026-03-15T09:00:00Z");

describe.skipIf(!DATABASE_URL)("a living zone", () => {
  let h: Harness;
  let items: AgendaItem[] = [];
  let minutes = 10;
  beforeAll(async () => {
    h = await harness();
    await call(h, "GET", "/api/screen/zones", { session: "admin" });
  });
  afterAll(async () => {
    await h.close();
  });
  beforeEach(async () => {
    items = [];
    minutes = 10;
    bot = false;
    await withTenant("alpha", () => h.db.tenant(async (c) => {
      await c.query(`UPDATE screen_zones SET layout_id = 'living' WHERE key = 'main'`);
      await c.query(`DELETE FROM screen_zone_shapes`);
    })); // prettier-ignore
  });

  let bot = false;
  const counts = () => {
    const as_of = new Date(h.clock.now).toISOString();
    return {
      botVoice: () => Promise.resolve({ available: true, as_of, channels: [{ channel_id: "300000000000000010", name: "Lobby", member_count: 14 }] }), // prettier-ignore
      botPlaying: () => Promise.resolve({ available: true, as_of, games: [{ game_id: null, application_id: "900", name: "Rocket Game", player_count: 11 }] }), // prettier-ignore
      venueInfo: () => Promise.resolve({ wifi: [{ ssid: "Guests", password: "welcome", note: null, visibility: "public" }], floor_plan: null }), // prettier-ignore
      checkinCount: () => Promise.resolve(42),
      botGameHours: () => Promise.resolve({ since: null, window_hours: 96, games: [{ game_id: null, application_id: "900", name: "Rocket Game", player_hours: 12.5, previous_rank: null }], others_hours: 1 }), // prettier-ignore
    };
  };
  const deps = () =>
    ({
      db: h.db,
      kv: h.kv,
      sources: { ...noSources, ...(bot ? counts() : {}), agendaDay: () => Promise.resolve(items) },
      settings: { ensure: () => Promise.resolve(), get: (k: string, f: unknown) => (k === "shape_min_minutes" ? minutes : f) }, // prettier-ignore
      bundles: { current: "test", available: () => Promise.resolve(["test"]) },
      now: () => h.clock.now,
    }) as unknown as ComposeDeps;
  const compose = async (at: number, preview?: object) => {
    h.clock.now = at;
    const z = await withTenant("alpha", () => composeZone(deps(), context("alpha"), "alpha.test", "main", undefined, true, preview as never)); // prettier-ignore
    if (z === null) throw new Error("no zone");
    return { landscape: z.views.landscape.layout.id, portrait: z.views.portrait.layout.id, shape: z.display.shape as Record<string, unknown>, next: z.nextChangeAt }; // prettier-ignore
  };
  const stored = () =>
    withTenant("alpha", () => h.db.tenant(async (c) => (await c.query(`SELECT shape, pending FROM screen_zone_shapes`)).rows)); // prettier-ignore

  it("draws Quiet with little live, on both orientations, and says why", async () => {
    const z = await compose(T0);
    expect([z.landscape, z.portrait]).toEqual(["quiet", "quiet_portrait"]);
    expect(z.shape).toMatchObject({
      layout_id: "quiet",
      living: true,
      why: "little_live",
      next: null,
    });
    expect(await stored()).toEqual([{ shape: "quiet", pending: null }]);
  });

  it("draws Quiet at quiet hours and One big while a long tournament leads with little live", async () => {
    items = [NIGHT];
    expect((await compose(T0)).shape).toMatchObject({ why: "quiet_hours" });
    await withTenant("alpha", () => h.db.tenant((c) => c.query(`DELETE FROM screen_zone_shapes`)));
    items = [CUP];
    const z = await compose(T0);
    expect([z.landscape, z.portrait]).toEqual(["pulse", "pulse_portrait"]);
    expect(z.shape).toMatchObject({ why: "stands_out", item: "Demo Game Cup" });
  });

  it("changes only after 2 minutes of wanting and the minimum time, at the hero's turn end", async () => {
    minutes = 3;
    await compose(T0);
    items = [CUP];
    const wants = await compose(T0 + MIN);
    expect(wants.landscape).toBe("quiet");
    expect(wants.shape.why).toBe("changing");
    expect(wants.next).toBeLessThanOrEqual(T0 + 3 * MIN);
    const due = await compose(T0 + 3 * MIN);
    const next = due.shape.next as { layout_id: string; at: string } | null;
    expect(next?.layout_id).toBe("pulse");
    const at = Date.parse(next?.at ?? "");
    expect(at).toBeGreaterThanOrEqual(T0 + 3 * MIN);
    expect((await compose(at - 1)).landscape).toBe("quiet");
    expect((await compose(at)).landscape).toBe("pulse");
  });

  it("writes nothing in a preview, and a preview at another time shows the rule's shape then", async () => {
    await compose(T0, {});
    expect(await stored()).toEqual([]);
    items = [NIGHT];
    const later = await compose(T0, { at: new Date(T0 + 30 * MIN).toISOString() });
    expect(later.landscape).toBe("quiet");
    expect(await stored()).toEqual([]);
  });

  it("holds a zone on its own layout, and says so", async () => {
    await withTenant("alpha", () => h.db.tenant((c) => c.query(`UPDATE screen_zones SET layout_id = 'busy' WHERE key = 'main'`))); // prettier-ignore
    const z = await compose(T0);
    expect(z.landscape).toBe("busy");
    expect(z.shape).toMatchObject({ living: false, why: "held", layout_id: "busy" });
    expect(await stored()).toEqual([]);
  });

  it("plays the zone's own box settings in every shape, and none from another layout's", async () => {
    const regions = { rail: { dwell_seconds: 33, idle: "blank" } };
    const byLayout = { pulse: { hero: { pin: { widget: "clock" } } } };
    await withTenant("alpha", () => h.db.tenant((c) => c.query(`UPDATE screen_zones SET regions = $1, regions_by_layout = $2 WHERE key = 'main'`, [regions, byLayout]))); // prettier-ignore
    const views = async (at: number) => {
      h.clock.now = at;
      const z = await withTenant("alpha", () => composeZone(deps(), context("alpha"), "alpha.test", "main", undefined, true)); // prettier-ignore
      return z === null ? [] : [z.views.landscape, z.views.portrait];
    };
    try {
      const quiet = await views(T0);
      await withTenant("alpha", () =>
        h.db.tenant((c) => c.query(`DELETE FROM screen_zone_shapes`)),
      );
      items = [CUP];
      const big = await views(T0);
      expect([...quiet, ...big].map((v) => v.layout.id)).toEqual(["quiet", "quiet_portrait", "pulse", "pulse_portrait"]); // prettier-ignore
      for (const v of [...quiet, ...big]) {
        const rail = v.regions.find((r) => r.id === "rail");
        expect(rail?.idle, v.layout.id).toBe("blank");
        expect(rail?.widgets.map((w) => w.dwell_seconds), v.layout.id).toSatisfy((d: number[]) => d.length > 0 && d.every((s) => s === 33)); // prettier-ignore
        const hero = v.regions.find((r) => r.role === "hero");
        expect(
          hero?.widgets.map((w) => w.widget),
          v.layout.id,
        ).not.toEqual(["clock"]);
      }
    } finally {
      await withTenant("alpha", () => h.db.tenant((c) => c.query(`UPDATE screen_zones SET regions = '{}', regions_by_layout = '{}' WHERE key = 'main'`))); // prettier-ignore
    }
  });

  it("draws the rule's shape at once when a held zone is let go, not the shape it stored before", async () => {
    items = [NIGHT];
    expect((await compose(T0)).landscape).toBe("quiet");
    const layout = (id: string) => withTenant("alpha", () => h.db.tenant((c) => c.query(`UPDATE screen_zones SET layout_id = $1, living_known = true WHERE key = 'main'`, [id]))); // prettier-ignore
    // A hold, a window or a scene that holds a layout: the live compose forgets the zone's shape.
    await layout("pulse");
    expect((await compose(T0 + 5 * MIN)).landscape).toBe("pulse");
    expect(await stored()).toEqual([]);
    await layout("living");
    items = [CUP];
    const back = await compose(T0 + 6 * MIN);
    expect([back.landscape, back.portrait]).toEqual(["pulse", "pulse_portrait"]);
    expect(back.shape).toMatchObject({ why: "stands_out", next: null });
  });

  it("draws Busy once five types are live, with the bot's counts, on both orientations", async () => {
    bot = true;
    items = [item("social", "Board games", "2026-03-14T18:00:00Z", "2026-03-14T19:30:00Z"), item("food", "Dinner", "2026-03-14T13:00:00Z", "2026-03-14T15:00:00Z")]; // prettier-ignore
    // An hour on, and last: the bot's reads are kept in Valkey a while, for the composes after.
    const z = await compose(T0 + 60 * MIN);
    expect([z.landscape, z.portrait]).toEqual(["busy", "busy_portrait"]);
    expect(z.shape).toMatchObject({ layout_id: "busy", living: true, why: "one_leads" });
  });
});

describe.skipIf(!DATABASE_URL)("a living zone's big moments (decision 4)", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => {
    await h.close();
  });
  const region = (id: string, role: string, widgets: { widget: string; view: Record<string, unknown> }[], claim: unknown = null) =>
    ({ id, role, area: { column: 1, row: 2, columns: 8, rows: 10 }, layer: 0, rotation: "sequence", order: widgets.map((_, i) => i), cycle_started_at: new Date(T0).toISOString(), indicator: "line", idle: "logo", idle_view: null, widgets: widgets.map((w) => ({ ...w, dwell_seconds: 45 })), claim }) as never; // prettier-ignore
  const input = (hero: unknown, grow = true): ShapeInput => ({
    db: h.db, kv: h.kv, zoneKey: "main", epoch: "e1", writes: true, previewAt: false, nowMs: T0, minMs: 10 * MIN,
    facts: { now: new Date(T0), timeZone: "UTC", origin: "https://alpha.test", agenda: null, venue: null, ticker: { text: null }, logoUrl: null, eventName: "" } as never,
    items: [], exclude: [], sceneQuiet: false, grow, hype: null,
    drawn: { landscape: [hero as never], portrait: [hero as never] },
    layoutOf: () => ({ id: "x", name: "x", aspect: "16:9", grid: { columns: 12, rows: 12 }, regions: [] }),
  }); // prettier-ignore
  const shape = (i: ShapeInput, at = T0) =>
    withTenant("alpha", () => shapeFor({ ...i, nowMs: at }));

  it("takes One big at once for a crew's moment or a hot game, without moving the shape's time", async () => {
    const crew = await shape(input(region("hero", "hero", [{ widget: "clock", view: { empty: false } }], { template: "announcement" }))); // prettier-ignore
    expect(crew).toMatchObject({ takeover: true, draw: { landscape: "big", portrait: "big" } });
    expect(crew.row).toMatchObject({ shape: "quiet", since: T0 });
    const hot = await shape(input(region("hero", "hero", [{ widget: "hot_game", view: { empty: false } }])), T0 + MIN); // prettier-ignore
    expect(hot.takeover).toBe(true);
    expect(hot.row.since).toBe(T0);
  });

  it("plays it at the hero's size with grow_for_showcase off", async () => {
    const off = await shape(input(region("hero", "hero", [{ widget: "hot_game", view: { empty: false } }]), false), T0 + 2 * MIN); // prettier-ignore
    expect(off).toMatchObject({ takeover: false, draw: { landscape: "quiet" } });
  });

  it("lets a new photo take over once per the minimum time", async () => {
    const pop = (since: string) => input(region("hero", "hero", [{ widget: "photo_pop", view: { empty: false, since, url: "/files/p.jpg" } }])); // prettier-ignore
    expect((await shape(pop("a"), T0 + 3 * MIN)).takeover).toBe(true);
    expect((await shape(pop("a"), T0 + 3 * MIN + 30_000)).takeover).toBe(true);
    expect((await shape(pop("b"), T0 + 6 * MIN)).takeover).toBe(false);
    expect((await shape(pop("c"), T0 + 14 * MIN)).takeover).toBe(true);
  });

  it("lets a photo that may not take over neither block nor drop a change", async () => {
    // Own zones: rows long on One big that want Quiet, their last photo's takeover a minute old.
    const seed = (zoneKey: string, pending: unknown) => withTenant("alpha", () => h.db.tenant((c) => c.query(`INSERT INTO screen_zone_shapes (zone_key, epoch, shape, since, wanted, wanted_since, photo_key, photo_at, pending) VALUES ($1, 'e1', 'big', $2, 'quiet', $2, 'old', $3, $4::jsonb)`, [zoneKey, T0 - 60 * MIN, T0 - MIN, pending === null ? null : JSON.stringify(pending)]))); // prettier-ignore
    const pop = (zoneKey: string) => ({ ...input(region("hero", "hero", [{ widget: "photo_pop", view: { empty: false, since: "new", url: "/files/p.jpg" } }])), zoneKey }); // prettier-ignore
    await seed("pop-waits", null);
    const due = await shape(pop("pop-waits"), T0);
    expect(due).toMatchObject({ takeover: false, row: { photo_key: "old" } });
    expect(due.pending?.shape ?? due.row.shape).toBe("quiet");
    const pending = { shape: "quiet", due_at: T0 - MIN, at: { landscape: T0 + 5 * MIN, portrait: T0 + 5 * MIN }, holds: { landscape: {}, portrait: {} } }; // prettier-ignore
    await seed("pop-pending", pending);
    const kept = await shape(pop("pop-pending"), T0);
    expect(kept.takeover).toBe(false);
    expect(kept.pending).toEqual(pending);
  });

  it("counts a featured photo in the built-in hero as a new photo's pop", async () => {
    const photo = (since: string | null) => input(region("hero", "hero", [{ widget: "photo", view: { empty: false, featured: since !== null, featured_since: since, url: "/files/p.jpg" } }])); // prettier-ignore
    // After the pops above: the zone's row is shared by this block's tests.
    const t = T0 + 30 * MIN;
    expect((await shape(photo(null), t)).takeover).toBe(false);
    expect((await shape(photo("a"), t + MIN))).toMatchObject({ takeover: true, draw: { landscape: "big", portrait: "big" } }); // prettier-ignore
    expect((await shape(photo("a"), t + MIN + 30_000)).takeover).toBe(true);
    expect((await shape(photo("b"), t + 4 * MIN)).takeover).toBe(false);
    expect((await shape(photo("c"), t + 12 * MIN)).takeover).toBe(true);
  });
});
