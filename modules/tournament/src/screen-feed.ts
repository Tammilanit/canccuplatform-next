/**
 * The venue screen's read (#948; contracts/tournament.md, The screens' read): Screen calls
 * `GET /internal/tournament/screen` as a module whenever a `tournament.*` event moves and at
 * `changes_at`, and draws the hero's phase (screen-phase.ts) and the `bracket`, `leaderboard`,
 * `tournament_progress` and `finalist_cards` widgets from it, and the evening's stories
 * (show-feed.ts, #950). Everything here is event-wide and
 * public (names are visible in every tournament list, L7 B); lists are of objects, since a screen
 * template cannot draw a list of plain strings.
 */
import type { FastifyInstance } from "fastify";
import { withTenant } from "@lanstage/kit";
import type { SqlClient } from "@lanstage/kit";
import { LIVE_SLOT_MS, SLOT_MS, footageOn } from "./footage-feed.js";
import { installServiceIdentity } from "@lanstage/kit/fastify";
import type { AppDeps } from "./http.js";
import { cardView, playerCards } from "./player-card.js";
import { standingsOf } from "./points.js";
import { HYPE, changesAt, phaseUntil, pick, raceTime, sessionPhase } from "./screen-phase.js";
import type { Candidate } from "./screen-phase.js";
import { showFeed } from "./show-feed.js";
import { showOf } from "./show.js";
import { loadSession } from "./store.js";
import { timingOf } from "./timings.js";
import type { Loaded } from "./store.js";
import type { RunMatch, RunView } from "./types.js";
import { isBracket, sessionName, sessionView } from "./views.js";
import { alreadyIn, liveExtras, phaseSince, playerOf, raceRows } from "./screen-window.js";
import { sessionExtras, sessionOrder } from "./screen-window.js";
import type { Missing } from "./where-to-go.js";
import { matchParts } from "./screen-bracket.js";
import { finalOf, podiumOf, roundAt, roundsOf, scoreOf, scoringMatches } from "./screen-extras.js";
import { revealContent } from "./screen-reveal.js";
import { progressOf } from "./screen-progress.js";
import { aboutOf, countdownSessions, leaderboardOf, struckSessions } from "./screen-sessions.js";

const DAY = 24 * 3_600_000;
const named = (names: string[]) => names.map((name) => ({ name }));
/** The finalists' and the champion's slot photos (D9): only the winner's has one. */
const WINNER_SLOT = "winner";

function sessionRef(l: Loaded) {
  const v = sessionView(l);
  return {
    id: v.id,
    name: v.name,
    game: v.game,
    starts_at: v.starts_at,
    is_final: v.is_final,
    tournament: v.tournament,
  };
}

const entrantName = (run: RunView, id: string) =>
  run.entrants.find((e) => e.id === id)?.name ?? "Removed player";

function sides(run: RunView, m: RunMatch) {
  return m.sides.map((x) => {
    const names = x.entrant_ids.map((id) => entrantName(run, id));
    return { name: x.name, names, members: named(names) };
  });
}

function bracketMatch(run: RunView, m: RunMatch) {
  const winner = m.sides.find((x) => x.side_id === m.winner)?.name ?? null;
  const teams = sides(run, m).map((t, i) => ({ ...t, score: scoreOf(m, m.sides[i]?.side_id ?? "") })); // prettier-ignore
  return { label: m.label, ...matchParts(run, m.id), round: m.round, state: m.state, live: m.state === "playing", teams, winner }; // prettier-ignore
}

type Standings = Awaited<ReturnType<typeof standingsOf>>;

interface Season {
  standings: Standings;
  before: Standings;
  finalSize: number;
  finalists: ReturnType<typeof cardView>[];
  /** When the lead confirmed the finalists (the latest row), or null. */
  finalistsAt: Date | null;
  winnerPhoto: string | null;
}

async function seasonOf(c: SqlClient, l: Loaded): Promise<Season> {
  const id = l.s.tournament_id;
  const standings = await standingsOf(c, id);
  const confirmed = await c.query(
    `SELECT user_id, name, confirmed_at FROM tournament_finalists WHERE tournament_id = $1 ORDER BY position`,
    [id],
  );
  const people = confirmed.rows as { user_id: string | null; name: string; confirmed_at: Date }[];
  const finalistsAt = people.reduce<Date | null>(
    (a, p) => (a === null || p.confirmed_at > a ? p.confirmed_at : a),
    null,
  );
  const photo = await c.query(
    `SELECT id FROM tournament_photos WHERE tournament_id = $1 AND slot = $2`,
    [id, WINNER_SLOT],
  );
  const photoId = (photo.rows[0] as { id: string } | undefined)?.id;
  return {
    standings,
    before: await standingsOf(c, id, { withoutLast: true }),
    finalSize: l.t.settings.final_size,
    finalists: (await playerCards(c, id, people)).map((card) => cardView(card, null)),
    finalistsAt,
    winnerPhoto: photoId === undefined ? null : `/api/tournament/photos/${photoId}`,
  };
}

function lobbyContent(l: Loaded) {
  const roster = l.s.lobby_roster;
  return {
    room: l.s.rooms.lobby === undefined ? null : { name: l.s.rooms.lobby },
    present: named(roster?.present ?? []),
    missing: named(roster?.missing ?? []),
    waiting_count: roster === null ? null : roster.missing.length,
    roster_at: roster?.captured_at ?? null,
    registered: roster === null ? named(l.registrations.map((r) => r.name)) : [],
  };
}

/** Each member with their cup standing and voice (#1089, r2-04). */
function teamsContent(l: Loaded, run: RunView, season: Season) {
  const player = playerOf(l, season.standings);
  const who = (id: string) =>
    run.entrants.find((e) => e.id === id) ?? { user_id: null, discord_user_id: null, name: entrantName(run, id) }; // prettier-ignore
  return run.teams.map((t) => ({
    name: t.name,
    room: l.s.rooms[`team:${t.id}`] ?? null,
    members: t.members.map((m) => player(who(m.entrant_id))),
  }));
}

/** What the feed knows beyond one session: tonight's sessions, the final, the time. */
interface Around {
  tonight: Loaded[];
  final: Loaded | undefined;
  now: number;
}

const missingContent = (l: Loaded) =>
  (l.s.not_in_voice as Missing[]).map(({ name, team, room }) => ({ name, team, room }));

async function finalCards(c: SqlClient, l: Loaded, season: Season) {
  const results = (l.s.results ?? []) as {
    rank: number | null;
    name: string;
    user_ids?: string[];
  }[];
  const first = results.find((r) => r.rank === 1);
  if (first === undefined) return null;
  const [card] = await playerCards(c, l.s.tournament_id, [
    { user_id: first.user_ids?.[0] ?? null, name: first.name },
  ]);
  return card === undefined ? null : cardView(card, season.winnerPhoto);
}

/** The phase's own fields (contracts/tournament.md, The screens' read). */
async function phaseContent(c: SqlClient, x: Candidate, season: Season, around: Around) {
  const { l } = x;
  const run = l.s.run;
  switch (x.kind) {
    case "last_call": {
      const v = sessionView(l);
      const closes = l.s.registration_reopened_until ?? l.s.registration_closes_at;
      return {
        closes_at: new Date(closes).toISOString(),
        registered_count: v.registered_count,
        places: v.places,
        join_path: "/tournament/",
        ...alreadyIn(l),
        points: l.t.settings.points,
      };
    }
    case "lobby":
      return lobbyContent(l);
    case "teams":
      return {
        teams: run === null ? [] : teamsContent(l, run, season),
        not_in_voice: missingContent(l),
        first_match_at: run === null ? null : roundAt(l, run, 1),
      };
    case "called":
      return {
        matches: run === null ? [] : [{ label: l.matches[0]?.label ?? l.s.game_name, ...matchParts(run, l.matches[0]?.id), teams: teamsContent(l, run, season) }], // prettier-ignore
        not_in_voice: missingContent(l),
        starts_at: run === null ? null : roundAt(l, run, l.matches[0]?.round ?? 1),
      };
    case "live": {
      if (run === null) return {};
      const extras = liveExtras(l, season, around.tonight, around.final, around.now);
      if (isBracket(l.s)) {
        const round = Math.max(1, ...run.rounds.map((r) => r.number));
        const matches = run.matches.map((m) => bracketMatch(run, m));
        const [rounds, final] = [roundsOf(run), finalOf(l, run)];
        return { mode: "bracket", round, rounds, matches, final, not_in_voice: missingContent(l), ...extras }; // prettier-ignore
      }
      const m = run.matches[0];
      const lobby = l.s.rooms.lobby ?? null;
      return {
        mode: "match",
        match: m === undefined ? null : { label: m.label, sides: sides(run, m) },
        room: lobby,
        ...extras,
      };
    }
    case "scoring":
      return {
        match:
          x.match === undefined || run === null
            ? null
            : { label: x.match.label, sides: sides(run, x.match) },
        matches: run === null ? [] : scoringMatches(run, isBracket(l.s), x.match),
        // Standings so far with the cut (r2-07).
        standings: season.standings.length === 0 ? null : raceRows(season),
      };
    case "reveal": {
      const final = around.final?.s.tournament_id === l.s.tournament_id ? around.final.s : null;
      return revealContent(c, l, season.standings, final === null ? null : new Date(final.starts_at).toISOString()); // prettier-ignore
    }
    case "race":
      return raceRows(season);
    case "finalists":
      // Each card's dwell is the tournament's (#1184); one saved before it has the default.
      return { cards: season.finalists, card_seconds: timingOf(l.t.settings, "finalist_card_seconds") }; // prettier-ignore
    case "champion":
      return {
        card: await finalCards(c, l, season),
        photo_url: season.winnerPhoto,
        podium: podiumOf(l.s.results),
        // "16 played the cup" (#1184, r5-06): everyone with cup points.
        played: season.standings.length,
      };
  }
}

function bracketOf(l: Loaded | undefined) {
  const run = l?.s.run;
  if (l === undefined || run == null || run.matches.length === 0) return null;
  return {
    title: sessionName(l.s),
    session: { id: l.s.id, game_name: l.s.game_name, status: l.s.status },
    matches: run.matches.map((m) => bracketMatch(run, m)),
  };
}

const finalistsOf = (final: Loaded | undefined, season: Season | undefined) =>
  final === undefined || season === undefined || season.finalists.length === 0
    ? null
    : // The title's kind beside its English, which a screen says in its language (#1606).
      { title: "The finalists", title_kind: "finalists", final: sessionRef(final), cards: season.finalists }; // prettier-ignore

/** A tournament's final not yet played, the first by start; none without one. */
async function finalAhead(c: SqlClient, tournamentId: string): Promise<Loaded | undefined> {
  const { rows } = await c.query(
    `SELECT id FROM tournament_sessions WHERE tournament_id = $1 AND is_final AND status NOT IN ('finished', 'cancelled') ORDER BY starts_at, id LIMIT 1`,
    [tournamentId],
  );
  const id = (rows as { id: string }[])[0]?.id;
  return id === undefined ? undefined : ((await loadSession(c, id)) ?? undefined);
}

/**
 * Each of the event's tournaments on its own, for a box tied to one (#1495, D9): what the
 * defaults show of the most important one, from its own sessions of the window.
 */
async function tournamentsOf(
  c: SqlClient,
  sessions: Loaded[],
  final: Loaded | undefined,
  seasons: Map<string, Season>,
) {
  // prettier-ignore
  const { rows } = await c.query(`SELECT id, name FROM tournament_tournaments ORDER BY name, id`); // prettier-ignore
  const out = [];
  for (const { id, name } of rows as { id: string; name: string }[]) {
    const own = sessions.filter((l) => l.s.tournament_id === id);
    const { running, latest } = aboutOf(own);
    const ownFinal = final?.s.tournament_id === id ? final : undefined;
    // No session in the window: its standings as of its final ahead, as the race shows them.
    const away = own.length === 0 ? (ownFinal ?? (await finalAhead(c, id))) : undefined;
    if (away !== undefined && !seasons.has(id)) seasons.set(id, await seasonOf(c, away));
    const shown = running ?? latest ?? own[0] ?? away;
    out.push({
      id,
      name,
      leaderboard: await leaderboardOf(c, shown, seasons.get(id)?.standings),
      bracket: bracketOf(running ?? latest),
      progress: await progressOf(c, running ?? latest),
      finalists: finalistsOf(ownFinal, seasons.get(id)),
    });
  }
  return out;
}

const isoOrNull = (t: number | null) =>
  t === null || !Number.isFinite(t) ? null : new Date(t).toISOString();

export async function screenFeed(c: SqlClient, nowDate: Date) {
  const now = nowDate.getTime();
  const { rows } = await c.query(
    `SELECT id FROM tournament_sessions WHERE status <> 'cancelled' AND starts_at BETWEEN $1 AND $2 ORDER BY starts_at, id`,
    [new Date(now - DAY), new Date(now + DAY)],
  );
  const sessions: Loaded[] = [];
  for (const { id } of rows as { id: string }[]) {
    const l = await loadSession(c, id);
    if (l !== null) sessions.push(l);
  }
  // The final is looked up on its own: the race and the finalists play while it is days ahead,
  // past the day window the per-session phases need.
  const { rows: finals } = await c.query(
    `SELECT id FROM tournament_sessions WHERE is_final AND status NOT IN ('finished', 'cancelled') ORDER BY starts_at, id LIMIT 1`,
  );
  const finalId = (finals as { id: string }[])[0]?.id;
  const final =
    finalId === undefined
      ? undefined
      : (sessions.find((l) => l.s.id === finalId) ?? (await loadSession(c, finalId)) ?? undefined);
  const seasons = new Map<string, Season>();
  for (const l of final === undefined ? sessions : [...sessions, final])
    if (!seasons.has(l.s.tournament_id)) seasons.set(l.s.tournament_id, await seasonOf(c, l));
  const season = (l: Loaded) => seasons.get(l.s.tournament_id) as Season;
  const candidates = sessions.flatMap((l) => {
    const x = sessionPhase(l, now, season(l).finalists.length > 0);
    return x === null ? [] : [x];
  });
  // The race plays between sessions, for the tournament whose final is still ahead.
  if (final !== undefined && season(final).standings.length > 0 && raceTime(sessions, now))
    candidates.push({ kind: "race", l: final });
  const chosen = pick(candidates);
  const phase =
    chosen === null
      ? null
      : {
          kind: chosen.kind,
          hype: HYPE[chosen.kind],
          // The run's purpose decides the flows: these are a tournament session's, never a mini
          // tournament's (step 7 plan, The split).
          purpose: "tournament_session",
          session: {
            ...sessionRef(chosen.l),
            ...sessionExtras(chosen.l, await sessionOrder(c, chosen.l)),
          },
          // When the phase began (#1089): the hottest phases hold the whole zone for a minute.
          since: phaseSince(chosen.kind, chosen.l, chosen.match, season(chosen.l).finalistsAt),
          // When its own hold ends (#1184): the bar inside its full-screen view drains to it.
          until: isoOrNull(phaseUntil(chosen)),
          ...(await phaseContent(c, chosen, season(chosen.l), { tonight: sessions, final, now })),
        };
  const played = chosen?.kind === "live";
  const shots = await footageOn(c, phase === null ? "" : chosen?.kind === "scoring" || played ? chosen.l.s.id : null, nowDate, played ? LIVE_SLOT_MS : SLOT_MS); // prettier-ignore
  if (phase !== null && shots !== null) Object.assign(phase, { footage: shots.footage });
  if (phase !== null && played) Object.assign(phase, { footage_rotates: shots?.rotates === true });
  const { running, latest } = aboutOf(sessions);
  const shown = chosen?.l ?? running ?? latest ?? sessions[0];
  const board = shown === undefined ? undefined : season(shown);
  const next = [changesAt(sessions, now), shots?.next ?? null]
    .filter((t): t is number => t !== null)
    .reduce<number | null>((a, t) => (a === null || t < a ? t : a), null);
  const show =
    shown === undefined || board === undefined
      ? showOf({ rows: [], since: now, standings: [], before: [], momentPhoto: null })
      : await showFeed(c, shown.s.tournament_id, board.standings, now);
  return {
    phase,
    bracket: bracketOf(running ?? latest),
    leaderboard: await leaderboardOf(c, shown, board?.standings),
    progress: await progressOf(c, running ?? latest),
    finalists: finalistsOf(final, final === undefined ? undefined : season(final)),
    // Additive (#1495): a countdown's session, what was struck, and each tournament for a pin.
    sessions: countdownSessions(sessions),
    struck: await struckSessions(c, nowDate, DAY),
    tournaments: await tournamentsOf(c, sessions, final, seasons),
    // The evening's stories (#950): spotlights, stat highlights, rivalry, climber, recap, moments.
    ...show,
    footage_spotlight: phase === null ? (shots?.footage ?? null) : null,
    changes_at: next === null ? null : new Date(next).toISOString(),
  };
}

type Query = { Querystring: { tenant_id?: string } };

/** Module calls by the service name: the event in `tenant_id`, the kit's service identity. */
export function screenFeedRoutes(app: FastifyInstance, deps: AppDeps): void {
  void app.register((scope, _opts, done) => {
    installServiceIdentity(scope, deps.service, { prefix: "/internal/tournament/" });
    scope.get<Query>("/internal/tournament/screen", async (request, reply) => {
      const id = request.query.tenant_id ?? "";
      const ctx = id === "" ? null : await deps.tenants.byId(id);
      if (ctx === null)
        return reply.code(404).send({ error: { code: "not_found", message: "No such event." } });
      return withTenant(ctx.tenant_id, () => deps.db.tenant((c) => screenFeed(c, deps.now())));
    });
    done();
  });
}
