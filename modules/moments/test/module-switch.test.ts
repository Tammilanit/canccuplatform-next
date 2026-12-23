/**
 * Moments switched off for an event (`moments.enabled`, #745; contracts/moments.md, Feature flags):
 * its rules, scheduled announcements, stories and scenes start nothing, a moment that runs is left
 * alone, and switched on again nothing stale fires late. Without the flag, everything is as today.
 */
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Event } from "@lanstage/kit";
import { compose } from "../src/announce/service.js";
import type { Draft } from "../src/announce/service.js";
import { lockAnnouncement } from "../src/announce/store.js";
import { handleTenantEvent } from "../src/consumer.js";
import { SceneTicker, noteTenant, tickAll } from "../src/tick.js";
import { FIXTURES, event } from "./fixtures.js";
import { DATABASE_URL, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { ITEM, TABLES, kit, story } from "./story-kit.js";

const CREW = { user_id: "u_crew", name: "Demo Crew" };
const draft = (o: Partial<Draft>): Draft => ({
  level: "info",
  placement: "rail",
  icon: "info",
  full_screen: false,
  title_text: "Raffle",
  body_text: "At the stage",
  variables: {},
  item_id: null,
  channels: { screen: true, ticker: false, discord: false, push: false },
  zones: [],
  duration_seconds: 300,
  when: { mode: "now" },
  event_name: "Demo Event",
  time_zone: "UTC",
  template_key: null,
  ...o,
});

describe.skipIf(!DATABASE_URL)("Moments switched off: nothing scheduled starts", () => {
  let pool: pg.Pool;
  let w: World;
  let on: boolean | undefined;
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(`TRUNCATE ${TABLES}, moments_announcements, moments_scenes`);
    w = world(pool);
    on = false;
    await noteTenant(w.db, "demo");
    await kit(w).setup([]);
  });

  const deps = (o: object = {}) => ({
    db: w.db,
    engine: w.engine,
    flush: () => w.outbox.flush(),
    now: () => w.now,
    ...(on === undefined ? {} : { momentsOn: () => Promise.resolve(on as boolean) }),
    ...o,
  });
  const deliver = (e: Event) => w.tx("demo", () => handleTenantEvent(deps(), e));
  const tickAt = async (seconds: number, o: object = {}) => {
    w.now = w.at(seconds);
    await tickAll(deps(o));
  };
  const running = async () =>
    (
      await w.tx("demo", (c) =>
        c.query(`SELECT template FROM moments WHERE ended_at IS NULL ORDER BY template`, []),
      )
    ).rows.map((r) => r.template as string);
  const sent = () => w.events("demo").filter((e) => e.type === "moments.announcement.sent");

  it("starts no rule's moment while off, still ends the one that runs, and starts again when on", async () => {
    await deliver(FIXTURES.called());
    expect(await running()).toEqual([]);
    on = true;
    await deliver(FIXTURES.called());
    expect(await running()).toEqual(["match_called"]);
    // Switched off while it runs: it is left alone, and its source still ends it.
    on = false;
    await tickAt(1);
    expect(await running()).toEqual(["match_called"]);
    await deliver(FIXTURES.started());
    expect(await running()).toEqual([]);
  });

  it("starts the rule's moment as today with no flag reader at all", async () => {
    on = undefined;
    await deliver(FIXTURES.called());
    expect(await running()).toEqual(["match_called"]);
  });

  it("plays no new photo's sound while off", async () => {
    await deliver(event("screen.photo.added", { photo_id: "ph_1" }));
    const log = await w.tx("demo", (c) => c.query(`SELECT 1 FROM moments_sound_log`, []));
    expect(log.rows).toEqual([]);
  });

  it("never sends a scheduled announcement late: one due while off ends unsent", async () => {
    const due = await w.tx("demo", (c) =>
      compose(
        c,
        w.engine,
        draft({ when: { mode: "at", at: w.at(600).toISOString() } }),
        CREW,
        w.now,
      ),
    );
    const later = await w.tx("demo", (c) =>
      compose(
        c,
        w.engine,
        draft({ when: { mode: "at", at: w.at(1200).toISOString() } }),
        CREW,
        w.now,
      ),
    );
    await tickAt(600);
    on = true;
    await tickAt(601);
    expect(sent()).toEqual([]);
    const row = await w.tx("demo", (c) => lockAnnouncement(c, due.id));
    expect(row).toMatchObject({ status: "ended", end_reason: "expired" });
    expect(row?.why).toMatch(/Moments was off/);
    // One due after Moments is on again goes out as ever.
    await tickAt(1200);
    expect(sent().map((e) => e.data.id)).toEqual([later.id]);
  });

  it("fires no story's item trigger while off, and fires it when on again in its window", async () => {
    await kit(w).setup([
      story({
        triggers: [{ kind: "item", kinds: ["tournament"], item_id: null, anchor: "start" }],
      }),
    ]);
    await kit(w).agenda([ITEM]);
    await tickAt(3600);
    expect(await kit(w).runs()).toEqual([]);
    on = true;
    await tickAt(3601);
    expect(await kit(w).runs()).toHaveLength(1);
  });

  it("does not fire a milestone crossed while off once on again", async () => {
    await kit(w).setup([story({ triggers: [{ kind: "milestone", count: "online", at: 50 }] })]);
    const online = (n: number) => deliver(event("bot.presence.counted", { online: n }));
    on = true;
    await online(10);
    await tickAt(1);
    on = false;
    await online(60);
    await tickAt(2);
    on = true;
    await tickAt(3);
    expect(await kit(w).runs()).toEqual([]);
    // A crossing while on still fires.
    await online(10);
    await tickAt(4);
    await online(60);
    await tickAt(5);
    expect(await kit(w).runs()).toHaveLength(1);
  });

  it("puts no zone in a scene while off, and does when on again", async () => {
    let reads = 0;
    const agenda = () => {
      reads += 1;
      return Promise.resolve({ agenda_version: 1, items: [] });
    };
    const o = { agenda, scenes: new SceneTicker(), timeZoneOf: () => Promise.resolve("UTC") };
    await tickAt(0, o);
    expect(reads).toBe(0);
    expect(w.events("demo").filter((e) => e.type === "moments.scene.changed")).toEqual([]);
    on = true;
    await tickAt(1, o);
    expect(reads).toBe(1);
    expect(w.events("demo").some((e) => e.type === "moments.scene.changed")).toBe(true);
  });
});
