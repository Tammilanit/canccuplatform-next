/**
 * The hub's Play tab reads (D10, #948; contracts/tournament.md, My matches and the summary): the
 * caller's own matches with their team, their room and who they play, and the For you summary
 * with the urgent "where to go". A match is urgent from its call (Announce, or Lock where there is
 * none) until it is scored: the player should be in its room now.
 */
import type { FastifyInstance } from "fastify";
import type { SqlClient } from "@lanstage/kit";
import { member } from "./http.js";
import type { AppDeps } from "./http.js";
import { loadSession } from "./store.js";
import type { Loaded } from "./store.js";
import type { RunMatch, RunView } from "./types.js";
import { languageOf, translator } from "./pages/messages.js";
import type { Translate } from "./pages/messages.js";
import { matchParts } from "./screen-bracket.js";
import { timingOf } from "./timings.js";
import { isBracket, sessionName, singleMatchId } from "./views.js";

const MINUTE = 60_000;
const ahead = (l: Loaded) => l.s.status !== "finished" && l.s.status !== "cancelled";
const done = (l: Loaded, step: string) =>
  l.s.run?.steps.some((s) => s.step === step && s.state === "done") === true;

/** The caller's latest match of a run: the one still to play first, else the last one played. */
function myMatch(run: RunView, entrant: string): RunMatch | undefined {
  const mine = run.matches.filter((m) => m.sides.some((x) => x.entrant_ids.includes(entrant)));
  return mine.find((m) => m.state !== "scored") ?? mine.at(-1);
}

function stateOf(l: Loaded, m: RunMatch | undefined, calledAt: Date | null) {
  if (m !== undefined) {
    if (m.state === "waiting" && calledAt !== null) return "called";
    return m.state === "scored" ? "done" : m.state;
  }
  return calledAt !== null || done(l, "announce") ? "called" : "waiting";
}

/** One session's card, or null while nothing is known yet (no team, no room, no match). */
function itemOf(l: Loaded, userId: string) {
  const run = l.s.run;
  const entrant = run?.entrants.find((e) => e.user_id === userId);
  if (run == null || entrant === undefined || !ahead(l)) return null;
  // The team maker's teams are the crew's draft until Make teams confirms them.
  const confirmed = done(l, "make_teams") || run.state !== "setup";
  const team = confirmed
    ? run.teams.find((t) => t.members.some((x) => x.entrant_id === entrant.id))
    : undefined;
  const m = myMatch(run, entrant.id);
  const lobby = l.s.rooms.lobby;
  if (team === undefined && m === undefined && lobby === undefined) return null;
  const nameOf = (id: string) => run.entrants.find((e) => e.id === id)?.name ?? "Removed player";
  const matchId = m === undefined || !isBracket(l.s) ? singleMatchId(l.s.id) : m.id;
  const row = l.matches.find((x) => x.id === matchId);
  const state = stateOf(l, m, row?.called_at ?? null);
  const room = team === undefined ? lobby : (l.s.rooms[`team:${team.id}`] ?? lobby);
  const opponents =
    m !== undefined
      ? m.sides.filter((x) => !x.entrant_ids.includes(entrant.id)).map((x) => x.name)
      : (confirmed ? run.teams : []).filter((t) => t !== team).map((t) => t.name);
  return {
    session: {
      id: l.s.id,
      name: sessionName(l.s),
      starts_at: new Date(l.s.starts_at).toISOString(),
      status: l.s.status,
      game: { id: l.s.game_id, name: l.s.game_name },
      instructions_url: l.s.instructions_url,
    },
    // The spot's parts beside the English label (#1657), which Play words in its reader's language.
    match: {
      id: matchId,
      label: m?.label ?? row?.label ?? l.s.game_name,
      ...matchParts(run, m?.id),
      round: m?.round ?? 1,
      state,
    },
    team:
      team === undefined
        ? null
        : {
            name: team.name,
            mates: team.members
              .filter((x) => x.entrant_id !== entrant.id)
              .map((x) => ({ name: nameOf(x.entrant_id) })),
          },
    room: room === undefined ? null : { name: room },
    opponents: opponents.map((name) => ({ name })),
    urgent: state === "called" || state === "playing",
  };
}

async function upcoming(c: SqlClient): Promise<Loaded[]> {
  const { rows } = await c.query(
    `SELECT id FROM tournament_sessions WHERE status NOT IN ('finished', 'cancelled') ORDER BY starts_at, id LIMIT 200`,
  );
  const out: Loaded[] = [];
  for (const { id } of rows as { id: string }[]) {
    const l = await loadSession(c, id);
    if (l !== null) out.push(l);
  }
  return out;
}

export async function myMatches(c: SqlClient, userId: string) {
  return (await upcoming(c)).flatMap((l) => {
    const item = itemOf(l, userId);
    return item === null ? [] : [item];
  });
}

const PLAY = "/notify/play";

/**
 * The hub's For you cards (#1557, D18 B; contracts/README.md, Your own things): each session the
 * caller is signed up to, as its match once anything is known of it, at the session's start, in
 * the reader's language (#1604). Names (sessions, teams, rooms) are never translated.
 */
function cardOf(l: Loaded, userId: string, t: Translate) {
  const at = new Date(l.s.starts_at).toISOString();
  const item = itemOf(l, userId);
  // A played match (a player out of a bracket that still runs) is no longer to come: the
  // session's card stands in, so neither For you nor More's Play speaks of a match.
  if (item === null || item.match.state === "done")
    return { key: `session:${l.s.id}`, at, title: t("summary.signed_up"), text: sessionName(l.s), url: PLAY }; // prettier-ignore
  const against = item.opponents.map((o) => o.name).join(" & ");
  const who =
    against === ""
      ? item.session.name
      : t("summary.versus", { team: item.team?.name ?? t("summary.you"), opponents: against });
  return {
    key: `match:${item.match.id}`,
    at,
    title: t(item.urgent ? "summary.called" : "summary.match"),
    text: [who, item.room?.name].filter(Boolean).join(" · "),
    url: PLAY,
  };
}

export async function mySummary(c: SqlClient, userId: string, now: Date, t: Translate) {
  const all = await upcoming(c);
  const mine = all.filter((l) => l.registrations.some((r) => r.user_id === userId));
  const open = all.filter(
    (l) => l.s.status === "registration_open" && !mine.includes(l) && !l.s.is_final,
  );
  const urgent = mine.map((l) => itemOf(l, userId)).find((x) => x?.urgent === true);
  const first = mine[0];
  const closes = (l: Loaded) =>
    new Date(l.s.registration_reopened_until ?? l.s.registration_closes_at).getTime();
  return {
    next:
      first === undefined
        ? null
        : {
            session: {
              id: first.s.id,
              name: sessionName(first.s),
              starts_at: new Date(first.s.starts_at).toISOString(),
              status: first.s.status,
            },
          },
    where_to_go:
      urgent == null
        ? null
        : {
            session_id: urgent.session.id,
            session_name: urgent.session.name,
            match_label: urgent.match.label,
            round_side: urgent.match.round_side,
            round_place: urgent.match.round_place,
            match_number: urgent.match.match_number,
            team: urgent.team?.name ?? null,
            room: urgent.room?.name ?? null,
          },
    registered_count: mine.length,
    cards: mine.slice(0, 3).map((l) => cardOf(l, userId, t)),
    open_count: open.length,
    // A close already passed is not soon: the status follows only at the schedule's tick (#1253).
    closing_soon_count: open.filter(
      (l) =>
        closes(l) > now.getTime() &&
        (l.s.last_call_at !== null ||
          closes(l) - now.getTime() <= timingOf(l.t.settings, "last_call_minutes") * MINUTE),
    ).length,
  };
}

export function playRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get("/api/tournament/me/matches", async (request) => {
    const session = await member(deps, request, "/tournament/");
    return { matches: await deps.db.tenant((c) => myMatches(c, session.userId)) };
  });
  // In the language the hub asks for (`lang`, #1604), else the person's own, else the event's.
  app.get<{ Querystring: { lang?: string } }>("/api/tournament/me/summary", async (request) => {
    const session = await member(deps, request, "/tournament/");
    const t = translator(await languageOf(deps, request, request.query.lang));
    return deps.db.tenant((c) => mySummary(c, session.userId, deps.now(), t));
  });
}
