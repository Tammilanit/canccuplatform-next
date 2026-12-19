/**
 * The takeover arc reaches live screens (#1252): a timed moment's stage turns by the clock alone,
 * so each turn must move the zone's version, or `refreshZone` keeps the old record and an open
 * screen stays on the opening's full screen through the box and the final stretch.
 */
import { randomUUID } from "node:crypto";
import { withTenant } from "@lanstage/kit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyOverrideEvent } from "../src/compose/overrides.js";
import { noSources } from "../src/compose/sources.js";
import type { TourneyFeed } from "../src/compose/tourney.js";
import { refreshZone } from "../src/push/device-state.js";
import { MemoryFanout, MemoryZoneStore } from "../src/push/store.js";
import type { ZoneRecord } from "../src/push/store.js";
import { DATABASE_URL, call, context, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

const T0 = Date.parse("2026-12-11T20:28:00Z");
const iso = (s: number) => new Date(T0 + s * 1000).toISOString();
const CLOSE = 30 * 60;
// The default holds: a 90 s opening, the box, the last 5 min full screen.
const STAGES = [
  { s: 30, full: true },
  { s: 600, full: false },
  { s: CLOSE - 100, full: true },
];

const SESSION = {
  id: "ts_1",
  name: "Demo Game Warm-up",
  game: { id: "g_1", name: "Demo Game" },
  starts_at: iso(3600),
  is_final: false,
  tournament: { id: "t_1", name: "Demo Game Cup" },
};

const lastCall: TourneyFeed = {
  phase: { kind: "last_call", hype: "building", purpose: "tournament_session", session: SESSION, since: iso(0), until: iso(CLOSE), closes_at: iso(CLOSE), registered_count: 9, places: 16 }, // prettier-ignore
  bracket: null,
  leaderboard: null,
  progress: null,
  finalists: null,
  changes_at: null,
};

/** Whether a live screen's stored view holds a claim over the whole screen. */
const fullScreen = (r: ZoneRecord | null): boolean =>
  (r?.views.landscape.placed ?? []).some((p) => p.role === "full");

describe.skipIf(!DATABASE_URL)("a live zone through a takeover arc", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
    await call(h, "GET", "/api/screen/zones", { session: "admin" });
  });
  afterAll(async () => {
    await h.close();
  });

  function refresher(tourney: TourneyFeed | null) {
    const deps = {
      db: h.db,
      kv: h.kv,
      sources: { ...noSources, tournamentScreen: () => Promise.resolve(tourney) },
      settings: { ensure: () => Promise.resolve(), get: (_k: string, f: unknown) => f },
      bundles: { current: "test", available: () => Promise.resolve(["test"]) },
      zones: new MemoryZoneStore(new MemoryFanout()),
      now: () => h.clock.now,
    } as unknown as Parameters<typeof refreshZone>[0];
    // The stored record is what an open screen is sent; the answer itself is always built fresh.
    return () =>
      withTenant("alpha", async () => {
        await refreshZone(deps, context("alpha"), "alpha.test", "main");
        return deps.zones.read("main");
      });
  }

  /** Each stage at its time: a new version whenever the stage turns, and what it draws. */
  async function walk(refresh: () => Promise<ZoneRecord | null>) {
    const out: { version: number; fullScreen: boolean }[] = [];
    for (const { s } of STAGES) {
      h.clock.now = T0 + s * 1000;
      const r = await refresh();
      out.push({ version: r?.version ?? 0, fullScreen: fullScreen(r) });
    }
    return out;
  }

  it("the tournament's last call: the opening, then the box, then the final stretch", async () => {
    const steps = await walk(refresher(lastCall));
    expect(steps.map((x) => x.fullScreen)).toEqual(STAGES.map((x) => x.full));
    expect(steps[1]?.version).toBe((steps[0]?.version ?? 0) + 1);
    expect(steps[2]?.version).toBe((steps[1]?.version ?? 0) + 1);
  });

  it("the food order's last call: the opening, then the rule's regions, then the final stretch", async () => {
    h.clock.now = T0;
    await withTenant("alpha", () =>
      applyOverrideEvent(h.db, {
        id: randomUUID(),
        type: "moments.override.started",
        version: 1,
        time: iso(0),
        source: "moments",
        tenant: "alpha",
        data: {
          actor_user_id: null,
          override: {
            id: "ov_last_call",
            kind: "block",
            zones: [],
            rank: 55,
            source: { module: "pizza", event_id: null, ref: "po_1" },
            template: "pizza_placed",
            content: { title: "Last call", stage: "last_call", state: "open", seq: 2, pizzeria_name: "Demo Pizzeria", closes_at: iso(CLOSE) }, // prettier-ignore
            regions: ["hero", "venue_rail", "ticker"],
            starts_at: iso(0),
            ttl_seconds: 3 * 3600,
            sound: null,
            steps: null,
            on_end: "resume",
          },
        },
      }),
    );
    const steps = await walk(refresher(null));
    expect(steps.map((x) => x.fullScreen)).toEqual(STAGES.map((x) => x.full));
    expect(steps[1]?.version).toBe((steps[0]?.version ?? 0) + 1);
    expect(steps[2]?.version).toBe((steps[1]?.version ?? 0) + 1);
  });
});
