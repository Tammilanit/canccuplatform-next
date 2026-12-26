/**
 * The hall's screens in a Finnish event (#1606): a built-in story's unchanged texts and its times
 * in Finnish, a text the organiser changed as written, the rules' claims, Pizza is here, a crew
 * announcement's times and the emergency's own words, each read from the engine's language.
 */
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { withTenant } from "@lanstage/kit";
import { compose } from "../src/announce/service.js";
import type { Draft } from "../src/announce/service.js";
import { loadTemplates } from "../src/announce/templates.js";
import { handleTenantEvent } from "../src/consumer.js";
import { startEmergency } from "../src/routes.js";
import { loadStories } from "../src/story/store.js";
import { takeStory } from "../src/story/triggers.js";
import type { Story } from "../src/story/model.js";
import { DATABASE_URL, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { event } from "./fixtures.js";
import { ITEM, TABLES, kit, preset } from "./story-kit.js";

const CREW = { user_id: "u_crew", name: "Demo Crew" };
/** 19:00, the item's start: T0 is 18:00. */
const T = 3600;

type Override = { template?: string; content?: Record<string, unknown>; steps?: unknown[] };

describe.skipIf(!DATABASE_URL)("the screens in the event's language", () => {
  let pool: pg.Pool;
  let w: World;
  let k: ReturnType<typeof kit>;
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(`TRUNCATE ${TABLES}, moments_announcements, moments_cues`);
    w = world(pool);
    w.language = "fi";
    k = kit(w);
  });

  const started = (): Override[] =>
    w
      .events("demo")
      .filter((e) => e.type === "moments.override.started")
      .map((e) => e.data.override as Override);
  const stepsOf = (o: Override | undefined) =>
    (o?.steps ?? []) as { template: string; content: Record<string, unknown> }[];

  const take = (s: Story, at: Date, item: Record<string, unknown> | null = null) =>
    k.tx(async (c) => {
      const doc = await loadStories(c);
      return takeStory(
        { c, engine: w.engine, now: at, settings: doc.settings, event: doc.event },
        s,
        { item: item as never, variables: {}, actor: CREW, test: null },
      );
    });

  it("plays Starting soon in Finnish, its times and its finale too", async () => {
    await k.setup([preset("starting_soon")]);
    await k.agenda([ITEM]);
    await k.tick(w.at(T - 900));
    const steps = stepsOf(started()[0]);
    expect(steps[0]?.content).toMatchObject({ text: "Kohta alkaa" });
    expect(steps[1]?.content).toMatchObject({
      label: "Demo Game Cup final",
      ends_text: "Stage · 15 minuutin päästä",
    });
    await k.tick(w.at(T));
    expect(started().at(-1)?.content).toMatchObject({
      title: "Nyt alkaa!",
      subtitle: "Demo Game Cup final · Stage",
    });
  });

  it("keeps a text the organiser changed as written, the rest of the preset in Finnish", async () => {
    const own = preset("prize_draw", { enabled: true });
    const s0 = own.round.steps[0];
    if (s0 !== undefined) s0.content = { ...s0.content, subtitle: "Bring your ticket" };
    await k.setup([own]);
    await take(own, w.at(T - 600), ITEM);
    const [first] = stepsOf(started()[0]);
    expect(first?.content).toMatchObject({
      title: "Arvonta klo 19.00",
      subtitle: "Bring your ticket",
    });
  });

  it("plays it in English while the event is in English", async () => {
    w.language = "en";
    await k.setup([preset("starting_soon")]);
    await k.agenda([ITEM]);
    await k.tick(w.at(T - 900));
    expect(stepsOf(started()[0])[1]?.content).toMatchObject({
      ends_text: "Stage · in 15 minutes",
    });
  });

  const consume = (type: string, data: Record<string, unknown>) =>
    withTenant("demo", () =>
      handleTenantEvent(
        { db: w.db, engine: w.engine, flush: () => w.outbox.flush(), now: () => w.now },
        event(type, data, w.now.toISOString()),
      ),
    );

  it("names the champion and Food's moments in Finnish", async () => {
    await k.setup([]);
    await consume("tournament.match.finished", {
      session: { id: "ts_1", is_final: true, game: { name: "Demo Game" } },
      match: { id: "tm_1" },
      results: [{ rank: 1, people: [{ name: "Alex" }], points: 3 }],
    });
    const order = {
      id: "po_7",
      seq: 7,
      state: "open",
      closes_at: "2026-01-01T18:30:00Z",
      pickup: "Entrance table",
    };
    await consume("pizza.order.opened", { order });
    await consume("pizza.order.arrived", { order: { ...order, state: "arrived" }, people: [] });
    // Moments as stored: one that waits in a zone's queue has sent no override yet (#777).
    const rows = await k.tx(async (c) => {
      const { rows } = await c.query(`SELECT template, content FROM moments ORDER BY id`, []);
      return rows as Override[];
    });
    const byTemplate = (t: string) => rows.filter((o) => o.template === t);
    expect(byTemplate("winner_card")[0]?.content).toMatchObject({ title: "Demo Game: mestari" });
    expect(byTemplate("pizza_placed")[0]?.content).toMatchObject({ title: "Pizzatilaus auki" });
    expect(byTemplate("announcement")[0]?.content).toMatchObject({
      title: "Pizza on täällä",
      body: "Tilaus 7 · Nouto: Entrance table",
      second_line: "Nouto: Entrance table",
      qr: { url: "/pizza/orders/po_7", label: "Tilauksesi" },
      ticker_line: "Pizza on täällä · Tilaus 7 · Nouto: Entrance table",
    });
  });

  const draft = (o: Partial<Draft> = {}): Draft => ({
    level: "info",
    placement: "rail",
    icon: "info",
    full_screen: false,
    title_text: "{item.title} · {item.starts_at} · {item.starts_in}",
    body_text: "",
    variables: {},
    item_id: ITEM.id,
    channels: { screen: true, ticker: false, discord: false, push: false },
    zones: [],
    duration_seconds: 300,
    when: { mode: "now" },
    event_name: "Demo Event",
    time_zone: "UTC",
    template_key: null,
    ...o,
  });

  it("fills a crew announcement's times in Finnish, and offers the built-ins in Finnish", async () => {
    await k.setup([]);
    await k.agenda([ITEM]);
    const a = await k.tx((c) => compose(c, w.engine, draft(), CREW, w.now));
    expect(a.title).toBe("Demo Game Cup final · 19.00 · 1 h");
    const templates = await k.tx((c) => loadTemplates(c, "fi"));
    expect(templates.find((t) => t.key === "lost_found")).toMatchObject({
      name: "Lost and found",
      title: "Löytötavara: {thing}",
      body: "Kysy infopisteestä.",
      variables: ["thing"],
    });
    const english = await k.tx((c) => loadTemplates(c));
    expect(english.find((t) => t.key === "lost_found")?.title).toBe("Lost and found: {thing}");
  });

  it("starts the emergency with its own words in Finnish, the crew's words as written", async () => {
    await k.setup([]);
    const deps = { engine: w.engine, audit: () => Promise.resolve() };
    await k.tx((c) => startEmergency(c, deps, "demo", {}, CREW, "Demo Crew", w.now));
    expect(started().at(-1)?.content).toMatchObject({
      title: "Poistu salista",
      body: "Seuraa poistumisopasteita.",
    });
  });
});
