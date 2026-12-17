/**
 * The stage changes the clock alone brings (#1269): the tournament's feeds whose claim turns with
 * no new input, and what a screen draws of a zone's claims, for the live and the guard tests
 * (compose-timed-live.test.ts, compose-turns-guard.test.ts).
 */
import type { ZoneRow } from "../src/compose/state.js";
import type { TourneyFeed } from "../src/compose/tourney.js";
import type { ZoneRecordView } from "../src/push/store.js";

export const T0 = Date.parse("2026-12-11T20:28:00Z");
export const iso = (s: number): string => new Date(T0 + s * 1000).toISOString();

const SESSION = {
  id: "ts_1",
  name: "Demo Game Warm-up",
  game: { id: "g_1", name: "Demo Game" },
  starts_at: iso(3600),
  is_final: false,
  tournament: { id: "t_1", name: "Demo Game Cup" },
};

export function feed(kind: string, phase: Record<string, unknown>): TourneyFeed {
  return {
    phase: { kind, hype: "building", purpose: "tournament_session", session: SESSION, ...phase },
    bracket: null,
    leaderboard: null,
    progress: null,
    finalists: null,
    changes_at: null,
  };
}

/** The reveal: the winner's frame (its effects), then the awards, the whole run full bleed. */
const SEQUENCE = [
  { frame: "winner", seconds: 8 },
  { frame: "awards", seconds: 20 },
];

/** Each phase whose claim turns by the clock, from its start (s = 0). */
export const FEEDS: Record<string, TourneyFeed> = {
  lobby: feed("lobby", { since: iso(0), until: iso(1800) }),
  teams: feed("teams", { since: iso(0), until: iso(1800) }),
  // Step 3 says "Be in the lobby by …" until the called matches' planned start, then "now".
  called: feed("called", { since: iso(0), until: iso(1800), starts_at: iso(600), matches: [] }),
  last_call: feed("last_call", { since: iso(0), until: iso(1800), closes_at: iso(1800), registered_count: 9, places: 16 }), // prettier-ignore
  finalists: feed("finalists", { since: iso(0), until: iso(1800) }),
  reveal: feed("reveal", { since: iso(0), until: iso(300), sequence: SEQUENCE, results: [] }),
};

/** A zone that draws the milestone's box alone, as the coverage world's (coverage-world.ts). */
export const MARKS_ZONE: ZoneRow = {
  key: "z_marks",
  name: "marks",
  layout_id: "hero",
  regions: { header: { hidden: true }, rail: { hidden: true }, hero: { widgets: [{ widget: "milestone" }] } }, // prettier-ignore
  header: null,
  hub_qr: "rotate",
  hero_region: null,
  grow_for_showcase: false,
  sound: { enabled: false, device_id: null },
  epoch: "2026-01-01T00:00:00.000Z",
};

/**
 * What a screen draws of the zone's claims and timed holds, in both orientations: each region's
 * place and its claim as sent, and each box's timed bar. Everything else a box shows (its text,
 * its rotation) is its input's and moves the version through it.
 */
export function placementOf(views: Record<string, ZoneRecordView>): unknown {
  return Object.entries(views).map(([orientation, v]) => ({
    orientation,
    layout: (v.layout as { id: string }).id,
    placed: v.placed,
    unplaced: v.unplaced,
    hidden: v.hidden,
    regions: v.regions.map((r) => ({
      id: r.id,
      role: r.role,
      area: r.area,
      layer: r.layer,
      claim: r.claim,
      holds: r.widgets.map((w) => [w.widget, (w.view as { drain?: unknown } | null)?.drain ?? null]), // prettier-ignore
    })),
  }));
}
