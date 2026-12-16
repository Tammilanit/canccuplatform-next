/**
 * The venue screen's hero during tournament time (#948; step 7 plan, The screens live around the
 * tournament; L3, L4, O15): which phase of which session owns it now, pure, so every rule is a
 * table of cases. The timeline drives it (the game master's buttons, the schedule's lobby and last
 * call); the holds and the lobby's limit below are the only clocks. Each phase names its hype (#787: building, live,
 * after); `quiet` has no phase, and the screen's own rotation plays then.
 */
import { DEFAULT_TIMINGS } from "./store.js";
import type { Loaded } from "./store.js";
import type { RunMatch } from "./types.js";
import { isBracket } from "./views.js";
import { roundOver } from "./screen-extras.js";
import { sequenceMs } from "./screen-reveal.js";

export type Kind =
  | "champion"
  | "reveal"
  | "scoring"
  | "live"
  | "called"
  | "teams"
  | "lobby"
  | "finalists"
  | "last_call"
  | "race";

/** Highest first: a session's result outranks another's lobby (when sessions overlap). */
const ORDER: Kind[] = [
  "champion",
  "reveal",
  "scoring",
  "live",
  "called",
  "teams",
  "lobby",
  "finalists",
  "last_call",
  "race",
];

export const HYPE: Record<Kind, "building" | "live" | "after"> = {
  champion: "after",
  reveal: "after",
  scoring: "live",
  live: "live",
  called: "live",
  teams: "live",
  lobby: "live",
  finalists: "building",
  last_call: "building",
  race: "building",
};

const MINUTE = 60_000;
/** The results, the awards and the standings' moves stay up this long after Score ready. */
export const REVEAL_HOLD_MS = 5 * MINUTE;
/**
 * The champion's moment after the final's Score ready and the finalist intro's lead before the
 * final: each tournament's own settings (#1184), these defaults (#1183) for one saved before them.
 */
export const CHAMPION_HOLD_MS = DEFAULT_TIMINGS.champion_minutes * MINUTE;
export const FINALISTS_AHEAD_MS = DEFAULT_TIMINGS.finalist_intro_minutes * MINUTE;
const championMs = (l: Loaded) =>
  (l.t.settings.champion_minutes ?? DEFAULT_TIMINGS.champion_minutes) * MINUTE;
const introMs = (l: Loaded) =>
  (l.t.settings.finalist_intro_minutes ?? DEFAULT_TIMINGS.finalist_intro_minutes) * MINUTE;
/** The race to the final plays between sessions: this close to one's start or end. */
export const RACE_WINDOW_MS = 90 * MINUTE;
/**
 * The lobby holds the hero until this long after the start while teams are not made (#1068):
 * a session nobody runs, or a forgotten one, would otherwise keep "Lobby open" up all evening.
 */
export const LOBBY_HOLD_MS = 10 * MINUTE;

export interface Candidate {
  kind: Kind;
  l: Loaded;
  /** The match a scoring or reveal phase is about, a bracket's own. */
  match?: RunMatch;
}

const ms = (d: Date | string | null | undefined) => (d == null ? NaN : new Date(d).getTime());
const done = (l: Loaded, step: string) =>
  l.s.run?.steps.some((s) => s.step === step && s.state === "done") === true;
const lobbyOpen = (l: Loaded) => l.s.lobby_opened_at !== null || l.s.rooms.lobby !== undefined;
/** A "can't make it" row is not a sign-up: a lobby nobody is coming to has nothing to show. */
const signedUp = (l: Loaded) => l.registrations.some((r) => r.state === "registered");

/** One session's phase now, or none; `finalistsReady`: its tournament confirmed the finalists. */
export function sessionPhase(l: Loaded, now: number, finalistsReady: boolean): Candidate | null {
  const { s } = l;
  const run = s.run;
  if (s.status === "cancelled") return null;
  if (s.status === "finished") {
    const ended = ms((s.reveal as { at?: string } | null)?.at);
    // A final's champion takes the reveal's place and ends its phases: no reveal after a champion
    // hold shorter than the reveal's, which would run the flow backwards.
    if (s.is_final) return now - ended < championMs(l) ? { kind: "champion", l } : null;
    return now - ended < REVEAL_HOLD_MS ? { kind: "reveal", l } : null;
  }
  if (run?.state === "locked") {
    // A bracket match's reveal shows between its rounds, over the bracket.
    const revealed = ms((s.reveal as { at?: string } | null)?.at);
    // Only for its run of frames (#1090, q3 B): then the bracket is back.
    if (isBracket(s) && now - revealed < sequenceMs(l)) return { kind: "reveal", l };
    const scoring = run.matches.find((m) => m.state === "scoring");
    // A bracket's round shows as scoring once none of its matches is still played (the plan's
    // "Match over"); until then the bracket stays live.
    if (scoring !== undefined && (!isBracket(s) || roundOver(run)))
      return { kind: "scoring", l, match: scoring };
    return { kind: "live", l };
  }
  if (done(l, "announce")) return { kind: "called", l };
  if (done(l, "make_teams")) return { kind: "teams", l };
  // The final's lobby opens before the intro's window (lobby_minutes 15 by default), so the intro
  // outranks it until the start; a lobby that is not open leaves the intro up after the start too.
  // 0 minutes: no intro (r5-08b).
  const introTime = introMs(l) > 0 && ms(s.starts_at) - now <= introMs(l);
  if (s.is_final && finalistsReady && introTime && (now < ms(s.starts_at) || !lobbyOpen(l)))
    return { kind: "finalists", l };
  // Past its limit, or with nobody signed up, an open lobby has no phase at all: the screen's own
  // rotation plays, not the finalists' or the last call's (#1068).
  if (lobbyOpen(l))
    return signedUp(l) && now < ms(s.starts_at) + LOBBY_HOLD_MS ? { kind: "lobby", l } : null;
  if (s.status === "registration_open" && s.last_call_at !== null) return { kind: "last_call", l };
  return null;
}

/** Whether the race to the final plays: a session of the tournament is near, before or after. */
export function raceTime(sessions: Loaded[], now: number): boolean {
  return sessions.some((l) => {
    if (l.s.is_final || l.s.status === "cancelled") return false;
    const start = ms(l.s.starts_at);
    const end = l.s.status === "finished" ? ms((l.s.reveal as { at?: string } | null)?.at) : NaN;
    return Math.abs(start - now) <= RACE_WINDOW_MS || now - end <= RACE_WINDOW_MS;
  });
}

/** The phase that owns the hero: the highest kind, then the session that starts first. */
export function pick(candidates: Candidate[]): Candidate | null {
  const rank = (c: Candidate) => ORDER.indexOf(c.kind);
  return (
    [...candidates].sort(
      (a, b) => rank(a) - rank(b) || ms(a.l.s.starts_at) - ms(b.l.s.starts_at),
    )[0] ?? null
  );
}

/**
 * When the answer next changes by the clock alone (the holds, the start, the lobby's limit, the
 * finalists' and the race's windows), so the screen reads again then; every other change comes with an event.
 */
export function changesAt(sessions: Loaded[], now: number): number | null {
  const times: number[] = [];
  for (const l of sessions) {
    const s = l.s;
    const revealed = ms((s.reveal as { at?: string } | null)?.at);
    if (Number.isFinite(revealed))
      times.push(revealed + REVEAL_HOLD_MS, revealed + championMs(l), revealed + RACE_WINDOW_MS);
    if (Number.isFinite(revealed) && isBracket(s)) times.push(revealed + sequenceMs(l));
    const start = ms(s.starts_at);
    // The start: the finalist intro hands over to the final's open lobby then.
    times.push(
      start - introMs(l),
      start,
      start - RACE_WINDOW_MS,
      start + LOBBY_HOLD_MS,
      start + RACE_WINDOW_MS,
    );
  }
  const ahead = times.filter((t) => t > now);
  return ahead.length === 0 ? null : Math.min(...ahead);
}

/**
 * When the phase's own hold ends, for the bar that drains inside its full-screen view (#1184,
 * decision 3): the champion's and the reveal's holds, the finalist intro at the final's start, the
 * last call at sign-up's close; null for a phase the timeline ends.
 */
export function phaseUntil(c: Candidate): number | null {
  const { s } = c.l;
  const revealed = ms((s.reveal as { at?: string } | null)?.at);
  if (c.kind === "champion") return revealed + championMs(c.l);
  if (c.kind === "reveal" && !isBracket(s)) return revealed + REVEAL_HOLD_MS;
  if (c.kind === "finalists") return ms(s.starts_at);
  if (c.kind === "last_call") return ms(s.registration_reopened_until ?? s.registration_closes_at);
  return null;
}
