/**
 * The tournament on the screens (#948; contracts/screen.md, The tournament's hero): Screen reads
 * the tournament's screens' read (`GET /internal/tournament/screen`) at each build, as it reads
 * now and next, and draws its phase as a claim on the whole stage, so during tournament time the
 * tournament owns the screen (L3, L4, O15) through the hype phases (#787), and feeds `bracket`,
 * `leaderboard`, `tournament_progress` and `finalist_cards` from it. The tournament decides the
 * phase from its timeline; Screen only draws it. A run's purpose decides the flows: only a
 * `tournament_session` phase is drawn as the tournament's (a mini tournament's are not built).
 */
import type { TenantContext } from "@canccu/kit";
import type { Override } from "./claims.js";
import type { ZoneFacts } from "./widgets.js";
import { showFields } from "./show.js";
import { cardOf, phaseView, rounds } from "./tourney-phase.js";

type Data = Record<string, unknown>;

/** The tournament's answer (contracts/tournament.md, The screens' read). */
export interface TourneyFeed {
  phase: (Data & { kind: string; hype: string; purpose: string; session: Data }) | null;
  bracket: Data | null;
  leaderboard: Data | null;
  progress: Data | null;
  finalists: Data | null;
  /** The evening's stories (#950, show.ts); absent from a tournament that does not send them. */
  spotlights?: Data | null;
  stat_highlights?: Data | null;
  rivalry?: Data | null;
  climber?: Data | null;
  recap?: Data | null;
  best_moments?: Data | null;
  changes_at: string | null;
}

export interface TourneySource {
  tournamentScreen?(tenantId: string): Promise<TourneyFeed | null>;
}

/** Below Moments' moments (a crew spotlight, the match called, an announcement), above the rotation. */
export const TOURNEY_RANK = 50;
const PURPOSE = "tournament_session";

/** The widget types a phase already shows, left out of the zone's other boxes meanwhile (D7). */
const COVERS: Record<string, string[]> = {
  live: ["bracket", "tournament_progress"],
  race: ["leaderboard"],
  reveal: ["leaderboard"],
  finalists: ["finalist_cards"],
  champion: ["finalist_cards"],
};

/** The read while the tournament is on for the event (`tournament.enabled`, on by default). */
export async function readTourney(
  sources: TourneySource,
  ctx: TenantContext,
): Promise<TourneyFeed | null> {
  if (ctx.flags["tournament.enabled"] === false || sources.tournamentScreen === undefined)
    return null;
  return sources.tournamentScreen(ctx.tenant_id);
}

const list = (v: unknown): Data[] => (Array.isArray(v) ? (v as Data[]) : []);

/**
 * The claim for the tournament's phase now, or null: Screen's own claim (its id starts with
 * `tournament:`), placed by rank as Moments' are, so a Moments moment above it still wins. It
 * takes the whole stage between the header and the ticker, both kept (the plan's full frames,
 * sheet 24), and steps down to the hero, then the rail, where a higher claim holds a box.
 */
export function tourneyClaim(facts: ZoneFacts): Override | null {
  const phase = facts.tourney?.phase ?? null;
  if (phase?.purpose !== PURPOSE) return null;
  const session = phase.session;
  const id = typeof session.id === "string" ? session.id : "";
  return {
    // A claim id (contracts/screen.md, The tournament's hero), no Valkey key.
    id: ["tournament", id, phase.kind].join(":"),
    kind: "takeover",
    zones: [],
    rank: TOURNEY_RANK,
    template: "tournament",
    content: phaseView(phase, facts),
    // The session's start: the same for every build of the phase, so placement never flaps.
    starts_at: typeof session.starts_at === "string" ? session.starts_at : facts.now.toISOString(),
    ends_at: null,
    regions: ["full", "hero", "rail"],
    expires_at: null,
    sound: null,
    steps: null,
    on_end: "resume",
    effect: null,
    hero_min_share: null,
    keep_ticker: true,
    keep_header: true,
    source_module: "tournament",
    source_ref: id,
    covers: COVERS[phase.kind] ?? [],
  };
}

/** The zone's claims with the tournament's phase among them. */
export function withTourney(claims: Override[], facts: ZoneFacts): Override[] {
  const claim = tourneyClaim(facts);
  return claim === null ? claims : [...claims, claim];
}

/** A tournament widget's fields, null with nothing to show, undefined for any other type. */
export function tourneyFields(type: string, facts: ZoneFacts): Data | null | undefined {
  const feed = facts.tourney ?? null;
  switch (type) {
    case "bracket":
      return feed?.bracket == null
        ? null
        : { ...feed.bracket, columns: rounds(list(feed.bracket.matches)) };
    case "leaderboard":
      return feed?.leaderboard ?? null;
    case "tournament_progress": {
      const p = feed?.progress;
      if (p == null) return null;
      const done = typeof p.matches_done === "number" ? p.matches_done : 0;
      const total =
        typeof p.matches_total === "number" && p.matches_total > 0 ? p.matches_total : 1;
      return { ...p, level: Math.max(0, Math.min(10, Math.round((10 * done) / total))) };
    }
    case "finalist_cards":
      return feed?.finalists == null
        ? null
        : { ...feed.finalists, cards: list(feed.finalists.cards).map(cardOf) };
    default:
      return showFields(type, feed);
  }
}

/** When the tournament's answer changes by the clock alone: the zone is built again then. */
export function tourneyChangeAt(facts: ZoneFacts): number | null {
  const at = facts.tourney?.changes_at;
  const ms = typeof at === "string" ? Date.parse(at) : NaN;
  return Number.isFinite(ms) ? ms : null;
}
