/**
 * The tournament on the screens (#948; contracts/screen.md, The tournament's hero): Screen reads
 * the tournament's screens' read (`GET /internal/tournament/screen`) at each build, as it reads
 * now and next, and draws its phase as a claim on the hero, so during tournament time the
 * tournament owns the hero (L3, L4, O15) through the hype phases (#787), and feeds `bracket`,
 * `leaderboard`, `tournament_progress` and `finalist_cards` from it. The tournament decides the
 * phase from its timeline; Screen only draws it. A run's purpose decides the flows: only a
 * `tournament_session` phase is drawn as the tournament's (a mini tournament's are not built).
 */
import type { TenantContext } from "@canccu/kit";
import type { Override } from "./claims.js";
import type { ZoneFacts } from "./widgets.js";
import { qrImage } from "./widgets.js";

type Data = Record<string, unknown>;

/** The tournament's answer (contracts/tournament.md, The screens' read). */
export interface TourneyFeed {
  phase: (Data & { kind: string; hype: string; purpose: string; session: Data }) | null;
  bracket: Data | null;
  leaderboard: Data | null;
  progress: Data | null;
  finalists: Data | null;
  changes_at: string | null;
}

export interface TourneySource {
  tournamentScreen?(tenantId: string): Promise<TourneyFeed | null>;
}

/** Below Moments' moments (a crew spotlight, the match called, an announcement), above the rotation. */
export const TOURNEY_RANK = 50;
const PURPOSE = "tournament_session";

/** What each phase says above its title. */
const KICKERS: Record<string, string> = {
  last_call: "Last call",
  lobby: "Lobby open",
  teams: "Teams revealed",
  called: "Match called",
  live: "Live now",
  scoring: "Scoring",
  reveal: "Results",
  race: "Race to the final",
  finalists: "The finalists",
  champion: "Champion",
};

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

/** A card's badges as a screen draws them: one row, so the first three (sheet 08). */
const cardOf = (c: unknown): Data => {
  const card = (c ?? {}) as Data;
  return { ...card, badges: list(card.badges).slice(0, 3) };
};

/** A bracket's matches by round, a column each, the winner marked (a template cannot compare). */
function rounds(matches: Data[]): Data[] {
  const by = new Map<number, Data[]>();
  for (const m of matches) {
    const winner = m.winner;
    // A word, not a boolean: it goes into a class (tourney.css), and a class drops booleans.
    const won = (t: Data) => (winner == null ? "open" : t.name === winner ? "won" : "lost");
    const teams = list(m.teams).map((t) => ({ ...t, won: won(t) }));
    const n = typeof m.round === "number" ? m.round : 1;
    by.set(n, [...(by.get(n) ?? []), { ...m, teams }]);
  }
  return [...by].map(([number, ms]) => ({ number, label: `Round ${String(number)}`, matches: ms }));
}

/** The race's rows with the cut drawn under the last finalist and a line for the closest two. */
function raceRows(rows: Data[]): Data[] {
  let out = 0;
  return rows.map((r) => {
    const inFinal = r.in_final === true;
    // `cut`: the first row out, under the line (the look draws the line, tourney.css).
    const row: Data = { ...r, zone: inFinal ? "in" : out === 0 ? "cut" : "out" };
    if (!inFinal && out++ < 2 && typeof r.points_to_cut === "number") {
      const n = r.points_to_cut;
      row.needs_text = `${String(n)} point${n === 1 ? "" : "s"} from the final`;
    }
    return row;
  });
}

/** The phase's fields as the `tournament` template reads them: its own section, by kind. */
function phaseView(phase: NonNullable<TourneyFeed["phase"]>, facts: ZoneFacts): Data {
  const { kind, hype, session, ...rest } = phase;
  const fields: Data = rest;
  delete fields.purpose;
  const own: Data = { ...fields };
  if (kind === "live" && fields.mode === "bracket") own.columns = rounds(list(fields.matches));
  if (kind === "live") own[fields.mode === "bracket" ? "bracket" : "match_mode"] = true;
  // Its own name: a side has no `room`, and a template looks a missing field up outside it.
  if (kind === "live" && fields.mode !== "bracket") [own.lobby_room, own.room] = [fields.room, undefined]; // prettier-ignore
  if (kind === "race") own.rows = raceRows(list(fields.rows));
  if (kind === "lobby") {
    const [here, away] = [list(fields.present).length, list(fields.missing).length];
    own.here = here + away > 0 ? { count: here, of: here + away } : null;
    own.signed_up = here + away > 0 ? null : { count: list(fields.registered).length };
  }
  if (kind === "live" && fields.mode === "bracket") {
    const ms = list(fields.matches);
    const done = ms.filter((m) => m.state === "scored").length;
    own.done_text = `${String(done)} of ${String(ms.length)} matches done`;
  }
  if (kind === "finalists") own.cards = list(fields.cards).map(cardOf);
  if (kind === "champion" && fields.card != null) own.card = cardOf(fields.card);
  if (kind === "reveal") own.winner = list(fields.results)[0] ?? null;
  // The standings beside the matches being scored (plan-screen-phases.svg, 4).
  if (kind === "scoring") {
    const rows = list(facts.tourney?.leaderboard?.rows).slice(0, 5);
    own.board = rows.length > 0 ? { rows } : null;
  }
  const missing = list(fields.missing).length;
  if (kind === "lobby") own.waiting = missing > 0 ? { count: missing } : null;
  // After Announce: who is not in voice yet, and the room to join (U22).
  const away = list(fields.not_in_voice);
  own.voice = away.length > 0 ? { people: away } : null;
  const join = typeof fields.join_path === "string" ? facts.origin + fields.join_path : null;
  const game = (session.game ?? {}) as Data;
  return {
    kind,
    // The kind as a class part: a class keeps only a-z, 0-9 and hyphens of a value (tree.ts).
    look: kind.replace("_", "-"),
    hype,
    kicker: KICKERS[kind] ?? "",
    title: session.name,
    game_name: game.name ?? null,
    session,
    [kind]: own,
    qr: join === null ? null : { url: join, label: "Sign up", image_url: qrImage(join) },
  };
}

/**
 * The hero's claim for the tournament's phase now, or null: Screen's own claim (its id starts
 * with `tournament:`), placed by rank as Moments' are, so a Moments moment above it still wins.
 */
export function tourneyClaim(facts: ZoneFacts): Override | null {
  const phase = facts.tourney?.phase ?? null;
  if (phase?.purpose !== PURPOSE) return null;
  const session = phase.session;
  const id = typeof session.id === "string" ? session.id : "";
  return {
    // A claim id (contracts/screen.md, The tournament's hero), no Valkey key.
    id: ["tournament", id, phase.kind].join(":"),
    kind: "block",
    zones: [],
    rank: TOURNEY_RANK,
    template: "tournament",
    content: phaseView(phase, facts),
    // The session's start: the same for every build of the phase, so placement never flaps.
    starts_at: typeof session.starts_at === "string" ? session.starts_at : facts.now.toISOString(),
    ends_at: null,
    regions: ["hero", "rail"],
    expires_at: null,
    sound: null,
    steps: null,
    on_end: "resume",
    effect: null,
    hero_min_share: null,
    keep_ticker: false,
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
      return undefined;
  }
}

/** When the tournament's answer changes by the clock alone: the zone is built again then. */
export function tourneyChangeAt(facts: ZoneFacts): number | null {
  const at = facts.tourney?.changes_at;
  const ms = typeof at === "string" ? Date.parse(at) : NaN;
  return Number.isFinite(ms) ? ms : null;
}
