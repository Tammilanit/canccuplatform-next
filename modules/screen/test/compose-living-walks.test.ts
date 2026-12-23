/**
 * A living zone through whole composes over an evening (#1496, plan D1, lead's decisions 1 and 3):
 * a long tournament goes to Busy between its matches and back, a live slideshow plays in every
 * shape the rule picks for it, both ways up, and Six boxes is reached when nothing leads.
 */
import { tenantKey, withTenant } from "@lanstage/kit";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readAssets } from "../src/assets/reader.js";
import { noSources } from "../src/compose/sources.js";
import { composeZone } from "../src/compose/state.js";
import type { ComposeDeps } from "../src/compose/state.js";
import type { TourneyFeed } from "../src/compose/tourney.js";
import type { AgendaItem } from "../src/compose/widgets.js";
import { tickRunner } from "../src/tick/run.js";
import {
  DATABASE_URL,
  TENANTS,
  call,
  context,
  harness,
  pairDevice,
  png,
  upload,
} from "./helpers.js";
import type { Harness } from "./helpers.js";

const at = (hhmm: string) => Date.parse(`2026-03-14T${hhmm}:00Z`);
const MIN = 60_000;
const item = (kind: string, title: string, from: string, to: string): AgendaItem => ({ id: `i_${kind}`, title, kind, starts_at: `2026-03-14T${from}:00Z`, ends_at: `2026-03-14T${to}:00Z`, delay_minutes: 0, location: null, visibility: "public" }); // prettier-ignore
const CUP = item("tournament", "Demo Game Cup", "12:00", "23:00");
const SESSION = { id: "ts_1", name: "Demo Game 5v5", game: { id: "g_1", name: "Demo Game" }, starts_at: "2026-03-14T12:00:00Z", is_final: false, tournament: { id: "t_1", name: "Demo Game Cup" } }; // prettier-ignore
const MATCHES = [{ label: "Semi 1", round: 1, state: "playing", winner: null, teams: [{ name: "Red" }, { name: "Blue" }] }]; // prettier-ignore
const live: TourneyFeed = { phase: { kind: "live", hype: "live", purpose: "tournament_session", session: SESSION, mode: "bracket", round: 1, rounds: 2, matches: MATCHES, not_in_voice: [] }, bracket: null, leaderboard: null, progress: null, finalists: null, changes_at: null }; // prettier-ignore

// The photo wall on, so a photo counts as live.
const CTX = context("alpha", { flags: { "screen.photos": true } });

describe.skipIf(!DATABASE_URL)("a living zone over an evening", () => {
  let h: Harness;
  let items: AgendaItem[] = [];
  let tourney: TourneyFeed | null = null;
  let bot = false;
  beforeAll(async () => {
    TENANTS["alpha.test"] = CTX;
    h = await harness();
    await call(h, "GET", "/api/screen/zones", { session: "admin" });
  });
  afterAll(async () => {
    await h.close();
  });
  beforeEach(async () => {
    items = [];
    tourney = null;
    bot = false;
    await withTenant("alpha", () => h.db.tenant(async (c) => {
      await c.query(`UPDATE screen_zones SET layout_id = 'living' WHERE key = 'main'`);
      await c.query(`DELETE FROM screen_zone_shapes`);
    })); // prettier-ignore
    // The live count's memory of a minute: each test starts its own evening.
    await withTenant("alpha", () => h.kv.take(tenantKey("screen", "living", "seen", "main")));
  });
  const admin = { host: "alpha.test", session: "admin" };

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
      sources: { ...noSources, ...(bot ? counts() : {}), agendaDay: () => Promise.resolve(items), tournamentScreen: () => Promise.resolve(tourney) }, // prettier-ignore
      settings: { ensure: () => Promise.resolve(), get: (_k: string, f: unknown) => f },
      bundles: { current: "test", available: () => Promise.resolve(["test"]) },
      now: () => h.clock.now,
    }) as unknown as ComposeDeps;
  const compose = async (t: number) => {
    h.clock.now = t;
    const z = await withTenant("alpha", () => composeZone(deps(), CTX, "alpha.test", "main", undefined, true)); // prettier-ignore
    if (z === null) throw new Error("no zone");
    return z;
  };
  const ids = async (t: number) => {
    const z = await compose(t);
    return [z.views.landscape.layout.id, z.views.portrait.layout.id];
  };

  it("walks Busy → One big → Busy around each of three matches of a 12:00–23:00 tournament", async () => {
    items = [CUP, item("social", "Board games", "18:00", "19:30"), item("food", "Dinner", "13:00", "15:00")]; // prettier-ignore
    bot = true;
    const matches = [["14:30", "15:00"], ["15:30", "16:00"], ["16:30", "17:00"]].map(([a, b]) => [at(a), at(b)]); // prettier-ignore
    // Composed every 2 minutes, as a screen's rebuilds would: the layout drawn and since when.
    const walk: { id: string; portrait: string; t: number }[] = [];
    for (let t = at("14:00"); t <= at("17:20"); t += 2 * MIN) {
      tourney = matches.some(([a, b]) => t >= a && t < b) ? live : null;
      const z = await compose(t);
      const id = z.views.landscape.layout.id;
      if (walk.at(-1)?.id !== id) walk.push({ id, portrait: z.views.portrait.layout.id, t });
    }
    expect(walk.map((w) => [w.id, w.portrait])).toEqual([
      ...Array.from({ length: 3 }, () => [["busy", "busy_portrait"], ["pulse", "pulse_portrait"]]).flat(),
      ["busy", "busy_portrait"],
    ]); // prettier-ignore
    matches.forEach(([start, end], i) => {
      // One big within the match (under its first whole-stage minutes), Busy within minutes of its end.
      expect(walk[2 * i + 1].t).toBeGreaterThan(start);
      expect(walk[2 * i + 1].t).toBeLessThan(start + 10 * MIN);
      expect(walk[2 * i + 2].t).toBeGreaterThan(end);
      expect(walk[2 * i + 2].t).toBeLessThan(end + 10 * MIN);
    });
    // Each change after the event's minimum time (10 minutes by default).
    for (let i = 2; i < walk.length; i++) expect(walk[i].t - walk[i - 1].t).toBeGreaterThanOrEqual(10 * MIN); // prettier-ignore
  }, 120_000);

  it("reaches Six boxes when six types are live and nothing leads, both ways up", async () => {
    bot = true;
    items = [item("social", "Board games", "14:30", "15:30"), item("food", "Dinner", "13:00", "15:00")]; // prettier-ignore
    // The bot's five and a photo on the wall, posted long enough ago that its pop is over: six
    // live, nothing leads.
    h.clock.now = at("13:00");
    const photo = await upload(h, "/api/screen/photos", await png(8), "party.png", { ...admin, fields: { posted_at: new Date(at("13:00")).toISOString(), caption: "Party" } }); // prettier-ignore
    expect(photo.statusCode).toBe(201);
    const z = await compose(at("14:00"));
    expect([z.views.landscape.layout.id, z.views.portrait.layout.id]).toEqual(["dashboard", "dashboard_portrait"]); // prettier-ignore
    expect(z.display.shape).toMatchObject({ living: true, why: "nothing_leads" });
  });

  // Last: its push plays until the evening ends.
  it("plays a live slideshow in every shape the rule picks for it, both ways up", async () => {
    h.clock.now = at("14:00");
    // The tick plays a zone's content only on a zone with a screen.
    const { id: device } = await pairDevice(h);
    await call(h, "PUT", `/api/screen/devices/${device}/assignment`, { ...admin, body: { zone_key: "main" } }); // prettier-ignore
    const asset = await upload(h, "/api/screen/assets", await png(7), "slide.png", admin);
    const until = new Date(at("23:59")).toISOString();
    const push = await call(h, "POST", "/api/screen/push", { ...admin, body: { zones: ["main"], asset_id: asset.json<{ id: string }>().id, until } }); // prettier-ignore
    expect(push.statusCode).toBe(201);
    await tickRunner({
      db: h.db, kv: h.kv, bus: h.bus, audit: () => Promise.resolve(),
      settings: { ensure: () => Promise.resolve(), get: (_key, fallback) => fallback },
      assets: readAssets,
      tenantById: (id) => Promise.resolve(Object.values(TENANTS).find((t) => t.tenant_id === id) ?? null), // prettier-ignore
      now: () => h.clock.now,
    })(); // prettier-ignore
    const situations: [string, () => void, string][] = [
      ["a quiet afternoon", () => (items = []), "big"],
      ["a tournament with five live", () => ((items = [CUP, item("social", "Board games", "18:00", "19:30"), item("food", "Dinner", "13:00", "15:00")]), (bot = true)), "big"], // prettier-ignore
      ["quiet hours", () => (items = [item("quiet_hours", "Quiet hours", "13:00", "23:00")]), "quiet"], // prettier-ignore
    ];
    for (const [name, set, shape] of situations) {
      await withTenant("alpha", () => h.db.tenant((c) => c.query(`DELETE FROM screen_zone_shapes`))); // prettier-ignore
      set();
      const z = await compose(at("14:01"));
      expect(z.display.shape, name).toMatchObject({ living: true, layout_id: shape === "big" ? "pulse" : shape }); // prettier-ignore
      for (const view of [z.views.landscape, z.views.portrait]) {
        const hero = view.regions.find((r) => r.role === "hero");
        const slides = hero?.widgets.find((w) => w.widget === "playlist");
        expect(slides?.view, `${name}, ${view.layout.id}`).toMatchObject({ empty: false, item: { kind: "image" } }); // prettier-ignore
      }
    }
  });
});
