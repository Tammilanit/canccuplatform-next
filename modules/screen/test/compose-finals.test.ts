/**
 * Finals through the whole build (#1730): the bot's read reaches the clock's tag and the small
 * box's pool, the zone's version stays still between builds and moves with the news, the 24 hours
 * without news are a planned change, and `finals.enabled` off reads nothing.
 */
import { readFileSync } from "node:fs";
import { withTenant } from "@lanstage/kit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FinalsRead } from "../src/compose/finals.js";
import { noSources } from "../src/compose/sources.js";
import { composeZone } from "../src/compose/state.js";
import type { ComposeDeps, ZoneComposed } from "../src/compose/state.js";
import { MemoryFanout, MemoryZoneStore } from "../src/push/store.js";
import { DATABASE_URL, call, context, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("fixtures/finals-formats.json", import.meta.url), "utf8"),
) as { stages: Record<string, FinalsRead> };

describe.skipIf(!DATABASE_URL)("Finals in the composed state", () => {
  let h: Harness;
  let read: FinalsRead | null;
  let reads = 0;
  beforeAll(async () => {
    h = await harness();
    await call(h, "GET", "/api/screen/zones", { session: "admin" });
  });
  afterAll(async () => {
    await h.close();
  });

  async function compose(at: number, flags: Record<string, boolean> = {}): Promise<ZoneComposed> {
    h.clock.now = at;
    const deps = {
      db: h.db,
      kv: h.kv,
      sources: {
        ...noSources,
        finals: () => {
          reads += 1;
          return Promise.resolve(read);
        },
      },
      settings: { ensure: () => Promise.resolve(), get: (_k: string, f: unknown) => f },
      bundles: { current: "test", available: () => Promise.resolve(["test"]) },
      zones: new MemoryZoneStore(new MemoryFanout()),
      now: () => h.clock.now,
    } as unknown as ComposeDeps;
    const out = await withTenant("alpha", () =>
      composeZone(deps, context("alpha", { flags }), "alpha.test", "main"),
    );
    if (out === null) throw new Error("no composition");
    return out;
  }

  const chips = (z: ZoneComposed): { kind: string; text: string }[] =>
    z.views.landscape.regions
      .flatMap((r) => r.widgets)
      .filter((w) => w.widget === "clock")
      .flatMap((w) => (w.view as { chips?: { kind: string; text: string }[] }).chips ?? []);

  const T = Date.parse("2027-01-02T18:00:00Z");
  const live = (hoursAgo: number, patch: Partial<FinalsRead["season"]> = {}): FinalsRead => {
    const r = structuredClone(FIXTURE.stages.live3 as FinalsRead);
    r.season = { ...r.season, ...patch };
    return { ...r, last_activity_at: new Date(T - hoursAgo * 3600_000).toISOString() };
  };

  it("draws the tag and keeps the version still between builds", async () => {
    read = live(1);
    const a = await compose(T);
    expect(chips(a)).toEqual([expect.objectContaining({ kind: "finals", text: "Round 2" })]);
    const b = await compose(T + 10_000);
    expect(b.fingerprint).toBe(a.fingerprint);
  });

  it("moves the version with the news, and plans the 24 h without news", async () => {
    read = live(1);
    const a = await compose(T);
    read = structuredClone(FIXTURE.stages.live5 as FinalsRead);
    read.last_activity_at = new Date(T).toISOString();
    const b = await compose(T);
    expect(b.fingerprint).not.toBe(a.fingerprint);
    expect(chips(b)[0]?.text).toBe("Final");
    read = live(23);
    const c = await compose(T);
    expect(c.nextChangeAt).not.toBeNull();
    expect(c.nextChangeAt ?? Infinity).toBeLessThanOrEqual(T + 3600_000);
    const d = await compose(T + 3600_000);
    expect(chips(d)).toEqual([]);
  });

  it("reads nothing while finals.enabled is off", async () => {
    read = live(1);
    reads = 0;
    const z = await compose(T, { "finals.enabled": false });
    expect(reads).toBe(0);
    expect(chips(z)).toEqual([]);
  });
});
