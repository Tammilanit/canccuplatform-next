/**
 * The guard over every stage the clock turns (#1269): compose plans a rebuild at each turn
 * (`nextChangeAt`), and a turn that changes what the zone's screens draw of its claims or its
 * timed holds must move the version too, or `refreshZone` keeps the old record and open screens
 * stay in the first stage. It walks each timed phase and the milestone from turn to turn, so a new
 * timed stage is held to the rule without a line of its own here.
 */
import { withTenant } from "@lanstage/kit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { noSources } from "../src/compose/sources.js";
import { keepPresence } from "../src/compose/stats.js";
import { composeZone } from "../src/compose/state.js";
import type { ComposeDeps, ZoneComposed, ZoneRow } from "../src/compose/state.js";
import type { TourneyFeed } from "../src/compose/tourney.js";
import { MemoryFanout, MemoryZoneStore } from "../src/push/store.js";
import { presence } from "./coverage-world.js";
import { DATABASE_URL, call, context, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";
import { FEEDS, MARKS_ZONE, T0, placementOf } from "./timed-turns.js";

/** Far enough for every stage of a phase (the last call's 30 minutes and its final stretch). */
const HORIZON = T0 + 2 * 3600_000;
const MAX_TURNS = 30;

interface Turn {
  at: number;
  placementMoved: boolean;
  versionMoved: boolean;
  /** Halfway to the turn nothing is due: the version stays (no rebuild for nothing). */
  steadyBefore: boolean;
}

describe.skipIf(!DATABASE_URL)(
  "every turn the clock brings moves the version when the screens change",
  () => {
    let h: Harness;
    beforeAll(async () => {
      h = await harness();
      await call(h, "GET", "/api/screen/zones", { session: "admin" });
    });
    afterAll(async () => {
      await h.close();
    });

    function composer(tourney: TourneyFeed | null, zone?: ZoneRow) {
      const deps = {
        db: h.db,
        kv: h.kv,
        sources: { ...noSources, tournamentScreen: () => Promise.resolve(tourney) },
        settings: { ensure: () => Promise.resolve(), get: (_k: string, f: unknown) => f },
        bundles: { current: "test", available: () => Promise.resolve(["test"]) },
        zones: new MemoryZoneStore(new MemoryFanout()),
        now: () => h.clock.now,
      } as unknown as ComposeDeps;
      return async (at: number): Promise<ZoneComposed> => {
        h.clock.now = at;
        // The count stays fresh and level past a mark: only the clock moves between two builds.
        if (zone !== undefined) await keepPresence(h.kv, "alpha", presence(at - 30_000, 60));
        const out = await withTenant("alpha", () =>
          composeZone(deps, context("alpha"), "alpha.test", zone?.key ?? "main", zone),
        );
        if (out === null) throw new Error("no composition");
        return out;
      };
    }

    /** The zone from its start (s = 1) to each turn compose plans, while one comes. */
    async function walk(compose: (at: number) => Promise<ZoneComposed>): Promise<Turn[]> {
      const turns: Turn[] = [];
      let before = await compose(T0 + 1000);
      for (let i = 0; i < MAX_TURNS; i++) {
        const at = before.nextChangeAt;
        if (at === null || at > HORIZON) break;
        expect(at).toBeGreaterThan(h.clock.now);
        const halfway = await compose(Math.floor((h.clock.now + at) / 2));
        const after = await compose(at);
        turns.push({
          at,
          placementMoved:
            JSON.stringify(placementOf(before.views)) !== JSON.stringify(placementOf(after.views)),
          versionMoved: before.fingerprint !== after.fingerprint,
          steadyBefore: halfway.fingerprint === before.fingerprint,
        });
        before = after;
      }
      return turns;
    }

    const missed = (turns: Turn[]) =>
    turns.filter((t) => (t.placementMoved && !t.versionMoved) || !t.steadyBefore).map((t) => new Date(t.at).toISOString()); // prettier-ignore

    it.each(Object.keys(FEEDS))("the %s phase", async (kind) => {
      const turns = await walk(composer(FEEDS[kind] ?? null));
      // Each of these phases has at least one stage the clock turns.
      expect(turns.some((t) => t.placementMoved)).toBe(true);
      expect(missed(turns)).toEqual([]);
    });

    it("a milestone reached: its full screen, then its box", async () => {
      const turns = await walk(composer(null, MARKS_ZONE));
      expect(turns.some((t) => t.placementMoved)).toBe(true);
      expect(missed(turns)).toEqual([]);
    });
  },
);
