/**
 * Playing a session's matches (#1041): one action per match per tick (the shots, then the crew's
 * steps), so the screens show each phase and the module hears back from matches between them.
 * With `--crew me` the crew's work on the PO's own matches is left to the PO (`next` hands it to
 * the simulator once); the simulated players still send their shots.
 */
import type { RunMatch, RunView } from "../types.js";
import { bracketOf, notYet, press, settle, stepDone } from "./crew.js";
import {
  type Look,
  type Outcome,
  type StepCtx,
  memoOf,
  mustSession,
  runOf,
  scaled,
} from "./ctx.js";
import { uploadShot } from "./play.js";

interface MatchMemo {
  seen?: string;
  uploads?: string[];
  order?: string[];
  screens?: string[];
  scoring?: string;
  /** The readable shot is in; the extra unreadable one still has to go (play.ts). */
  unreadable_due?: boolean;
}

/** Shots a match gets: one, or one per solo round. */
const shotsOf = (s: Look): number =>
  s.mode === "solo_rounds" ? Math.max(1, s.settings.rounds) : 1;

/**
 * Is the match the PO's: one they play, or any of a run they did not sign up to where they score?
 * Without the second the simulator would score a session the PO stayed out of, and their scoring
 * step of it would count as done. S4 and a set-up's earlier sessions are the simulator's to score
 * (tiny.ts, setup.ts), so there a run without the PO has no match of theirs.
 */
export function isMine(x: StepCtx, run: RunView, m: RunMatch): boolean {
  const me = x.run.people.me?.user_id;
  if (me === undefined) return false;
  const mine = run.entrants.find((e) => e.user_id === me)?.id;
  if (mine === undefined) return x.run.scenario !== "S4" && x.hurry !== true;
  return m.sides.some((side) => side.entrant_ids.includes(mine));
}

/** Whether the crew's work on this match is the PO's (and nobody asked the simulator to do it). */
export const leftToMe = (x: StepCtx, run: RunView, m: RunMatch): boolean =>
  x.run.crew === "me" && !x.run.next_requested && isMine(x, run, m);

/**
 * The match's next action, if one is due: a bracket match's Announce and Start, the shots (the
 * first a minute in, then every 3 minutes for solo rounds), Start scoring a minute after the last,
 * then the scoring page and Score ready. Answers whether it did something.
 */
export async function advanceMatch(
  x: StepCtx,
  s: Look,
  run: RunView,
  m: RunMatch,
): Promise<boolean> {
  const memo = memoOf<Record<string, MatchMemo>>(x, "matches", {});
  const mm = (memo[m.id] ??= {});
  mm.seen ??= x.now.toISOString();
  const since = (iso: string) =>
    x.hurry === true ? Infinity : x.now.getTime() - new Date(iso).getTime();
  const crewMay = !leftToMe(x, run, m);
  const bracket = bracketOf(s);
  if (m.state === "waiting") {
    if (!bracket || !crewMay) return false;
    const step = stepDone(m.steps, "announce") ? "start" : "announce";
    await press(x, s, `matches/${m.id}/steps/${step}`, { match: m.id });
    return true;
  }
  if (m.state === "scored") return false;
  const uploads = mm.uploads ?? [];
  const wanted = shotsOf(s);
  if (mm.unreadable_due === true || uploads.length < wanted) {
    const due = scaled(x.run, 1 + 3 * uploads.length);
    if (mm.unreadable_due !== true && since(mm.seen) < due) return false;
    await uploadShot(x, s, run, m, mm);
    return true;
  }
  if (!crewMay) return false;
  const last = uploads.at(-1) ?? mm.seen;
  if (m.state === "playing") {
    if (since(last) < scaled(x.run, 1)) return false;
    await press(x, s, bracket ? `matches/${m.id}/steps/start_scoring` : "steps/start_scoring", {
      ...(bracket ? { match: m.id } : {}),
    });
    mm.scoring = x.now.toISOString();
    return true;
  }
  // S4's scoring phase: the sheet stays open for the hold before Score ready.
  const hold = typeof x.run.memo.hold_scoring === "number" ? x.run.memo.hold_scoring : 0;
  if (since(mm.scoring ?? last) < scaled(x.run, hold)) return false;
  try {
    await settle(x, s, m, mm.order ?? [], mm.screens ?? []);
  } catch (err) {
    if (notYet(err)) return false;
    throw err;
  }
  return true;
}

export interface PassOptions {
  /** Only round 1 (S2's opening), done when the simulator has nothing left in it. */
  firstRound?: boolean;
}

/**
 * One pass over the session's open matches (the earliest open round of a bracket). Done when the
 * run's matches are all scored with no round left to draw, or, for the first round, when what is
 * left of it is the PO's to do. Draws the next round when a bracket's round is over.
 */
export async function playPass(x: StepCtx, key: string, o: PassOptions = {}): Promise<Outcome> {
  const s = await mustSession(x, key);
  const run = await runOf(x, s);
  if (run.state === "done" || run.state === "cancelled") return "done";
  if (!stepDone(run.steps, "lock_and_start")) return "wait";
  const open = run.matches.filter((m) => m.state !== "scored");
  if (open.length === 0) {
    if (o.firstRound !== true && bracketOf(s) && run.next_round_open) {
      await press(x, s, "rounds");
      return "wait";
    }
    return "done";
  }
  const round = Math.min(...open.map((m) => m.round));
  const now = open.filter((m) => m.round === round);
  if (o.firstRound === true && round > 1) return "done";
  for (const m of now) await advanceMatch(x, s, run, m);
  const mine = now.filter((m) => leftToMe(x, run, m));
  x.run.memo.waiting =
    mine.length > 0 ? `you: the crew's steps of ${mine.map((m) => m.label).join(", ")}` : null;
  if (o.firstRound === true && mine.length === now.length && allShot(x, s, now)) return "done";
  return "wait";
}

function allShot(x: StepCtx, s: Look, ms: RunMatch[]): boolean {
  const memo = memoOf<Record<string, MatchMemo>>(x, "matches", {});
  return ms.every((m) => (memo[m.id]?.uploads ?? []).length >= shotsOf(s));
}
