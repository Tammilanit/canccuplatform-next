/**
 * The clock's other turns reach live screens (#1269), as the takeover arc's do
 * (compose-arc-live.test.ts): the hot phase's first minute ends, the reveal's winner frame and its
 * full-bleed run end, and a milestone's full screen hands over to its box. Each turn must move the
 * zone's version, or `refreshZone` keeps the old record and an open screen stays in the first
 * stage; and the record it stores then is the new layout.
 */
import { withTenant } from "@lanstage/kit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { noSources } from "../src/compose/sources.js";
import { keepPresence } from "../src/compose/stats.js";
import { composeZone } from "../src/compose/state.js";
import type { ComposeDeps } from "../src/compose/state.js";
import type { TourneyFeed } from "../src/compose/tourney.js";
import { refreshZone } from "../src/push/device-state.js";
import { MemoryFanout, MemoryZoneStore } from "../src/push/store.js";
import type { ZoneRecord } from "../src/push/store.js";
import { presence } from "./coverage-world.js";
import { DATABASE_URL, call, context, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";
import { FEEDS, T0, placementOf } from "./timed-turns.js";

type Claim = NonNullable<ZoneRecord["views"]["landscape"]["regions"][number]["claim"]>;

/** The landscape screen's claim of an override, by the start of its id. */
const claimOf = (r: ZoneRecord, id: string): Claim | undefined =>
  r.views.landscape.regions.flatMap((x) => (x.claim === null ? [] : [x.claim])).find((c) => c.override_id.startsWith(id)); // prettier-ignore

describe.skipIf(!DATABASE_URL)("a live zone through the clock's other turns", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
    await call(h, "GET", "/api/screen/zones", { session: "admin" });
  });
  afterAll(async () => {
    await h.close();
  });

  /** The main zone's stored record at `s` after each refresh, and what a fresh build places then. */
  function refresher(tourney: TourneyFeed | null, online: number | null = null) {
    const deps = {
      db: h.db,
      kv: h.kv,
      sources: { ...noSources, tournamentScreen: () => Promise.resolve(tourney) },
      settings: { ensure: () => Promise.resolve(), get: (_k: string, f: unknown) => f },
      bundles: { current: "test", available: () => Promise.resolve(["test"]) },
      zones: new MemoryZoneStore(new MemoryFanout()),
      now: () => h.clock.now,
    } as unknown as ComposeDeps;
    return async (s: number) => {
      h.clock.now = T0 + s * 1000;
      if (online !== null) await keepPresence(h.kv, "alpha", presence(h.clock.now - 30_000, online)); // prettier-ignore
      return withTenant("alpha", async () => {
        await refreshZone(deps, context("alpha"), "alpha.test", "main");
        const stored = await deps.zones.read("main");
        const fresh = await composeZone(deps, context("alpha"), "alpha.test", "main");
        if (stored === null || fresh === null) throw new Error("no zone");
        return { stored, fresh: placementOf(fresh.views) };
      });
    };
  }

  /** Before and after a turn: a new version, and the stored record is the new layout. */
  async function turn(refresh: ReturnType<typeof refresher>, before: number, after: number) {
    const a = await refresh(before);
    const b = await refresh(after);
    expect(b.stored.version).toBe(a.stored.version + 1);
    expect(placementOf(b.stored.views)).toEqual(b.fresh);
    return [a.stored, b.stored] as const;
  }

  it("the hot phase's first minute ends: the whole screen, then the box", async () => {
    const [open, boxed] = await turn(refresher(FEEDS.lobby ?? null), 30, 61);
    expect(claimOf(open, "tournament:")?.role).toBe("full");
    expect(claimOf(boxed, "tournament:")?.role).toBe("hero");
  });

  it("the reveal's winner frame ends: its effects stop", async () => {
    const [winner, awards] = await turn(refresher(FEEDS.reveal ?? null), 3, 10);
    expect(claimOf(winner, "tournament:")?.content.fx).toEqual({ kinds: "confetti-sparkles", from: new Date(T0).toISOString() }); // prettier-ignore
    expect(claimOf(awards, "tournament:")?.content.fx).toBeNull();
  });

  it("the reveal's full-bleed run ends: the recap in the zone, the header and the ticker back", async () => {
    const [bleed, after] = await turn(refresher(FEEDS.reveal ?? null), 10, 40);
    expect(claimOf(bleed, "tournament:")).toMatchObject({ role: "full", content: { reveal: { bleed: true } } }); // prettier-ignore
    expect(claimOf(bleed, "tournament:")?.keep_ticker).toBeUndefined();
    expect(claimOf(after, "tournament:")).toMatchObject({ role: "hero", content: { reveal: { bleed: null } } }); // prettier-ignore
  });

  // Last: the mark stays reached for the harness's database.
  it("a milestone's full screen hands over to its box", async () => {
    const [full, box] = await turn(refresher(null, 60), 30, 90);
    expect(claimOf(full, "milestone:")?.role).toBe("full");
    expect(claimOf(box, "milestone:")).toBeUndefined();
    const drains = box.views.landscape.regions.flatMap((r) => r.widgets).filter((w) => w.widget === "milestone").map((w) => (w.view as { drain?: unknown }).drain); // prettier-ignore
    expect(drains).toContainEqual(expect.objectContaining({ stage: "hold" }));
  });
});
