/**
 * The mini tourney on the screens (#1730; contracts/screen.md, Finals; contracts/finals.md, The
 * internal read): one pure function gives the state the tag beside the clock and the small box
 * both draw, from the bot's read and the time. It copies only what the hall may see, field by
 * field (names of teams and, for the champions, of their players), so no view-model built on it
 * can hold a lobby code, a Discord id, a link or a left-out name, whatever the read carries.
 *
 * The teams, rounds and names are data; THE FINALS' look sits on top in the player (finals.css),
 * so another game's mini tourney could use the same part.
 */

/** The bot's read (`GET /internal/bot/finals`), as far as Screen uses it. */
export interface FinalsRead {
  season: {
    /** The app's season id (the news cards name it: #1723). */
    id?: string;
    name: string;
    state: string;
    format: string;
    finished_at?: string | null;
    started_at?: string | null;
    capacity: number;
    signed_up: number;
  };
  teams: { id: string; name: string; players: string[] }[];
  rounds: FinalsRound[];
  live_round: number | null;
  champions: { id: string; name: string; players: string[] } | null;
  last_activity_at?: string | null;
  /** How many who signed up did not fit in the drawn teams, once started (#1729). */
  left_out?: number | null;
}

export interface FinalsRound {
  round: number;
  name: string;
  format?: string;
  matches: FinalsMatch[];
}

export interface FinalsMatch {
  id?: string;
  slot: number;
  game?: number;
  status: string;
  teams: string[];
  result: string[] | null;
  targets?: { place: number | "rest"; round: number; slot?: number | null }[];
  /** An open match being played: two of its teams in their voice rooms (#1731). */
  live?: boolean;
}

/** Gold: through. White: plays again, or plays now. Grey: out. */
export type TeamMark = "through" | "again" | "play" | "out";

export interface ModelTeam {
  /** The team's name, or its id when the app gave a bare number ("Team 3" is said by the view). */
  name: string;
  /** The app gave only a number: the view says "Team N". */
  bare: boolean;
  mark: TeamMark;
  /** Won this game (one match, decided). */
  won: boolean;
  /** A series' wins so far; absent outside a series. */
  wins?: number;
}

export interface ModelMatch {
  /** Its number across the season's rounds, a series counting once. */
  number: number;
  open: boolean;
  /** Open and being played, by the people in its teams' voice rooms (#1731). */
  live: boolean;
  series: boolean;
  teams: ModelTeam[];
}

export type RoundKind = "round" | "semi" | "final";

export interface FinalsModel {
  state: "signup" | "full" | "round" | "final" | "champions";
  season: string;
  /** Sign-up: how many signed up and the places; `left` is never negative. */
  places?: { signed_up: number; capacity: number; left: number };
  /** Being played: the round on now. */
  round?: { number: number; name: string; kind: RoundKind };
  /** The whole road: sign-up, then each round as the app names it. */
  road?: { name: string; kind: RoundKind | "signup"; step: "done" | "now" | "later" }[];
  matches?: ModelMatch[];
  /** Who is already through to a round that has no matches yet, by that round. */
  through?: { name: string; teams: ModelTeam[] }[];
  champions?: { team: ModelTeam; players: string[] };
}

/** A season being played leaves after this long without news (0037, plan 6c). */
export const QUIET_MS = 24 * 3600_000;
/** The champions stay in the small box this long after the season's end (plan 6c). */
export const CHAMPIONS_MS = 12 * 3600_000;

/**
 * Rounds other than the final played as a series, whose games share slot 1 (contracts/finals.md,
 * The internal read: "the final, `four`'s second round, `threeqc`'s first"). A round with two games
 * in one slot is a series too, whatever its format.
 */
const SERIES_ROUNDS: Readonly<Record<string, readonly number[]>> = { four: [2], threeqc: [1] };

const ms = (iso: string | null | undefined): number | null => {
  if (iso == null) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

export const lastRound = (r: FinalsRead): number => Math.max(0, ...r.rounds.map((x) => x.round));

export function kindOf(r: FinalsRead, round: FinalsRound): RoundKind {
  if (round.round === lastRound(r)) return "final";
  return /semi/i.test(round.name) ? "semi" : "round";
}

export function isSeries(r: FinalsRead, round: FinalsRound): boolean {
  if (round.round === lastRound(r)) return true;
  if (SERIES_ROUNDS[r.season.format]?.includes(round.round) === true) return true;
  const slots = round.matches.map((m) => m.slot);
  return new Set(slots).size < slots.length;
}

export function team(
  r: FinalsRead,
  id: string,
  mark: TeamMark,
  won = false,
  wins?: number,
  named?: string,
): ModelTeam {
  const name = r.teams.find((t) => t.id === id)?.name ?? named ?? id;
  const bare = /^\s*\d+\s*$/.test(name);
  return {
    name: bare ? name.trim() : name,
    bare,
    mark,
    won,
    ...(wins === undefined ? {} : { wins }),
  };
}

/**
 * Where a decided match sends each of its teams, by the match's targets and never by how many
 * teams its result lists: the furthest round is through (gold), a nearer one plays again
 * (white), no target is out (grey). No targets at all (an unknown format): the winner is through.
 */
export function markOf(m: FinalsMatch, id: string): TeamMark {
  const targets = m.targets ?? [];
  const result = m.result ?? [];
  if (targets.length === 0) return result[0] === id ? "through" : "play";
  const furthest = Math.max(...targets.map((t) => t.round));
  const at = result.indexOf(id);
  const placed = at < 0 ? undefined : targets.find((t) => t.place === at + 1);
  const to = placed ?? targets.find((t) => t.place === "rest");
  if (to === undefined) return "out";
  return to.round === furthest ? "through" : "again";
}

/** The teams a later round already holds: a decided series sends on exactly those. */
const laterTeams = (r: FinalsRead, after: number): Set<string> =>
  new Set(
    r.rounds.filter((x) => x.round > after).flatMap((x) => x.matches.flatMap((m) => m.teams)),
  );

function seriesMatch(
  r: FinalsRead,
  round: FinalsRound,
  games: FinalsMatch[],
  n: number,
): ModelMatch {
  const open = games.some((g) => g.status !== "done" || g.result === null);
  const ids = games[games.length - 1]?.teams ?? [];
  const wins = (id: string) => games.filter((g) => g.result?.[0] === id).length;
  // Decided once the app made a later round (or the season ended): before that nobody is gold.
  const decided = !open && (r.live_round === null ? r.season.state === "finished" : r.live_round > round.round); // prettier-ignore
  const on = laterTeams(r, round.round);
  const mark = (id: string): TeamMark => (!decided ? "play" : on.has(id) ? "through" : "out");
  const live = games.some((g) => g.live === true);
  return { number: n, open, live, series: true, teams: ids.map((id) => team(r, id, mark(id), false, wins(id))) }; // prettier-ignore
}

/** The round's matches in slot order, each numbered across the season (a series counts once). */
function matchesOf(r: FinalsRead, round: FinalsRound): ModelMatch[] {
  const before = r.rounds
    .filter((x) => x.round < round.round)
    .reduce((n, x) => n + new Set(x.matches.map((m) => m.slot)).size, 0);
  const slots = [...new Set(round.matches.map((m) => m.slot))].sort((a, b) => a - b);
  return slots.map((slot, i) => {
    const games = round.matches.filter((m) => m.slot === slot).sort((a, b) => (a.game ?? 0) - (b.game ?? 0)); // prettier-ignore
    if (isSeries(r, round)) return seriesMatch(r, round, games, before + i + 1);
    const m = games[0] as FinalsMatch;
    const open = m.status !== "done" || m.result === null;
    return {
      number: before + i + 1,
      open,
      live: open && m.live === true,
      series: false,
      teams: m.teams.map((id) => (open ? team(r, id, "play") : team(r, id, markOf(m, id), m.result?.[0] === id))), // prettier-ignore
    };
  });
}

/** Gold teams of decided matches up to `upTo` whose next round has no matches yet. */
function throughOf(r: FinalsRead, upTo: number): NonNullable<FinalsModel["through"]> {
  const waiting = new Map<number, string[]>();
  for (const round of r.rounds.filter((x) => x.round <= upTo && !isSeries(r, x))) {
    for (const m of round.matches) {
      if (m.status !== "done" || m.result === null) continue;
      for (const id of m.teams) {
        if (markOf(m, id) !== "through") continue;
        const at = m.result.indexOf(id);
        const to = (m.targets ?? []).find((t) => t.place === at + 1) ?? (m.targets ?? []).find((t) => t.place === "rest"); // prettier-ignore
        const next = r.rounds.find((x) => x.round === to?.round);
        if (next === undefined || next.matches.length > 0) continue;
        waiting.set(next.round, [...(waiting.get(next.round) ?? []), id]);
      }
    }
  }
  return [...waiting.entries()]
    .sort(([a], [b]) => a - b)
    .map(([n, ids]) => ({
      name: r.rounds.find((x) => x.round === n)?.name ?? "",
      teams: ids.map((id) => team(r, id, "through")),
    }));
}

function playing(r: FinalsRead): FinalsModel | null {
  const held = r.rounds.filter((x) => x.matches.length > 0);
  const now = r.rounds.find((x) => x.round === r.live_round) ?? held[held.length - 1];
  if (now === undefined) return null;
  const kind = kindOf(r, now);
  const road: NonNullable<FinalsModel["road"]> = [
    { name: "", kind: "signup", step: "done" },
    ...r.rounds.map((x) => ({
      name: x.name,
      kind: kindOf(r, x),
      step: x.round < now.round ? ("done" as const) : x.round === now.round ? ("now" as const) : ("later" as const), // prettier-ignore
    })),
  ];
  return {
    state: kind === "final" ? "final" : "round",
    season: r.season.name,
    round: { number: now.round, name: now.name, kind },
    road,
    matches: matchesOf(r, now),
    through: throughOf(r, now.round),
  };
}

/**
 * The 24 quiet hours count from the later of the last news and the season's start: the bot keeps
 * `last_activity_at` per event, not per season, so an earlier season's last result is older
 * than a season just started.
 */
function lastNews(r: FinalsRead): number | null {
  const news = ms(r.last_activity_at);
  const start = ms(r.season.started_at);
  if (news === null) return start;
  return start === null ? news : Math.max(news, start);
}

/**
 * What Finals shows at `nowMs`, or null for nothing: no read (off, cancelled in the bot, not
 * connected, gone quiet), a cancelled season, a season being played with no news for 24 hours
 * (back at any news), champions older than 12 hours. An open sign-up never goes by time.
 */
export function finalsModel(r: FinalsRead | null | undefined, nowMs: number): FinalsModel | null {
  if (r == null) return null;
  const s = r.season;
  if (s.state === "register") {
    const capacity = Math.max(0, s.capacity);
    const left = Math.max(0, capacity - s.signed_up);
    const full = capacity > 0 && s.signed_up >= capacity;
    return { state: full ? "full" : "signup", season: s.name, places: { signed_up: s.signed_up, capacity, left } }; // prettier-ignore
  }
  if (s.state === "active") {
    const last = lastNews(r);
    if (last !== null && nowMs - last >= QUIET_MS) return null;
    return playing(r);
  }
  if (s.state === "finished") {
    const end = ms(s.finished_at);
    if (r.champions === null || end === null || nowMs - end >= CHAMPIONS_MS) return null;
    const champ = r.champions;
    return { state: "champions", season: s.name, champions: { team: team(r, champ.id, "through", false, undefined, champ.name), players: [...champ.players] } }; // prettier-ignore
  }
  return null;
}

/** The next instant Finals changes by the clock alone: a quiet season leaves, the champions go. */
export function finalsChangeAt(r: FinalsRead | null | undefined, nowMs: number): number | null {
  if (r == null) return null;
  const at =
    r.season.state === "active"
      ? lastNews(r)
      : r.season.state === "finished"
        ? ms(r.season.finished_at)
        : null;
  if (at === null) return null;
  const when = at + (r.season.state === "active" ? QUIET_MS : CHAMPIONS_MS);
  return when > nowMs ? when : null;
}

/** The zone's Finals facts: the small box's and the tag's state, and the read the cards need (#1723). */
export function finalsFacts(
  read: FinalsRead | null,
  nowMs: number,
): { finals: FinalsModel | null; finalsRead: FinalsRead | null } {
  // prettier-ignore
  return { finals: finalsModel(read, nowMs), finalsRead: read };
}
