/**
 * The crew page's run buttons (design section 5): each form names one operation of this list,
 * which becomes one call to the matches crew API as the person pressing it, with their cookie and
 * the form's own idempotency key. Only these paths under the session's own run are reachable;
 * matches checks the person's rights (`matches.run.manage`) and the run's rules.
 */
import { invalid } from "../errors.js";
import type { RunView } from "../types.js";

type Form = Record<string, unknown>;
type Method = "POST" | "DELETE";

const ID = /^[A-Za-z0-9_-]{1,100}$/;
const STEPS = new Set([
  "move_to_lobby",
  "take_roster",
  "make_teams",
  "announce",
  "lock_and_start",
  "start_scoring",
  "score_ready",
  "start",
]);

const id = (f: Form, name: string): string => {
  const v = f[name];
  if (typeof v !== "string" || !ID.test(v)) throw invalid(name, "is not an id");
  return v;
};
const step = (f: Form): string => {
  const v = f.step;
  if (typeof v !== "string" || !STEPS.has(v)) throw invalid("step", "is not a step");
  return v;
};
const list = (v: unknown): string[] =>
  (Array.isArray(v) ? v : v === undefined ? [] : [v]).filter(
    (x): x is string => typeof x === "string" && x !== "",
  );

export interface Op {
  method: Method;
  path: string;
  body?: Record<string, unknown>;
  /** What the page says after it. */
  done: string;
}

/** The finishing order a result form gives: each side's place, best first. */
function order(f: Form, run: RunView, match: string): string[] {
  const m = run.matches.find((x) => x.id === match);
  if (m === undefined) throw invalid("match", "no such match");
  const placed = m.sides.map((s) => ({ side: s.side_id, place: Number(f[`place_${s.side_id}`]) }));
  if (placed.some((p) => !Number.isInteger(p.place) || p.place < 1))
    throw invalid("place", "give every side its place");
  return placed.sort((a, b) => a.place - b.place).map((p) => p.side);
}

/** The keep-apart pairs after adding `a` and `b`, or removing their pair. */
function pairs(run: RunView, a: string, b: string, remove: boolean): [string, string][] {
  const same = (p: [string, string]) => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a);
  const kept = run.keep_apart.filter((p) => !same(p));
  return remove ? kept : [...kept, [a, b]];
}

export function opOf(f: Form, run: RunView): Op {
  const r = run.id;
  switch (f.op) {
    case "run":
      return {
        method: "POST",
        path: `${r}/runner`,
        body: { take_over: f.take_over === "true" },
        done: "You run this session.",
      };
    case "step":
      return { method: "POST", path: `${r}/steps/${step(f)}`, body: {}, done: "Done." };
    case "undo":
      return { method: "DELETE", path: `${r}/steps/${step(f)}`, done: "Stepped back." };
    case "match_step":
      return {
        method: "POST",
        path: `${r}/matches/${id(f, "match")}/steps/${step(f)}`,
        body: {},
        done: "Done.",
      };
    case "match_run":
      return {
        method: "POST",
        path: `${r}/matches/${id(f, "match")}/runner`,
        body: { take_over: f.take_over === "true" },
        done: "You run this match.",
      };
    case "next_round":
      return { method: "POST", path: `${r}/rounds`, body: {}, done: "The next round is drawn." };
    case "restart":
      return {
        method: "POST",
        path: `${r}/restart`,
        body: { match_id: id(f, "match") },
        done: "The match plays again from the start.",
      };
    case "game": {
      const match = id(f, "match");
      return {
        method: "POST",
        path: `${r}/matches/${match}/games`,
        body: { result: order(f, run, match) },
        done: "The result is saved.",
      };
    }
    case "retry":
      return {
        method: "POST",
        path: `${r}/requests/${id(f, "request")}/retry`,
        body: {},
        done: "Asked the bot again.",
      };
    case "message":
      return {
        method: "POST",
        path: `${r}/messages`,
        body: { entrant_id: id(f, "entrant") },
        done: "The message goes out again.",
      };
    case "lobby":
      return { method: "POST", path: `${r}/lobby`, body: {}, done: "The lobby is being made." };
    case "roster":
      return {
        method: "POST",
        path: `${r}/rosters`,
        body: {
          kind: f.kind === "lock" ? "lock" : "lobby",
          present: list(f.present),
          possible: list(f.possible).slice(0, 20),
        },
        done: "The roster is saved.",
      };
    case "build":
      return {
        method: "POST",
        path: `${r}/teams/build`,
        body: { how: f.how === "random" ? "random" : "balanced" },
        done: "Teams made.",
      };
    case "swap":
      return {
        method: "POST",
        path: `${r}/teams/swap`,
        body: { entrant_ids: [id(f, "swap_a"), id(f, "swap_b")] },
        done: "Swapped.",
      };
    case "place":
      return {
        method: "POST",
        path: `${r}/teams/place`,
        body: { entrant_id: id(f, "entrant"), team_id: f.team === "" ? null : id(f, "team") },
        done: "Placed.",
      };
    case "pin":
      return {
        method: "POST",
        path: `${r}/teams/pin`,
        body: { entrant_id: id(f, "entrant"), pinned: f.pinned === "true" },
        done: f.pinned === "true" ? "Pinned." : "Unpinned.",
      };
    case "apart":
    case "unapart":
      return {
        method: "POST",
        path: `${r}/keep-apart`,
        body: { pairs: pairs(run, id(f, "a"), id(f, "b"), f.op === "unapart") },
        done: f.op === "apart" ? "Kept apart." : "No longer kept apart.",
      };
    default:
      throw invalid("op", "is not a button of this page");
  }
}
