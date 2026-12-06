/**
 * The scoring sheet of one match, without a database (design section 7; D21, D26–D28, U10): per
 * person the registration, the voice roster (the Lock snapshot) and the screenshots side by side.
 * Agreement fills in; what needs a person is marked and waits for the game master's decision,
 * never filled in silently. Identity is the user id, never a name (E13): a name on a screenshot
 * counts only through a link the crew made, a remembered in-game name, or a display name that
 * exactly one person of the match has.
 */
import type { Person, RunEntrant } from "./types.js";

export interface ReadPlayer {
  name: string;
  team: string | null;
  place: number | null;
  stats: Record<string, number>;
  /** The reader could not make the name or the row out clearly. */
  unsure: boolean;
}

export interface ReadTeam {
  name: string;
  score: number | null;
  place: number | null;
}

/** What the reader drafted from one score screen. */
export interface ScreenRead {
  players: ReadPlayer[];
  teams: ReadTeam[];
}

export interface Screen {
  id: string;
  source: "crew" | "player";
  /** A player's upload is a draft until the game master adds it to the merge (D26 B). */
  state: "draft" | "saved" | "discarded";
  read: ScreenRead | null;
  created_at: Date;
  uploaded_by_name: string;
}

export interface RosterRow {
  entrant_id: string | null;
  person: Person;
  status: "present" | "missing" | "possible";
  room_key: string | null;
  dwell_seconds: number | null;
}

export interface SheetSide {
  side_id: string;
  team_id: string | null;
  name: string;
  entrant_ids: string[];
}

export type RowStatus = "played" | "no_show" | "skip";

export interface RowDecision {
  status?: RowStatus;
  /** A possible row scored in a team game: the side they played for. */
  side_id?: string;
}

/** An award or extra points given on a row (D20, D28): `award_id` null for the crew's own. */
export interface AwardGiven {
  key: string;
  award_id: string | null;
  name: string;
  points: number;
  reason: string;
}

/** The game master's part of the sheet: only what a person decided. */
export interface Decisions {
  /** Sides (or a solo walk-in's row key) tapped 1st, 2nd, …; the rest took part. */
  placed: string[];
  /** A series' or solo rounds' games, each a finishing order of side ids, best first. */
  games: string[][];
  rows: Record<string, RowDecision>;
  /** A screenshot name (lower case) linked to a user id by the crew. */
  links: Record<string, string>;
  awards: AwardGiven[];
  /** The screenshot the crew chose to lead the merge (D27: the crew can override). */
  lead_screen: string | null;
}

export const emptyDecisions = (): Decisions => ({
  placed: [],
  games: [],
  rows: {},
  links: {},
  awards: [],
  lead_screen: null,
});

export type SheetKind = "placements" | "series" | "rounds";

export interface SheetInput {
  kind: SheetKind;
  sides: SheetSide[];
  entrants: RunEntrant[];
  /** The user ids signed up for the session. */
  registered: Set<string>;
  /** The match's voice roster, or null when none was taken (the bot down, E3). */
  roster: RosterRow[] | null;
  screens: Screen[];
  /** Remembered in-game names of this game: the name in lower case → user id. */
  names: Map<string, string>;
  decisions: Decisions;
}

export interface MergedPlayer extends ReadPlayer {
  screen_id: string;
  /** Two screenshots disagree on this player's place or team. */
  conflict: boolean;
}

export interface Merged {
  players: MergedPlayer[];
  teams: ReadTeam[];
  /** The screenshot that leads, then the others merged in, in that order. */
  used: string[];
  leader: string | null;
}

export type RowState =
  "agree" | "warning" | "possible" | "suspicious" | "crew_decides" | "no_show_suggested";

export interface SheetRow {
  key: string;
  person: Person | null;
  side_id: string | null;
  side_name: string;
  /** Null: that source is missing for the whole match (no roster, no screenshot read). */
  sources: { registered: boolean; voice: boolean | null; screenshot: boolean | null };
  screen_name: string | null;
  game_stats: Record<string, number>;
  state: RowState;
  note: string;
  status: RowStatus | null;
  open: boolean;
}

export interface Suggestion {
  kind: "mvp" | "most_deaths" | "dominating";
  name: string;
  grounds: string;
}

export interface Sheet {
  rows: SheetRow[];
  open: number;
  /** The finishing order as it stands: the crew's taps, else the read's. */
  order: string[];
  order_from: "crew" | "read" | "none";
  warnings: ("no_roster" | "no_screenshot")[];
  merged: Merged;
  suggestions: Suggestion[];
}

const lower = (s: string) => s.trim().toLowerCase();

/**
 * D27: the saved screenshots' reads as one. The crew's chosen one leads, else the most complete
 * (most players), then the latest by time (E13: never by the text of a date). The others add the
 * players the leader lacks; a place or team they disagree on marks the player.
 */
export function mergeReads(screens: Screen[], lead: string | null): Merged {
  const counted = screens.filter((s) => s.state === "saved" && s.read !== null);
  counted.sort(
    (a, b) =>
      Number(b.id === lead) - Number(a.id === lead) ||
      (b.read?.players.length ?? 0) - (a.read?.players.length ?? 0) ||
      b.created_at.getTime() - a.created_at.getTime(),
  );
  const players: MergedPlayer[] = [];
  const byName = new Map<string, MergedPlayer>();
  for (const s of counted) {
    for (const p of s.read?.players ?? []) {
      const had = byName.get(lower(p.name));
      if (had === undefined) {
        const m = { ...p, screen_id: s.id, conflict: false };
        players.push(m);
        byName.set(lower(p.name), m);
        continue;
      }
      const differs = (a: unknown, b: unknown) => a !== null && b !== null && a !== b;
      if (differs(had.place, p.place) || differs(had.team, p.team)) had.conflict = true;
    }
  }
  const teams = counted.find((s) => (s.read?.teams.length ?? 0) > 0)?.read?.teams ?? [];
  return { players, teams, used: counted.map((s) => s.id), leader: counted[0]?.id ?? null };
}

/** The one person a screenshot name stands for, or null when it is not clear who. */
function whoIs(name: string, input: SheetInput, people: Person[]): string | null {
  const known = input.decisions.links[lower(name)] ?? input.names.get(lower(name));
  if (known !== undefined) return people.some((p) => p.user_id === known) ? known : null;
  const same = people.filter((p) => p.user_id !== null && lower(p.name) === lower(name));
  return same.length === 1 ? (same[0]?.user_id ?? null) : null;
}

function entrantState(
  voice: boolean | null,
  shot: boolean | null,
): { state: RowState; note: string } {
  if (shot === true) {
    if (voice === true) return { state: "agree", note: "All three agree" };
    if (voice === false) return { state: "warning", note: "Not in voice, but in the screenshot" };
    return { state: "warning", note: "In the screenshot; no voice roster" };
  }
  if (shot === null) {
    if (voice === true) return { state: "warning", note: "In voice; no screenshot yet" };
    if (voice === null)
      return { state: "warning", note: "Registered; no roster and no screenshot" };
    return { state: "crew_decides", note: "Not in the lobby; no screenshot yet" };
  }
  if (voice === false)
    return { state: "no_show_suggested", note: "Not in the lobby, not in the screenshots" };
  if (voice === true) return { state: "crew_decides", note: "In voice, not in the screenshot" };
  return { state: "crew_decides", note: "Not in the screenshot; no voice roster" };
}

const possibleKey = (p: Person) => `p:${p.user_id ?? p.discord_user_id ?? lower(p.name)}`;

function readOrder(input: SheetInput, merged: Merged, rows: SheetRow[]): string[] {
  const sideByName = new Map(input.sides.map((s) => [lower(s.name), s.side_id]));
  const teams = merged.teams
    .filter((t) => t.place !== null && sideByName.has(lower(t.name)))
    .sort((a, b) => (a.place ?? 0) - (b.place ?? 0));
  if (teams.length > 0) return teams.map((t) => sideByName.get(lower(t.name)) as string);
  // Solo: each side is one person, placed by their own place in the read.
  if (!input.sides.every((s) => s.entrant_ids.length === 1)) return [];
  const placed = rows
    .filter((r) => r.side_id !== null && r.screen_name !== null)
    .map((r) => ({
      side: r.side_id as string,
      place: merged.players.find((p) => lower(p.name) === lower(r.screen_name as string))?.place,
    }))
    .filter((x): x is { side: string; place: number } => typeof x.place === "number");
  return placed.sort((a, b) => a.place - b.place).map((x) => x.side);
}

export function buildSheet(input: SheetInput): Sheet {
  const merged = mergeReads(input.screens, input.decisions.lead_screen);
  const hasShot = merged.used.length > 0;
  const hasRoster = input.roster !== null;
  const entrants = new Map(input.entrants.map((e) => [e.id, e]));
  const possibles = (input.roster ?? []).filter((r) => r.status === "possible");
  const people: Person[] = [
    ...input.sides.flatMap((s) => s.entrant_ids.flatMap((id) => entrants.get(id) ?? [])),
    ...possibles.map((r) => r.person),
  ];
  // Each person takes the first screenshot name that is theirs; a second name stays unlinked.
  const shotOf = new Map<string, MergedPlayer>();
  const unmatched: MergedPlayer[] = [];
  for (const p of merged.players) {
    const id = whoIs(p.name, input, people);
    if (id === null || shotOf.has(id)) unmatched.push(p);
    else shotOf.set(id, p);
  }
  const otherTeam = (side: SheetSide, p: MergedPlayer | undefined) =>
    p?.team != null &&
    lower(p.team) !== lower(side.name) &&
    input.sides.some((s) => lower(s.name) === lower(p.team as string));

  const decided = (key: string, fallback: RowStatus | null) => {
    const status = input.decisions.rows[key]?.status ?? fallback;
    return { status, open: status === null };
  };
  const rows: SheetRow[] = [];
  for (const side of input.sides) {
    for (const id of side.entrant_ids) {
      const e = entrants.get(id);
      if (e === undefined) continue;
      const shot = e.user_id === null ? undefined : shotOf.get(e.user_id);
      const rosterRow = input.roster?.find((r) => r.entrant_id === id);
      const voice = hasRoster ? rosterRow?.status === "present" : null;
      let { state, note } = entrantState(voice, hasShot ? shot !== undefined : null);
      if (shot?.unsure === true)
        [state, note] = ["suspicious", "The reader is not sure of this name"];
      else if (shot?.conflict === true) [state, note] = ["suspicious", "The screenshots disagree"];
      else if (otherTeam(side, shot))
        [state, note] = ["suspicious", "The screenshot shows them on the other team"];
      const key = `e:${id}`;
      rows.push({
        key,
        person: { user_id: e.user_id, discord_user_id: e.discord_user_id, name: e.name },
        side_id: side.side_id,
        side_name: side.name,
        sources: {
          registered: e.user_id !== null && input.registered.has(e.user_id),
          voice,
          screenshot: hasShot ? shot !== undefined : null,
        },
        screen_name: shot?.name ?? null,
        game_stats: shot?.stats ?? {},
        state,
        note,
        ...decided(key, state === "agree" || state === "warning" ? "played" : null),
      });
    }
  }
  for (const r of possibles) {
    const key = possibleKey(r.person);
    const shot = r.person.user_id === null ? undefined : shotOf.get(r.person.user_id);
    const sideId = input.decisions.rows[key]?.side_id ?? null;
    rows.push({
      key,
      person: r.person,
      side_id: sideId,
      side_name: input.sides.find((s) => s.side_id === sideId)?.name ?? "",
      sources: { registered: false, voice: true, screenshot: hasShot ? shot !== undefined : null },
      screen_name: shot?.name ?? null,
      game_stats: shot?.stats ?? {},
      state: "possible",
      note: "Possible: in the lobby, not registered",
      ...decided(key, null),
    });
  }
  for (const p of unmatched) {
    const key = `s:${lower(p.name)}`;
    rows.push({
      key,
      person: null,
      side_id: null,
      side_name: "",
      sources: { registered: false, voice: null, screenshot: true },
      screen_name: p.name,
      game_stats: p.stats,
      state: "suspicious",
      note: "A name on the screenshot nobody is linked to",
      ...decided(key, null),
    });
  }
  const tapped = input.decisions.placed;
  const fromRead = tapped.length > 0 ? [] : readOrder(input, merged, rows);
  return {
    rows,
    open: rows.filter((r) => r.open).length,
    order: tapped.length > 0 ? tapped : fromRead,
    order_from: tapped.length > 0 ? "crew" : fromRead.length > 0 ? "read" : "none",
    warnings: [
      ...(hasRoster ? [] : ["no_roster" as const]),
      ...(hasShot ? [] : ["no_screenshot" as const]),
    ],
    merged,
    suggestions: suggestionsOf(merged),
  };
}

/** The one player with the most of a stat, or null on a tie or without the stat. */
function most(players: MergedPlayer[], stat: string): MergedPlayer | null {
  const withIt = players.filter((p) => typeof p.stats[stat] === "number");
  const top = Math.max(...withIt.map((p) => p.stats[stat] as number));
  const tops = withIt.filter((p) => p.stats[stat] === top);
  return tops.length === 1 && top > 0 ? (tops[0] as MergedPlayer) : null;
}

/**
 * D28: the AI's MVP and fun stats from the merged read, each with the stat as its grounds. The
 * crew confirms any of them as an award; nothing here is given by itself.
 */
export function suggestionsOf(merged: Merged): Suggestion[] {
  const out: Suggestion[] = [];
  const killer = most(merged.players, "kills");
  const scorer = killer === null ? most(merged.players, "score") : null;
  if (killer !== null)
    out.push({
      kind: "mvp",
      name: killer.name,
      grounds: `${String(killer.stats.kills)} kills, the most in the match`,
    });
  else if (scorer !== null)
    out.push({
      kind: "mvp",
      name: scorer.name,
      grounds: `${String(scorer.stats.score)} points, the most in the match`,
    });
  const dier = most(merged.players, "deaths");
  if (dier !== null)
    out.push({
      kind: "most_deaths",
      name: dier.name,
      grounds: `${String(dier.stats.deaths)} deaths`,
    });
  const scored = merged.teams
    .filter((t): t is ReadTeam & { score: number } => typeof t.score === "number")
    .sort((a, b) => b.score - a.score);
  const [first, second] = scored;
  // A clear win: the mockup's 13 to 9 counts, a 13 to 12 does not.
  if (
    first !== undefined &&
    second !== undefined &&
    first.score >= second.score * 1.4 &&
    first.score > second.score
  )
    out.push({
      kind: "dominating",
      name: first.name,
      grounds: `${String(first.score)} to ${String(second.score)}`,
    });
  return out;
}
