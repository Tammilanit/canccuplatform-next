/**
 * The building blocks of the scenarios (scenarios.ts holds their times and order). A step answers
 * "done" or "wait" (try again next tick). A PO step (`who: "po"`) under `--crew me` is the PO's
 * on the crew page: its `done` says whether they took it, and `act` runs only on `next`.
 */
import { ok } from "./actor.js";
import {
  type SessionSpec,
  acceptJoins,
  makeSession,
  makeTeams,
  patchSession,
  press,
  stepDone,
} from "./crew.js";
import {
  type Outcome,
  type StepCtx,
  atMinute,
  crewOf,
  memoOf,
  mustSession,
  runOf,
  sessionOf,
} from "./ctx.js";
import { advanceMatch, isMine, playPass } from "./matchplay.js";
import { askToJoin, leave, signUp } from "./play.js";

export interface Step {
  /** Minutes from +0 at normal speed (fast: ÷ 6). */
  at: number;
  who: "po" | "sim";
  does: string;
  act(x: StepCtx): Promise<Outcome>;
  done?(x: StepCtx): Promise<boolean>;
}

type Block = Pick<Step, "act" | "done">;

const found = async (x: StepCtx, spec: SessionSpec) =>
  (await sessionOf(x, spec.key, spec.label, spec.mode)) !== null;

/** The set-up form's session (the PO makes it by hand under `--crew me`). */
export const make = (spec: SessionSpec): Block => ({
  act: async (x) => {
    await makeSession(x, spec);
    return "done";
  },
  done: (x) => found(x, spec),
});

/** The edit page's change (S1: Double elimination for the 2v2 once 6 signed up). */
export const change = (spec: SessionSpec, body: Record<string, unknown>): Block => ({
  act: async (x) => {
    await patchSession(x, await mustSession(x, spec.key), body);
    return "done";
  },
  done: async (x) => {
    const s = await sessionOf(x, spec.key, spec.label, spec.mode);
    return s !== null && Object.entries(body).every(([k, v]) => (s.settings as never)[k] === v);
  },
});

/**
 * Sign-ups spread from +from to +to: `count` simulated players per session, numbered from 1. The
 * last of them leaves before the close ("I can't make it"); the one before it is the no-show.
 */
export function signUps(
  sessions: { spec: SessionSpec; count: number }[],
  from: number,
  to: number,
) {
  return async (x: StepCtx): Promise<Outcome> => {
    const done = memoOf<Record<string, number>>(x, "signed", {});
    const noShow = memoOf<Record<string, string>>(x, "no_show", {});
    const span = atMinute(x, to).getTime() - atMinute(x, from).getTime();
    let left = false;
    for (const { spec, count } of sessions) {
      const s = await sessionOf(x, spec.key, spec.label, spec.mode);
      if (s === null) return "wait";
      const due = Math.min(
        count,
        1 + Math.floor(((x.now.getTime() - atMinute(x, from).getTime()) / span) * (count - 1)),
      );
      for (let n = (done[s.id] ?? 0) + 1; n <= due; n++) {
        await signUp(x, n, s);
        done[s.id] = n;
      }
      if ((done[s.id] ?? 0) < count) left = true;
      else if (done[`left:${s.id}`] === undefined) {
        await leave(x, count, s);
        done[`left:${s.id}`] = 1;
        noShow[s.id] = x.run.people.sims[count - 2]?.user_id ?? "";
        x.log(`players: ${String(count)} signed up to ${s.label}; one left`);
      }
    }
    return left ? "wait" : "done";
  };
}

/** A latecomer (the simulated player after the field) asks to join; the crew lets them in. */
export const late =
  (spec: SessionSpec, n: number) =>
  async (x: StepCtx): Promise<Outcome> => {
    const s = await mustSession(x, spec.key);
    await askToJoin(x, n, s);
    if ((await acceptJoins(x, s)) > 0) x.log(`crew: let a latecomer into ${s.label}`);
    return "done";
  };

/** A button of the run, by its step name. */
export const runStep = (spec: SessionSpec, step: string): Block => ({
  act: async (x) => {
    const s = await mustSession(x, spec.key);
    if (step === "make_teams") await makeTeams(x, s, await runOf(x, s));
    else await press(x, s, `steps/${step}`);
    return "done";
  },
  done: async (x) => {
    const s = await sessionOf(x, spec.key, spec.label, spec.mode);
    return s !== null && stepDone((await runOf(x, s)).steps, step);
  },
});

/** The simulator plays the session's matches (its first round only, with `firstRound`). */
export const play =
  (spec: SessionSpec, firstRound = false) =>
  (x: StepCtx) =>
    playPass(x, spec.key, { firstRound });

/** The PO's own open matches of the session's current round: the crew's steps on them. */
export const mine = (spec: SessionSpec): Block => ({
  act: async (x) => {
    const s = await mustSession(x, spec.key);
    const run = await runOf(x, s);
    const open = run.matches.filter((m) => m.state !== "scored" && isMine(x, run, m));
    for (const m of open) await advanceMatch(x, s, run, m);
    return open.length === 0 ? "done" : "wait";
  },
  done: async (x) => {
    const s = await sessionOf(x, spec.key, spec.label, spec.mode);
    if (s === null) return false;
    const run = await runOf(x, s);
    if (run.state === "done") return true;
    const round = Math.min(...run.matches.filter((m) => m.state !== "scored").map((m) => m.round));
    return !run.matches.some((m) => m.round <= round && m.state !== "scored" && isMine(x, run, m));
  },
});

/** Nothing happens until +minutes (a watched pause, the findings round). */
export const holdUntil =
  (minutes: number) =>
  (x: StepCtx): Promise<Outcome> =>
    Promise.resolve(x.now >= atMinute(x, minutes) ? "done" : "wait");

const tournamentPath = (x: StepCtx) => `/api/tournament/tournaments/${x.run.tournament_id}`;

/** The order of the people tied across the cut, as the standings list them now. */
export const tieBreak: Block = {
  act: async (x) => {
    const crew = crewOf(x);
    const rows = (ok(await crew.call("GET", `${tournamentPath(x)}/standings`), "standings").body
      .standings ?? []) as { person: { user_id: string }; points: number }[];
    const cut = rows[3]?.points;
    const tied = rows.filter((r) => r.points === cut).map((r) => r.person.user_id);
    ok(await crew.call("PUT", `${tournamentPath(x)}/tie-break`, { user_ids: tied }), "tie-break");
    memoOf<Record<string, boolean>>(x, "flags", {}).tie_break = true;
    x.log(`crew: tie-break of ${String(tied.length)}`);
    return "done";
  },
  done: async (x) => {
    const r = await x.c.query(`SELECT tie_break FROM tournament_tournaments WHERE id = $1`, [
      x.run.tournament_id,
    ]);
    const order = (r.rows[0] as { tie_break: unknown } | undefined)?.tie_break;
    return Array.isArray(order) && order.length > 0;
  },
};

/** The proposed finalists, confirmed. */
export const finalists: Block = {
  act: async (x) => {
    const crew = crewOf(x);
    const f = ok(await crew.call("GET", `${tournamentPath(x)}/finalists`), "finalists").body;
    const ids = ((f.proposed ?? []) as { user_id: string }[]).map((p) => p.user_id);
    ok(await crew.call("PUT", `${tournamentPath(x)}/finalists`, { user_ids: ids }), "finalists");
    x.log(`crew: confirmed ${String(ids.length)} finalists`);
    return "done";
  },
  done: async (x) => {
    const r = await x.c.query(`SELECT count(*)::int AS n FROM tournament_finalists WHERE tournament_id = $1`, [x.run.tournament_id]); // prettier-ignore
    return ((r.rows[0] as { n: number } | undefined)?.n ?? 0) > 0;
  },
};
