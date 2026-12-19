/**
 * The sweep over every turn the clock brings (#1286): each timed fixture composed step by step
 * across its phase with fixed inputs. Wherever what the zone's screens draw changes, compose must
 * have planned a rebuild by then (`nextChangeAt` of the step before names a time at or before it)
 * and the version must move, or open screens keep the old words. The guard
 * (compose-turns-guard.test.ts) checks the turns compose plans; this finds the ones it does not,
 * so a new time-dependent text fails here instead of in a review.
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
import { FEEDS, MARKS_ZONE, T0, feed, iso } from "./timed-turns.js";

const MIN = 60_000;

interface Sweep {
  feed: TourneyFeed | null;
  zone?: ZoneRow;
  /** How long the sweep runs from the phase's start, and its step. */
  span: number;
  step: number;
  /** Where the sweep starts, after T0 (the live cycle's runs over midnight). */
  from?: number;
}

/** 23:40 UTC, the test event's zone: the live cycle's "next up" crosses midnight. */
const LATE = (3 * 60 + 12) * 60;
const players = [{ name: "Nova", standing: null, voice: null }, { name: "Kestrel", standing: null, voice: null }]; // prettier-ignore

/** The window's phases with no stage of their own, each with every time-dependent text it draws. */
const WINDOW_REST: Record<string, Sweep> = {
  live: {
    feed: feed("live", {
      since: iso(LATE),
      until: iso(LATE + 3600),
      mode: "heat",
      now_playing: { started_at: iso(LATE), ends_at: iso(LATE + 900), heat_minutes: 15, players },
      points: { ranks: [3, 2], rest: 1 },
      race: null,
      // Tonight's, then tomorrow's: "Sat 12:40" turns "12:40" at midnight.
      next_up: [
        {
          at: iso(LATE + 1200),
          approx: true,
          title: "Round 2",
          line: null,
          where: null,
          note: null,
        },
        {
          at: iso(LATE + 13 * 3600),
          approx: false,
          title: "The final",
          line: null,
          where: null,
          note: null,
        },
      ],
      called: [],
      footage: null,
    }),
    from: LATE * 1000,
    span: 40 * MIN,
    step: MIN,
  },
  scoring: {
    feed: feed("scoring", { since: iso(0), until: iso(1800), matches: [{ label: "Heat 1", sides: [{ name: "Nova" }, { name: "Kestrel" }], state: "scoring" }], standings: null }), // prettier-ignore
    span: 31 * MIN,
    step: MIN,
  },
};

/**
 * Every timed fixture, minute by minute through its phase and a minute past it; the reveal's
 * stages last seconds, so it goes by two seconds.
 */
const SWEEPS: Record<string, Sweep> = {
  ...Object.fromEntries(Object.entries(FEEDS).map(([kind, feed]) => [kind, { feed, span: 31 * MIN, step: MIN }])), // prettier-ignore
  reveal: { feed: FEEDS.reveal ?? null, span: 2 * MIN, step: 2000 },
  ...WINDOW_REST,
  milestone: { feed: null, zone: MARKS_ZONE, span: 10 * MIN, step: MIN },
};
/** The fixtures with no stage the clock turns: their sweep finds no change at all. */
const STEADY = new Set(["scoring"]);

/**
 * What the zone's screens draw, less the build's own time, which no screen keeps: the clock
 * widget's `iso`, `time` and `date` (the player runs its own clock) and each region's
 * `cycle_started_at` (the rotation counts from the epoch, region.ts). Everything else counts:
 * places, claims with their words, every box's view.
 */
function drawn(views: ZoneComposed["views"]): string {
  return JSON.stringify(views, (key, value: unknown) => {
    if (key === "cycle_started_at") return undefined;
    if (key === "view" && typeof value === "object" && value !== null && "iso" in value) {
      return { ...value, iso: null, time: null, date: null };
    }
    return value;
  });
}

interface Miss {
  at: string;
  planned: boolean;
  versionMoved: boolean;
}

describe.skipIf(!DATABASE_URL)(
  "every change the clock brings is planned and moves the version",
  () => {
    let h: Harness;
    beforeAll(async () => {
      h = await harness();
      await call(h, "GET", "/api/screen/zones", { session: "admin" });
    });
    afterAll(async () => {
      await h.close();
    });

    function composer(sweep: Sweep) {
      const deps = {
        db: h.db,
        kv: h.kv,
        sources: { ...noSources, tournamentScreen: () => Promise.resolve(sweep.feed) },
        settings: { ensure: () => Promise.resolve(), get: (_k: string, f: unknown) => f },
        bundles: { current: "test", available: () => Promise.resolve(["test"]) },
        zones: new MemoryZoneStore(new MemoryFanout()),
        now: () => h.clock.now,
      } as unknown as ComposeDeps;
      const zone = sweep.zone;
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

    /** The steps where what the screens draw changed without a planned rebuild or a new version. */
    async function sweep(s: Sweep): Promise<{ misses: Miss[]; changes: number }> {
      const compose = composer(s);
      const misses: Miss[] = [];
      let changes = 0;
      const start = T0 + (s.from ?? 0) + 1000;
      let before = await compose(start);
      for (let at = start + s.step; at <= start + s.span; at += s.step) {
        const after = await compose(at);
        if (drawn(before.views) !== drawn(after.views)) {
          changes++;
          const planned = before.nextChangeAt !== null && before.nextChangeAt <= at;
          const versionMoved = before.fingerprint !== after.fingerprint;
          if (!planned || !versionMoved) misses.push({ at: new Date(at).toISOString(), planned, versionMoved }); // prettier-ignore
        }
        before = after;
      }
      return { misses, changes };
    }

    it.each(Object.keys(SWEEPS))(
      "the %s fixture",
      async (name) => {
        const s = SWEEPS[name];
        if (s === undefined) throw new Error(name);
        const { misses, changes } = await sweep(s);
        // Each fixture but the steady ones has a stage the clock turns: the sweep sees it.
        expect(changes > 0).toBe(!STEADY.has(name));
        expect(misses).toEqual([]);
      },
      60_000,
    );
  },
);
