/**
 * The tournament on the screens (#948; contracts/screen.md, The tournament's hero): Screen reads
 * the tournament's screens' read (`GET /internal/tournament/screen`) at each build, as it reads
 * now and next, and draws its phase as a claim on the whole stage, so during tournament time the
 * tournament owns the screen (L3, L4, O15) through the hype phases (#787), and feeds `bracket`,
 * `leaderboard`, `tournament_progress` and `finalist_cards` from it. The tournament decides the
 * phase from its timeline; Screen only draws it. A run's purpose decides the flows: only a
 * `tournament_session` phase is drawn as the tournament's (a mini tournament's are not built).
 */
import type { TenantContext } from "@lanstage/kit";
import { chainOf } from "./claims.js";
import type { Override } from "./claims.js";
import { isFood } from "./food.js";
import { footageSpot } from "./tourney-spot.js";
import type { ZoneFacts } from "./widgets.js";
import { textOf } from "./widgets.js";
import { showFields } from "./show.js";
import { cardOf, phaseView, rounds } from "./tourney-phase.js";
import { matchName } from "./tourney-words.js";
import { WINDOW } from "./tourney-window.js";
import { bleedUntil } from "./tourney-reveal.js";
import { arcStage, DEFAULT_HOLDS, drainView } from "./arc.js";
import { DEFAULT_TIMES } from "./times.js";
import type { ArcStage } from "./arc.js";
import type { GamesSource } from "./games-read.js";
import type { Props } from "./layouts.js";
import type { Kv } from "../kv.js";
import { withCatalogueArt } from "./tourney-art.js";
import { boxesChangeAt, partOf, progressView, standingsView } from "./tourney-boxes.js";
import { words } from "./words.js";

type Data = Record<string, unknown>;

/** The tournament's answer (contracts/tournament.md, The screens' read). */
export interface TourneyFeed {
  /** `since`: when the phase began (#1089), for the hottest phases' first minute on the zone. */
  phase:
    | (Data & { kind: string; hype: string; purpose: string; session: Data; since?: string | null; until?: string | null }) // prettier-ignore
    | null;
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
  /** Between sessions, the evening's footage to spotlight (#1089, q7), in the scoring's shape. */
  footage_spotlight?: Data | null;
  /** Additive (#1495, tourney-boxes.ts): countdowns' sessions, struck ones, each tournament. */
  sessions?: Data[];
  struck?: Data[];
  tournaments?: Data[];
  changes_at: string | null;
}

export interface TourneySource extends GamesSource {
  tournamentScreen?(tenantId: string): Promise<TourneyFeed | null>;
}

/** Below Moments' moments (a crew spotlight, the match called, an announcement), above the rotation. */
export const TOURNEY_RANK = 50;
/**
 * From last call to scoring the tournament is the most important thing at the event (#1089, PO rule
 * 1): above every story, countdown, spotlight and announcement Moments ranks (contracts/moments.md,
 * 80 and below), below a stream and the emergency.
 */
export const TOURNEY_WINDOW_RANK = 85;
/**
 * The phases that open on the whole zone, and for how long (frame r2-01-rules-a, note 6): the
 * event's `tourney_hot_seconds` (times.ts), 60 s by default; 0: never.
 */
const HOT = new Set(["lobby", "teams", "called"]);
const HOT_MS = DEFAULT_TIMES.tourney_hot_seconds * 1000;
const PURPOSE = "tournament_session";

/** The widget types a phase already shows, left out of the zone's other boxes meanwhile (D7). */
const COVERS: Record<string, string[]> = {
  live: ["bracket", "tournament_progress"],
  race: ["leaderboard"],
  reveal: ["leaderboard"],
  finalists: ["finalist_cards"],
  champion: ["finalist_cards"],
};

/**
 * What the phase covers. A heat's live phase shows its match, not the heats' progress, so the
 * progress box keeps "Heat 1 done · heat 2 live" (#1495, D10); a bracket's shows its rounds.
 */
function coversOf(phase: NonNullable<TourneyFeed["phase"]>): string[] {
  const covers = COVERS[phase.kind] ?? [];
  const heat = phase.kind === "live" && phase.mode !== "bracket";
  return heat ? covers.filter((t) => t !== "tournament_progress") : covers;
}

/**
 * The read while the tournament is on for the event (`tournament.enabled`, on by default), with a
 * catalogue game's cover where the tournament sends no art (tourney-art.ts; #1495, E9).
 */
export async function readTourney(
  sources: TourneySource,
  ctx: TenantContext,
  kv?: Kv,
  nowMs = Date.now(),
): Promise<TourneyFeed | null> {
  if (ctx.flags["tournament.enabled"] === false || sources.tournamentScreen === undefined)
    return null;
  const feed = await sources.tournamentScreen(ctx.tenant_id);
  return feed === null || kv === undefined ? feed : withCatalogueArt(feed, kv, sources, ctx.tenant_id, nowMs); // prettier-ignore
}

const list = (v: unknown): Data[] => (Array.isArray(v) ? (v as Data[]) : []);

const sinceOf = (facts: ZoneFacts): number => {
  const at = facts.tourney?.phase?.since;
  return typeof at === "string" ? Date.parse(at) : NaN;
};

/** The hottest phases' first minute, while it runs: the story keeps the whole zone. */
function hotUntil(facts: ZoneFacts): number | null {
  const kind = facts.tourney?.phase?.kind ?? "";
  const end = sinceOf(facts) + (facts.times?.tourney_hot_seconds ?? HOT_MS / 1000) * 1000;
  return HOT.has(kind) && Number.isFinite(end) && facts.now.getTime() < end ? end : null;
}

/** The reveal's full-bleed run, while it plays (#1090, decision q2 A): its end, else null. */
function bleedEnd(facts: ZoneFacts): number | null {
  const phase = facts.tourney?.phase;
  if (phase?.kind !== "reveal") return null;
  const end = bleedUntil(phase, phase.since);
  return end !== null && facts.now.getTime() < end ? end : null;
}

/** The timed takeovers (#1184, decision 2): from the phase's start to its deadline. */
const ARC = new Set(["last_call", "finalists"]);
const timeOf = (v: unknown): number => (typeof v === "string" ? Date.parse(v) : NaN);

/** The arc's stage of a timed takeover now, or null for any other phase. */
function arcOf(facts: ZoneFacts): ArcStage | null {
  const phase = facts.tourney?.phase;
  if (phase == null || !ARC.has(phase.kind)) return null;
  const since = timeOf(phase.since);
  const until = timeOf(phase.until);
  if (!Number.isFinite(since) || !Number.isFinite(until)) return null;
  return arcStage(since, until, facts.now.getTime(), facts.holds ?? DEFAULT_HOLDS);
}

/**
 * The bar inside a long full-screen view (#1184, decision 3): an arc's full stage over its own
 * span, the champion over its whole hold; none in the box stage.
 */
function drainOf(facts: ZoneFacts, arc: ArcStage | null): Record<string, string> | null {
  if (arc !== null) return arc.drain === null ? null : drainView(arc.drain, arc.stage);
  const phase = facts.tourney?.phase;
  if (phase?.kind !== "champion") return null;
  const from = timeOf(phase.since);
  const until = timeOf(phase.until);
  return Number.isFinite(from) && until > from ? drainView({ from, until }, "hold") : null;
}

/** The arc's stage and the view's bar; the last call's final stretch is its "Last chance" (r5-09c). */
function arcContent(view: Data, arc: ArcStage | null, facts: ZoneFacts): Data {
  const last = arc?.stage === "final" && view.kind === "last_call" && arc.drain?.from !== timeOf(facts.tourney?.phase?.since); // prettier-ignore
  // Every name only in the final stretch; the opening and the box keep the "Already in" row.
  const call = view.last_call as Data | undefined;
  const names = call !== undefined && arc?.stage !== "final" ? { last_call: { ...call, everyone: null } } : {}; // prettier-ignore
  // A full-screen stage covers the header, so it draws the clock itself (r5-09a, r5-09c).
  const clock = arc?.full === true ? true : null;
  const cup = ((view.session as Data | undefined)?.tournament as Data | undefined)?.name;
  // "Last chance", and the session over its cup in the head (r5-09c).
  const head = last ? { kicker: words(facts.lang)("tourney.last_chance"), ...(typeof cup === "string" ? { over_text: `${String(view.title)} · ${cup}` } : {}) } : {}; // prettier-ignore
  return { ...view, ...head, ...names, stage: arc?.stage ?? null, drain: drainOf(facts, arc), fx: fxOf(facts), head_clock: clock }; // prettier-ignore
}

/**
 * The celebration effects (#1184, r5-06, r5-07): the champion's four for its whole hold, the
 * reveal's confetti and sparkles over its winner's frame.
 */
function fxOf(facts: ZoneFacts): { kinds: string; from: string } | null {
  const phase = facts.tourney?.phase;
  const from = typeof phase?.since === "string" ? phase.since : null;
  if (from === null) return null;
  if (phase?.kind === "champion") return { kinds: "confetti-fireworks-streamers-sparkles", from };
  return winnerEnd(facts) === null ? null : { kinds: "confetti-sparkles", from };
}

/** The reveal's winner frame's end while it plays (its effects stop then), else null. */
function winnerEnd(facts: ZoneFacts): number | null {
  const phase = facts.tourney?.phase;
  const winner = list(phase?.sequence).at(0);
  if (phase?.kind !== "reveal" || winner?.frame !== "winner") return null;
  const until = timeOf(phase.since) + 1000 * Number(winner.seconds);
  return Number.isFinite(until) && facts.now.getTime() < until ? until : null;
}

/** The called matches' planned start while ahead: step 3 turns from "by 23:20" to "now" then. */
function lobbyNow(facts: ZoneFacts): number | null {
  const phase = facts.tourney?.phase;
  const starts = phase?.kind === "called" ? timeOf(phase.starts_at) : NaN;
  return Number.isFinite(starts) && facts.now.getTime() < starts ? starts : null;
}

/**
 * What gets a small box beside the story (decision q1 B): an announcement (the emergency takes
 * the whole screen anyway) or a food update. A claim that only takes the full screen (Pizza is
 * here) has no place beside it, so it never shrinks the story.
 */
const besideStory = (o: Override): boolean =>
  (isFood(o) || (o.template === "announcement" && o.content.level !== "emergency")) &&
  chainOf(o).some((r) => r !== "full");

/**
 * The claim for the tournament's phase now, or null: Screen's own claim (its id starts with
 * `tournament:`), placed by rank as Moments' are. Outside the window (the race between sessions)
 * a Moments moment above it still wins. In the window (#1089) it outranks them: it takes the
 * whole stage between the header and the ticker, both kept (sheet 24), or the hero with small
 * boxes beside it while an announcement or a food update runs; a hot phase keeps the whole stage
 * for its first minute. On a layout whose hero is its main box (Pulse) the story plays there, with
 * Playing now on the rail (`main_hero`, zone-claims.ts).
 */
export function tourneyClaim(facts: ZoneFacts, others: readonly Override[] = []): Override | null {
  const phase = facts.tourney?.phase ?? null;
  if (phase === null) return footageSpot(facts);
  if (phase.purpose !== PURPOSE) return null;
  const session = phase.session;
  const id = typeof session.id === "string" ? session.id : "";
  const tournament = session.tournament as Data | undefined;
  // Last call to the reveal's recap (#1090): the race and the final's phases keep the rotation's rank.
  const window = WINDOW.has(phase.kind) || phase.kind === "reveal";
  // The reveal's run is full bleed: over the header and the ticker, an announcement waiting.
  const bleed = bleedEnd(facts) !== null;
  const hot = window && hotUntil(facts) !== null;
  const arc = arcOf(facts);
  // The champion and an arc's full-screen stage are full screen as drawn (r5-06, r5-09a, r5-09c):
  // over the header and the ticker, as the reveal's run. Under a higher claim on any region they
  // step down to the hero, then the rail, rather than leave every screen.
  const own = phase.kind === "champion" || arc?.full === true;
  const full = hot || bleed || own;
  const boxed = arc?.full === false;
  const beside = window && !full && (boxed || others.some(besideStory));
  return {
    // A claim id (contracts/screen.md, The tournament's hero), no Valkey key.
    id: ["tournament", id, phase.kind].join(":"),
    kind: "takeover",
    zones: [],
    rank: window ? TOURNEY_WINDOW_RANK : TOURNEY_RANK,
    template: "tournament",
    content: arcContent(phaseView(phase, facts), arc, facts),
    // The session's start: the same for every build of the phase, so placement never flaps.
    starts_at: typeof session.starts_at === "string" ? session.starts_at : facts.now.toISOString(),
    ends_at: null,
    regions: full
      ? own && !hot && !bleed
        ? ["full", "hero", "rail"]
        : ["full"]
      : beside || boxed
        ? ["hero", "rail"]
        : ["full", "hero", "rail"],
    expires_at: null,
    sound: null,
    steps: null,
    on_end: "resume",
    effect: null,
    hero_min_share: null,
    keep_ticker: !(bleed || own),
    keep_header: !(bleed || own),
    main_hero: (window || boxed) && !full,
    source_module: "tournament",
    source_ref: id,
    covers: coversOf(phase),
    ...(typeof tournament?.id === "string" ? { covers_tournament: tournament.id } : {}),
    origin: null,
  };
}

/**
 * The zone's claims with the tournament's phase among them. An announcement beside the story is
 * the frame's small card (r2-01a): the label, its title and body, and who sent it when.
 */
export function withTourney(claims: Override[], facts: ZoneFacts): Override[] {
  const claim = tourneyClaim(facts, claims);
  if (claim === null) return claims;
  // Only the window's story beside a box (["hero", "rail"]): it outranks what sits beside it. The
  // finalist intro's box keeps the rotation's rank, so Pizza is here or a crew note may win the
  // full screen or the hero there and keeps its own look; the footage spotlight between sessions
  // takes the hero alone.
  const regions = claim.regions ?? [];
  const beside = claim.rank === TOURNEY_WINDOW_RANK && regions[0] === "hero" && regions.includes("rail"); // prettier-ignore
  const card = (o: Override): Override =>
    beside && o.template === "announcement" && besideStory(o)
      ? { ...o, content: { ...o.content, beside_story: true, posted_text: words(facts.lang)("tourney.from_crew", { time: textOf(o.starts_at, facts) ?? "" }) } } // prettier-ignore
      : o;
  return [...claims.map(card), claim];
}

/**
 * A tournament widget's fields, null with nothing to show, undefined for any other type. A box
 * tied to one tournament (`props.tournament_id`) shows that one's (tourney-boxes.ts, D9).
 */
export function tourneyFields(
  type: string,
  facts: ZoneFacts,
  props: Props = {},
): Data | null | undefined {
  // prettier-ignore
  switch (type) {
    case "bracket": {
      const b = partOf(facts, props, "bracket");
      if (b === null) return null;
      const say = words(facts.lang);
      // Each match by its round and number in the screen's language (#1606), else the run's label.
      return { ...b, matches: list(b.matches).map((m) => ({ ...m, label: matchName(m, say) })), columns: rounds(list(b.matches), say) }; // prettier-ignore
    }
    case "leaderboard":
      return standingsView(partOf(facts, props, "leaderboard"), facts);
    case "tournament_progress":
      return progressView(partOf(facts, props, "progress"), facts);
    case "finalist_cards": {
      const f = partOf(facts, props, "finalists");
      if (f === null) return null;
      const say = words(facts.lang);
      // The head by its kind in the screen's language (#1606), else the read's own title.
      const title = f.title_kind === "finalists" ? say("tourney.finalists.title") : f.title;
      return { ...f, title, cards: list(f.cards).map((c) => cardOf(c, say)) };
    }
    default:
      return showFields(type, facts.tourney ?? null, words(facts.lang));
  }
}

/** When the tournament's answer changes by the clock alone: the zone is built again then. */
export function tourneyChangeAt(facts: ZoneFacts): number | null {
  const at = facts.tourney?.changes_at;
  const ms = typeof at === "string" ? Date.parse(at) : NaN;
  // The hottest phase's first minute ends, the reveal's winner frame or its full-bleed run, the
  // arc's stage (#1184: to the box, to the final stretch), the called lobby's start: the zone is
  // built again. A turn missing here fails compose-clock-sweep.test.ts.
  const turn = arcOf(facts)?.next ?? NaN;
  const times = [ms, boxesChangeAt(facts) ?? NaN, hotUntil(facts) ?? NaN, bleedEnd(facts) ?? NaN, turn, winnerEnd(facts) ?? NaN, lobbyNow(facts) ?? NaN].filter(Number.isFinite); // prettier-ignore
  return times.length === 0 ? null : Math.min(...times);
}
