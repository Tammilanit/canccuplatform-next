/**
 * The tournament's boxes beyond its phase (#1495; contracts/screen.md, Widgets): a box tied to one
 * tournament (`props.tournament_id`, D9), the standings' quiet "corrected" (E7), heats' progress
 * with the final's time (D10), the countdown's session game and teams (L9), and a session
 * cancelled or postponed struck through for a minute (E8). The tournament's read gives the facts
 * with their times; Screen decides how long the hall sees each.
 */
import type { ZoneFacts } from "./facts.js";
import type { Props } from "./layouts.js";
import type { TourneyFeed } from "./tourney.js";
import { whenText } from "./tourney-window.js";
import type { AgendaItem } from "./widgets.js";
import { timeText, words } from "./words.js";
import type { Say } from "./words.js";

type Data = Record<string, unknown>;

/** The standings' "corrected" mark (drawing 11, panel 6). */
export const CORRECTED_MS = 60_000;
/** A cancelled or postponed session, struck through (drawing 11, panel 7). */
export const STRUCK_MS = 60_000;

/** The boxes a tournament pin ties (D9); the evening's stories follow the read's own tournament. */
type Part = "bracket" | "leaderboard" | "progress" | "finalists";

const list = (v: unknown): Data[] => (Array.isArray(v) ? (v as Data[]) : []);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const msOf = (v: unknown): number => (typeof v === "string" ? Date.parse(v) : NaN);

const clock = (iso: string, facts: ZoneFacts): string => timeText(new Date(iso), facts.timeZone, facts.lang); // prettier-ignore

/**
 * A box's part of the read: a box tied to a tournament its own entry's (null once the tournament
 * is gone, never another one's), else the read's, which follows the most important tournament.
 */
export function partOf(facts: ZoneFacts, props: Props, part: Part): Data | null {
  const feed = facts.tourney ?? null;
  const pin = str(props.tournament_id);
  if (pin === null) return (feed?.[part] as Data | null | undefined) ?? null;
  const own = list(feed?.tournaments).find((t) => t.id === pin);
  const p = (own?.[part] as Data | null | undefined) ?? null;
  // The tie in the view: one place at a time keeps it beside another tournament's (claims.ts).
  return p === null ? null : { ...p, tournament_id: pin };
}

const correctedUntil = (lb: Data | null): number => msOf(lb?.corrected_at) + CORRECTED_MS;

/**
 * The standings, "corrected" for a minute after a correction, quietly (no story, no sound), headed
 * with the cup's name in the screen's language (#1606); a read without the name keeps its title.
 */
export function standingsView(lb: Data | null, facts: ZoneFacts): Data | null {
  if (lb === null) return null;
  const cup = str(lb.cup);
  const rest: Data = { ...lb };
  if (cup !== null) rest.title = words(facts.lang)("tourney.standings.title", { cup });
  delete rest.corrected_at;
  return facts.now.getTime() < correctedUntil(lb) ? { ...rest, corrected: true } : rest;
}

/** The most heats drawn one step each (drawing 06); more fall back to the plain bar. */
export const HEAT_STEPS = 8;

const count = (v: unknown): number => (typeof v === "number" && v > 0 ? Math.floor(v) : 0);

/** One step per heat, in order: those played, then those live, then those to come. */
function heatSteps(p: Data): Data | null {
  const heats = count(p.heats);
  if (heats === 0 || heats > HEAT_STEPS) return null;
  const done = Math.min(heats, count(p.heats_done));
  const live = Math.min(heats - done, count(p.heats_live));
  const state = (i: number) => (i < done ? "done" : i < done + live ? "live" : "next");
  return { stepped: true, steps: Array.from({ length: heats }, (_, i) => ({ state: state(i) })) };
}

const num = (v: unknown): number | null => (typeof v === "number" ? v : null);

/**
 * The progress's `text` and heats' `line` in the screen's language, from the read's numbers
 * (#1606); a read without them keeps its own English texts.
 */
function progressWords(p: Data, say: Say): Data {
  if (p.mode === "heats") {
    const [heat, heats, done, live] = [num(p.heat), num(p.heats), num(p.heats_done), num(p.heats_live)]; // prettier-ignore
    if (heat === null || heats === null || done === null || live === null) return {};
    const line = live === 0 ? say("tourney.progress.heats_done", { done, heats }) : done === 0 ? say("tourney.progress.heat_live", { heat }) : say("tourney.progress.done_live", { done, heat }); // prettier-ignore
    return { text: say("tourney.progress.heat", { heat, heats }), line };
  }
  const [round, rounds, done, total] = [num(p.round), num(p.rounds), num(p.matches_done), num(p.matches_total)]; // prettier-ignore
  if (round === null || rounds === null || done === null || total === null) return {};
  return { text: say("tourney.progress.round", { round, rounds, done, total }) };
}

/** Round or heat progress with its stepped bar and, for heats, a step per heat and the final. */
export function progressView(p: Data | null, facts: ZoneFacts): Data | null {
  if (p === null) return null;
  const say = words(facts.lang);
  const done = typeof p.matches_done === "number" ? p.matches_done : 0;
  const total = typeof p.matches_total === "number" && p.matches_total > 0 ? p.matches_total : 1;
  const level = Math.max(0, Math.min(10, Math.round((10 * done) / total)));
  if (p.mode !== "heats") return { ...p, ...progressWords(p, say), level };
  const final = str(p.final_at);
  // The final is taken from all of the tournament's sessions, so it may be days ahead (#1514).
  return { ...p, ...progressWords(p, say), level, ...heatSteps(p), final_text: final === null ? null : say("tourney.final_at", { when: whenText(final, facts) }) }; // prettier-ignore
}

/**
 * The countdown's session (contracts/screen.md, The Pulse hero): its game with the cover (the
 * tournament's art or the catalogue's, readTourney), and its teams left, or for a solo session
 * its players. No session: no game.
 */
export function sessionFields(facts: ZoneFacts, item: AgendaItem): Data {
  const id = item.links?.tournament_session_id;
  const s = id === undefined ? undefined : list(facts.tourney?.sessions).find((x) => x.id === id);
  if (s === undefined) return { game: null };
  const g = (s.game ?? {}) as Data;
  const width = typeof g.cover_width === "number" ? { cover_width: g.cover_width } : {};
  const game = { id: g.id ?? null, name: g.name ?? "", cover_url: str(g.art_url), ...width };
  // The word after the count, one or many, in the screen's language (#1648).
  const say = words(facts.lang);
  const n = (v: unknown) => ({ n: typeof v === "number" ? v : 0 });
  return s.team_size === 1
    ? { game, players: s.players, players_word: say("countdown.players_n", n(s.players)) }
    : { game, teams_left: s.teams_left, teams_left_word: say("countdown.teams_left_n", n(s.teams_left)) }; // prettier-ignore
}

/** The sessions struck now, oldest change first. */
function struckNow(facts: ZoneFacts): Data[] {
  const now = facts.now.getTime();
  return list(facts.tourney?.struck).filter((x) => now < msOf(x.at) + STRUCK_MS);
}

/**
 * A countdown's struck line: its own item's session when that was struck in the last minute (a
 * delay of `following` strikes several at once), else the newest one that would have come by its
 * item's start. A postponed one says when it starts now.
 */
export function struckFor(facts: ZoneFacts, item: AgendaItem): { struck?: Data } {
  const by = Date.parse(item.starts_at);
  const now = struckNow(facts);
  const own = item.links?.tournament_session_id;
  const x = now.find((s) => own !== undefined && s.id === own) ?? now.filter((s) => msOf(s.was_starts_at) <= by).at(-1); // prettier-ignore
  if (x === undefined) return {};
  const starts = str(x.starts_at);
  const say = words(facts.lang);
  const text = x.state === "postponed" && starts !== null ? say("tourney.postponed", { time: clock(starts, facts) }) : say("tourney.cancelled"); // prettier-ignore
  return { struck: { label: x.name, state: x.state, state_text: text } };
}

/**
 * The read with only the struck sessions this zone's run of show could have shown (E8). The whole
 * agenda's read keeps a cancelled item, so a session whose item is crew-only or of another zone
 * goes; one the agenda read does not name stays, bounded by time alone (struckFor, struckRows).
 */
export function struckOfZone(
  feed: TourneyFeed | null,
  all: readonly AgendaItem[] | null,
  zoneKey: string,
): TourneyFeed | null {
  if (feed === null || all === null || feed.struck === undefined) return feed;
  const items = new Map(all.map((i) => [i.links?.tournament_session_id ?? "", i]));
  const shown = (x: Data): boolean => {
    const i = items.get(str(x.id) ?? "");
    return i === undefined || (i.visibility === "public" && (i.zone == null || i.zone === zoneKey));
  };
  return { ...feed, struck: feed.struck.filter(shown) };
}

/**
 * Now and next's rows of the sessions cancelled in the last minute, struck through (rail.css):
 * only one that would have been listed beside the zone's next rows, never one further ahead.
 */
export function struckRows(facts: ZoneFacts): Data[] {
  const by = Math.max(...(facts.agenda?.next ?? []).map((i) => Date.parse(i.starts_at)));
  return struckNow(facts)
    .filter((x) => x.state === "cancelled" && (by === -Infinity || msOf(x.was_starts_at) <= by))
    .map((x) => {
      const at = str(x.was_starts_at);
      return {
        id: x.id,
        name: x.name,
        state: "cancelled",
        starts_text: at === null ? null : clock(at, facts),
        ends_text: null,
        starts_at: at,
        ends_at: null,
        delay_minutes: 0,
        location: null,
        kind: "tournament",
      };
    });
}

/** When a mark or a strike ends: the zone is built again then. */
export function boxesChangeAt(facts: ZoneFacts): number | null {
  const feed = facts.tourney;
  const boards = [feed?.leaderboard ?? null, ...list(feed?.tournaments).map((t) => (t.leaderboard as Data | null | undefined) ?? null)]; // prettier-ignore
  const ends = [...boards.map(correctedUntil), ...struckNow(facts).map((x) => msOf(x.at) + STRUCK_MS)]; // prettier-ignore
  const ahead = ends.filter((t) => Number.isFinite(t) && t > facts.now.getTime());
  return ahead.length === 0 ? null : Math.min(...ahead);
}
