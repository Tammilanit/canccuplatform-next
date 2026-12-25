/**
 * One match's scoring page as data (contracts/tournament.md, Scoring): the match and its run, the
 * three sources (the session's sign-ups, matches' Lock roster, the saved screenshots' reads), the
 * game master's decisions with their live standings preview, and saving them. Nothing here counts
 * until Score ready (`score-ready.ts`); before it the sheet is a draft any crew member may change.
 */
import { KitError } from "@lanstage/kit";
import type { SqlClient } from "@lanstage/kit";
import { notFound } from "./errors.js";
import type { AppDeps } from "./http.js";
import type { AsPerson } from "./matches-client.js";
import { standingsOf } from "./points.js";
import type { ExtraEntry } from "./points.js";
import { readerAvailable } from "./reader-key.js";
import { placeIn, roundPlaces, seriesWins } from "./scoring-modes.js";
import { buildSheet, emptyDecisions } from "./scoring-sheet.js";
import type {
  AwardGiven,
  Decisions,
  RosterRow,
  Screen,
  ScreenRead,
  Sheet,
  SheetKind,
  SheetRow,
} from "./scoring-sheet.js";
import { mustSession } from "./store.js";
import type { Loaded } from "./store.js";
import { points as pointsOf } from "@lanstage/tourney-core";
import type { RunMatch, RunView } from "./types.js";
import { isBracket, runMatches, sessionName, singleMatchId } from "./views.js";

export interface MatchCtx {
  l: Loaded;
  run: RunView;
  m: RunMatch;
  /** The tournament's match id: a bracket's own, else `<session>-m1`. */
  matchId: string;
  kind: SheetKind;
}

/** What Score ready kept: the sheet as it was published. */
export interface Published {
  kind: SheetKind;
  order: string[];
  rows: SheetRow[];
  awards: AwardGiven[];
}

export interface ScreenRow {
  id: string;
  session_id: string;
  match_id: string;
  screenshot_id: string | null;
  file: string;
  bytes: number;
  content_type: string;
  source: "crew" | "player";
  uploaded_by_user_id: string | null;
  uploaded_by_name: string;
  state: "registering" | "draft" | "saved" | "discarded";
  read: ScreenRead | null;
  read_at: Date | null;
  created_at: Date;
}

/** The game a session's in-game names belong to: the catalogue id, else the name in lower case. */
export const gameKeyOf = (s: { game_id: string | null; game_name: string }): string =>
  s.game_id ?? `name:${s.game_name.trim().toLowerCase()}`;

export const gameKey = (l: Loaded): string => gameKeyOf(l.s);

/**
 * The run as matches has it now (its games and rooms), else as the last event left it here. A
 * write that sends games (`fresh`, Score ready) refuses instead: games posted from a stale copy
 * could add a game matches already holds or skip one it lacks.
 */
async function freshRun(
  deps: AppDeps,
  tenant: string,
  l: Loaded,
  fresh: boolean,
): Promise<RunView | null> {
  const run = deps.matches.run(tenant, l.s.run_id);
  return fresh ? run : run.catch(() => l.s.run);
}

export async function matchCtx(
  deps: AppDeps,
  c: SqlClient,
  tenant: string,
  sessionId: string,
  matchId: string,
  lock = false,
  fresh = false,
): Promise<MatchCtx> {
  const l = await mustSession(c, sessionId, lock);
  const run = await freshRun(deps, tenant, l, fresh);
  const m = run === null ? undefined : runMatches(l.s, run).find(([id]) => id === matchId)?.[1];
  if (run === null || m === undefined) {
    if (run !== null && run.state === "setup" && matchId === singleMatchId(l.s.id))
      throw new KitError("The session has not started: scoring opens at Lock.", {
        status: 409,
        code: "match_not_started",
      });
    throw notFound("match");
  }
  const kind: SheetKind =
    l.s.mode === "solo_rounds" ? "rounds" : m.sides.length === 2 ? "series" : "placements";
  return { l, run, m, matchId, kind };
}

/** The match's screens; a `failed` one (never sent, its file gone) is its uploader's notice only. */
export async function screensOf(c: SqlClient, matchId: string): Promise<ScreenRow[]> {
  const { rows } = await c.query(
    `SELECT * FROM tournament_screens WHERE match_id = $1 AND state <> 'failed' ORDER BY created_at, id`,
    [matchId],
  );
  return rows as unknown as ScreenRow[];
}

export async function sheetRow(
  c: SqlClient,
  matchId: string,
): Promise<{ decisions: Decisions; published: Published | null } | null> {
  const { rows } = await c.query(
    `SELECT decisions, published FROM tournament_sheets WHERE match_id = $1`,
    [matchId],
  );
  const r = rows[0] as { decisions: Decisions; published: Published | null } | undefined;
  return r === undefined
    ? null
    : { decisions: { ...emptyDecisions(), ...r.decisions }, published: r.published };
}

/**
 * The saved decisions, with the games matches already has when the sheet has none yet. A series
 * game is winner and loser on the sheet; matches' own pages may record the winner only, which
 * the sheet would then refuse to save again, so the other side is added as the loser (#1253).
 */
export async function decisionsOf(c: SqlClient, ctx: MatchCtx) {
  const kept = await sheetRow(c, ctx.matchId);
  const decisions = kept?.decisions ?? emptyDecisions();
  const sides = ctx.m.sides.map((s) => s.side_id);
  const whole = (result: string[]) =>
    ctx.kind === "series" && result.length === 1
      ? [...result, ...sides.filter((x) => x !== result[0])]
      : result;
  if (kept === null && decisions.games.length === 0 && ctx.kind !== "placements")
    decisions.games = ctx.m.games.map((g) => whole(g.result));
  return { decisions, published: kept?.published ?? null };
}

/** The Lock snapshot (else the lobby's), cut to this match's people and its rooms. */
async function rosterOf(deps: AppDeps, ctx: MatchCtx, who: AsPerson): Promise<RosterRow[] | null> {
  const a = await deps.matches
    .asCrew(who, "GET", `${ctx.run.id}/rosters`, undefined, undefined)
    .catch(() => null);
  if (a === null || a.status !== 200) return null;
  const all = (a.body.rosters ?? []) as {
    kind: string;
    captured_at: string;
    rows: RosterRow[];
  }[];
  const latest = (kind: string) =>
    all
      .filter((r) => r.kind === kind)
      .sort((x, y) => new Date(y.captured_at).getTime() - new Date(x.captured_at).getTime())[0];
  const snap = latest("lock") ?? latest("lobby");
  if (snap === undefined) return null;
  const mine = new Set(ctx.m.sides.flatMap((s) => s.entrant_ids));
  // A bracket match's walk-ins are those in its own team rooms; any other session has one lobby
  // (a roster marked by hand names no room).
  const rooms = new Set(ctx.m.sides.map((s) => `team:${s.team_id ?? ""}`));
  return snap.rows.filter((r) =>
    r.status === "possible"
      ? !isBracket(ctx.l.s) || rooms.has(r.room_key ?? "")
      : r.entrant_id !== null && mine.has(r.entrant_id),
  );
}

/** Who a screenshot name may be linked to: the match's entrants and its possible walk-ins. */
export async function peopleOf(deps: AppDeps, ctx: MatchCtx, who: AsPerson): Promise<Set<string>> {
  const mine = new Set(ctx.m.sides.flatMap((s) => s.entrant_ids));
  const roster = (await rosterOf(deps, ctx, who)) ?? [];
  return new Set(
    [
      ...ctx.run.entrants.filter((e) => mine.has(e.id)).map((e) => e.user_id),
      ...roster.filter((r) => r.status === "possible").map((r) => r.person.user_id),
    ].filter((x): x is string => x !== null),
  );
}

export async function sheetOf(
  deps: AppDeps,
  c: SqlClient,
  ctx: MatchCtx,
  who: AsPerson,
  decisions: Decisions,
): Promise<{ sheet: Sheet; screens: ScreenRow[] }> {
  const screens = await screensOf(c, ctx.matchId);
  const { rows } = await c.query(
    `SELECT name_key, user_id FROM tournament_game_names WHERE game_key = $1`,
    [gameKey(ctx.l)],
  );
  const sheet = buildSheet({
    kind: ctx.kind,
    sides: ctx.m.sides,
    entrants: ctx.run.entrants,
    registered: new Set(ctx.l.registrations.map((r) => r.user_id)),
    roster: await rosterOf(deps, ctx, who),
    screens: screens.map((s): Screen => ({
      id: s.id,
      source: s.source,
      state: s.state,
      read: s.read,
      created_at: new Date(s.created_at),
      uploaded_by_name: s.uploaded_by_name,
    })),
    names: new Map(
      (rows as { name_key: string; user_id: string }[]).map((r) => [r.name_key, r.user_id]),
    ),
    decisions,
  });
  return { sheet, screens };
}

export const screenView = (s: ScreenRow, merged: string[] = [], leader: string | null = null) => ({
  id: s.id,
  match_id: s.match_id,
  source: s.source,
  state: s.state,
  uploaded_by: { user_id: s.uploaded_by_user_id, name: s.uploaded_by_name },
  created_at: new Date(s.created_at).toISOString(),
  read: s.read,
  read_at: s.read_at === null ? null : new Date(s.read_at).toISOString(),
  merged: merged.includes(s.id),
  leads: s.id === leader,
  url: `/api/tournament/score-screens/${s.id}/image`,
});

/** Each row's points as the sheet stands: its place through the table, or a no-show, plus awards. */
export function draftPoints(ctx: MatchCtx, sheet: Sheet, decisions: Decisions) {
  const table = ctx.l.t.settings.points;
  const wins = seriesWins(ctx.m.sides, decisions.games);
  const places = roundPlaces(ctx.m.sides, decisions.games, ctx.l.s.settings.solo_scoring);
  const bracket = isBracket(ctx.l.s);
  return sheet.rows.flatMap((r) => {
    if (r.status !== "played" && r.status !== "no_show") return [];
    // A solo walk-in is placed by their own row; everyone else by their side.
    const key = r.side_id ?? r.key;
    // A bracket's places come with its end (the core's bands): until then, took part.
    const place =
      r.status === "no_show" || bracket
        ? null
        : placeIn(ctx.kind, key, { order: sheet.order, wins, places });
    const base =
      r.status === "no_show"
        ? table.no_show
        : pointsOf({ ranks: table.ranks, rest: table.rest, no_show: table.no_show }, place);
    const awards = decisions.awards.filter((a) => a.key === r.key);
    return [{ row: r, place, points: base + awards.reduce((n, a) => n + a.points, 0) }];
  });
}

/** The standings before and after this sheet, for its own people (the final does not count). */
async function previewOf(c: SqlClient, ctx: MatchCtx, drafts: ReturnType<typeof draftPoints>) {
  if (ctx.l.s.is_final) return [];
  const extra: ExtraEntry[] = drafts.flatMap((d) =>
    d.row.person?.user_id == null
      ? []
      : [
          {
            person: { ...d.row.person, user_id: d.row.person.user_id },
            points: d.points,
            place: d.place,
          },
        ],
  );
  const tid = ctx.l.s.tournament_id;
  const before = await standingsOf(c, tid, { without: ctx.l.s.id });
  const after = await standingsOf(c, tid, { without: ctx.l.s.id, extra });
  const mine = new Set(extra.map((e) => e.person.user_id));
  return after
    .filter((a) => mine.has(a.person.user_id ?? ""))
    .map((a) => {
      const b = before.find((x) => x.person.user_id === a.person.user_id);
      return {
        person: a.person,
        before: b === undefined ? null : { rank: b.rank, points: b.points },
        after: { rank: a.rank, points: a.points },
      };
    });
}

/** The scoring page's answer: the sheet, its screens, the decisions and the preview. */
export async function scoringView(
  deps: AppDeps,
  c: SqlClient,
  ctx: MatchCtx,
  who: AsPerson,
  decisions: Decisions,
  published: Published | null,
) {
  const { sheet, screens } = await sheetOf(deps, c, ctx, who, decisions);
  const drafts = draftPoints(ctx, sheet, decisions);
  const done = published !== null || ctx.m.state === "scored";
  return {
    session: { id: ctx.l.s.id, name: sessionName(ctx.l.s), status: ctx.l.s.status },
    match: {
      id: ctx.matchId,
      label: ctx.m.label,
      round: ctx.m.round,
      kind: ctx.kind,
      state: ctx.m.state,
      sides: ctx.m.sides.map((s) => ({ side_id: s.side_id, team_id: s.team_id, name: s.name })),
      winner: ctx.m.winner,
      best_of: ctx.l.s.settings.best_of,
    },
    rows: sheet.rows.map((r) => ({
      ...r,
      points: drafts.find((d) => d.row.key === r.key)?.points ?? null,
      awards: decisions.awards.filter((a) => a.key === r.key),
    })),
    open: sheet.open,
    order: sheet.order,
    order_from: sheet.order_from,
    games: decisions.games,
    wins: ctx.kind === "series" ? seriesWins(ctx.m.sides, decisions.games) : null,
    places:
      ctx.kind === "rounds"
        ? roundPlaces(ctx.m.sides, decisions.games, ctx.l.s.settings.solo_scoring)
        : null,
    warnings: sheet.warnings,
    suggestions: sheet.suggestions,
    screens: screens.map((s) => screenView(s, sheet.merged.used, sheet.merged.leader)),
    decisions,
    award_types: ctx.l.t.settings.award_types,
    preview: done ? [] : await previewOf(c, ctx, drafts),
    published: done,
    reader: { available: await readerAvailable(c, deps) },
  };
}
