/**
 * The run's `matches.*` events turned into the catalogue's `tournament.*` ones, so Moments,
 * Screen, Notify, the agenda and the bot keep reading the tournament (design section 12;
 * contracts/tournament.md, Events). Delivery is at least once: each event is applied once
 * (`tournament_seen`), and the run is kept only when its revision is newer (E12).
 */
import type { Event, SqlClient } from "@lanstage/kit";
import type { AppDeps } from "./http.js";
import { cancelSession, shiftTimes } from "./knobs.js";
import { leaderboardChanged } from "./points.js";
import { awardsOf, matchAwards, movesOf, reveal, settleSession } from "./settle.js";
import { keepRun } from "./sessions.js";
import { onSession, remember } from "./store.js";
import type { Loaded, Work } from "./store.js";
import type { Actor, MatchRow, RunMatch, RunView, Status } from "./types.js";
import { keepVersion } from "./versions.js";
import { matchParts } from "./screen-bracket.js";
import { resent, rosterTaken } from "./where-to-go.js";
import { isBracket, matchView, singleMatchId, teamOf } from "./views.js";

export const RUN: Actor = { user_id: null, name: "the run" };

type Data = Record<string, unknown>;

/** The tournament's match for a run match: a bracket's own, else the session's one match. */
const matchIdFor = (l: Loaded, runMatchId: string | null): string =>
  isBracket(l.s) && runMatchId !== null ? runMatchId : singleMatchId(l.s.id);

const takenBy = (run: RunView | null, step: string): string | null =>
  run?.steps.find((s) => s.step === step)?.taken_by?.user_id ?? null;

/** Who pressed Score ready, for the result's version 1. */
const scoredBy = (run: RunView): Actor => {
  const by = run.steps.find((s) => s.step === "score_ready")?.taken_by;
  return by == null ? RUN : { user_id: by.user_id, name: by.name };
};

async function setTime(w: Work, id: string, field: "called_at" | "started_at" | "finished_at") {
  const { rows } = await w.c.query(
    `UPDATE tournament_matches SET ${field} = $2 WHERE id = $1 AND ${field} IS NULL RETURNING id`,
    [id, w.now],
  );
  return rows.length > 0;
}

const matchOf = (after: Loaded, id: string): MatchRow =>
  after.matches.find((m) => m.id === id) ??
  ({ id, session_id: after.s.id, label: "", round: 1 } as MatchRow);

/** A match event's `match`: its view with its spot's parts beside the English label (#1606). */
const spotView = (after: Loaded, id: string) => ({
  ...matchView(after, matchOf(after, id)),
  ...matchParts(after.s.run, id),
});

/** A match is called once: at its Announce, or at Lock for a run that has none (solo). */
async function call(w: Work, id: string, actor: string | null): Promise<void> {
  if (!(await setTime(w, id, "called_at"))) return;
  w.emit("tournament.match.called", (after) => {
    const m = spotView(after, id);
    return { match: m, user_ids: m.teams.flatMap((t) => t.user_ids), actor_user_id: actor };
  });
}

/** The run's matches of a round as the tournament's (a bracket's), each with its label. */
async function keepRound(w: Work, run: RunView, round: number): Promise<string[]> {
  const ids: string[] = [];
  for (const m of run.matches.filter((x) => x.round === round)) {
    await w.c.query(
      `INSERT INTO tournament_matches (session_id, id, label, round) VALUES ($1, $2, $3, $4)
       ON CONFLICT (tenant_id, id) DO UPDATE SET label = EXCLUDED.label`,
      [w.l.s.id, m.id, m.label, m.round],
    );
    ids.push(m.id);
  }
  return ids;
}

/** A bracket match's two places: the winner first (season points come with the run's end). */
function bracketResults(run: RunView, m: RunMatch) {
  const sides = [...m.sides].sort(
    (x, y) => Number(y.side_id === m.winner) - Number(x.side_id === m.winner),
  );
  return sides.map((side) => ({
    rank: side.side_id === m.winner ? 1 : 2,
    ...teamOf(run, side),
    name: side.name,
    points: 0,
    points_placing: 0,
    awards: [],
  }));
}

/**
 * The run as this event leaves it: a run event carries it whole; a match event carries its match,
 * which is put in the run kept here. Older events change nothing (E12).
 */
async function currentRun(
  w: Work,
  data: Data,
  runMatch: RunMatch | undefined,
): Promise<RunView | null> {
  const l = w.l;
  let next: RunView | null = null;
  if (data.run !== undefined) next = data.run as RunView;
  else if (
    runMatch !== undefined &&
    l.s.run !== null &&
    (data.revision as number) > l.s.run_revision
  )
    next = {
      ...l.s.run,
      revision: data.revision as number,
      matches: l.s.run.matches.map((m) => (m.id === runMatch.id ? runMatch : m)),
    };
  if (next !== null && next.revision > l.s.run_revision) {
    await keepRun(w.c, l.s.id, next);
    l.s.run = next;
    l.s.run_revision = next.revision;
  }
  return next ?? l.s.run;
}

interface Ctx {
  w: Work;
  deps: AppDeps;
  tenant: string;
  data: Data;
  run: RunView | null;
  runMatch: RunMatch | undefined;
}

const HANDLERS: Record<string, (x: Ctx) => Promise<void> | void> = {
  "matches.run.rooms_requested": async ({ w, data }) => {
    const rooms = (data.rooms ?? []) as { room_key: string; name: string }[];
    const merged = { ...w.l.s.rooms };
    for (const r of rooms) merged[r.room_key] = r.name;
    await w.c.query(`UPDATE tournament_sessions SET rooms = $2 WHERE id = $1`, [
      w.l.s.id,
      JSON.stringify(merged),
    ]);
    w.l.s.rooms = merged;
    w.touch();
  },
  "matches.run.step_taken": async ({ w, data, run }) => {
    if (data.step === "announce")
      await call(
        w,
        matchIdFor(w.l, (data.match_id as string | null) ?? null),
        takenBy(run, "announce"),
      );
  },
  "matches.run.locked": async ({ w, run }) => {
    const l = w.l;
    await w.c.query(
      `UPDATE tournament_sessions SET status = 'running', registration_reopened_until = NULL WHERE id = $1`,
      [l.s.id],
    );
    if (!isBracket(l.s)) await call(w, singleMatchId(l.s.id), takenBy(run, "lock_and_start"));
    w.emit("tournament.session.changed", () => ({
      changed: ["status"],
      actor_user_id: takenBy(run, "lock_and_start"),
    }));
  },
  "matches.round.opened": async ({ w, data, run }) => {
    if (!isBracket(w.l.s) || run === null) return;
    const number = data.round_number as number;
    const ids = await keepRound(w, run, number);
    // Round 1 is announced with Lock; later rounds by each match's own Announce.
    if (number === 1) for (const id of ids) await call(w, id, takenBy(run, "lock_and_start"));
    w.emit("tournament.session.changed", () => ({ changed: ["matches"], actor_user_id: null }));
    w.emit("tournament.round.started", () => ({
      round: { number, match_ids: ids },
      actor_user_id: null,
    }));
  },
  "matches.match.started": async ({ w, runMatch }) => {
    const id = matchIdFor(w.l, runMatch?.id ?? null);
    if (await setTime(w, id, "started_at"))
      w.emit("tournament.match.started", (after) => ({
        match: spotView(after, id),
        actor_user_id: null,
      }));
  },
  "matches.match.scoring_started": async ({ w, deps, tenant, run, runMatch }) => {
    const l = w.l;
    const id = matchIdFor(l, runMatch?.id ?? null);
    // The rooms are the bot's answers, which reach the run without an event: ask for it now.
    const rooms = await deps.matches
      .run(tenant, l.s.run_id)
      .then((r) => r.rooms)
      .catch(() => run?.rooms ?? []);
    const keys = new Set(
      (runMatch?.sides ?? []).map((x) => (x.team_id === null ? "lobby" : `team:${x.team_id}`)),
    );
    w.send("tournament.scoring.started", () => ({
      session_id: l.s.id,
      match_id: id,
      voice_channel_ids: rooms.filter((r) => keys.has(r.room_key)).map((r) => r.channel_id),
    }));
  },
  "matches.match.scored": async ({ w, run, runMatch }) => {
    // A session's one match finishes with the run's placements (matches.run.settled).
    if (!isBracket(w.l.s) || runMatch === undefined || run === null) return;
    const results = bracketResults(run, runMatch);
    await w.c.query(`UPDATE tournament_matches SET results = $2 WHERE id = $1`, [
      runMatch.id,
      JSON.stringify(results),
    ]);
    if (await setTime(w, runMatch.id, "finished_at")) {
      w.emit("tournament.match.finished", (after) => ({
        match: spotView(after, runMatch.id),
        results,
        actor_user_id: null,
      }));
      await reveal(w, runMatch.id, results, await matchAwards(w.c, runMatch.id), []);
    }
  },
  "matches.run.settled": async ({ w, deps, run }) => {
    const l = w.l;
    if (run === null) return;
    const results = await settleSession(w, run);
    await w.c.query(
      // The lobby's presence data goes with the session's end (migration 004).
      `UPDATE tournament_sessions SET status = 'finished', results = $2, lobby_roster = NULL, not_in_voice = '[]' WHERE id = $1`,
      [l.s.id, JSON.stringify(results)],
    );
    if (!isBracket(l.s)) {
      const id = singleMatchId(l.s.id);
      await w.c.query(`UPDATE tournament_matches SET results = $2 WHERE id = $1`, [
        id,
        JSON.stringify(results),
      ]);
      if (await setTime(w, id, "finished_at"))
        w.emit("tournament.match.finished", (after) => ({
          match: spotView(after, id),
          results,
          actor_user_id: takenBy(run, "score_ready"),
        }));
    }
    await remember(w.c, {
      tournament_id: l.s.tournament_id,
      session_id: l.s.id,
      action: "session.finished",
      actor: RUN,
      at: w.now,
    });
    w.emit("tournament.session.changed", () => ({
      changed: ["status"],
      actor_user_id: takenBy(run, "score_ready"),
    }));
    await keepVersion(w.c, l.s.id, results, { reason: null, actor: scoredBy(run), at: w.now });
    if (!l.s.is_final) await leaderboardChanged(deps, w.c, l.s.tournament_id);
    const people = results.flatMap((r) => r.people);
    const moves = l.s.is_final ? [] : await movesOf(w, people);
    await reveal(
      w,
      isBracket(l.s) ? null : singleMatchId(l.s.id),
      results,
      awardsOf(results),
      moves,
    );
  },
  "matches.run.cancelled": async ({ w, deps, tenant, data }) => {
    await cancelSession(
      deps,
      w,
      tenant,
      (data.reason as string | null | undefined) ?? null,
      "",
      true,
    );
  },
  "matches.run.delayed": async ({ w, data }) => {
    await shiftTimes(w, data.minutes as number);
  },
  "matches.run.messages_requested": ({ w, data }) => {
    resent(w, data);
  },
  "matches.run.roster_captured": async ({ w, data }) => {
    await rosterTaken(w, data);
  },
};

/** The event types turned into the tournament's; any other only marks a newer run. */
export const HANDLED_TYPES: readonly string[] = Object.keys(HANDLERS);

/**
 * The statuses a session ends in (#1377, #1389). An event the bus delivers after either is dropped
 * whole, its run included: a late lock, round, delay or settle would otherwise start, move, finish
 * or award a session that is over. The run's own late cancel is dropped too: the crew's cancel
 * keeps the run matches answers (knobs.ts, `cancelSession`).
 */
const ENDED: ReadonlySet<Status> = new Set<Status>(["cancelled", "finished"]);

async function apply(w: Work, deps: AppDeps, tenant: string, type: string, data: Data) {
  if (ENDED.has(w.l.s.status)) {
    deps.log.info(
      { session: w.l.s.id, status: w.l.s.status, event: type },
      "an event for an ended session is dropped",
    );
    return;
  }
  const runMatch = data.match as RunMatch | undefined;
  const run = await currentRun(w, data, runMatch);
  const handler = HANDLERS[type];
  if (handler !== undefined) await handler({ w, deps, tenant, data, run, runMatch });
  else if (data.run !== undefined) w.touch();
}

async function firstTime(c: SqlClient, id: string, at: Date): Promise<boolean> {
  const { rows } = await c.query(
    `INSERT INTO tournament_seen (event_id, at) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING event_id`,
    [id, at],
  );
  return rows.length > 0;
}

/** One `matches.*` event, inside its tenant (the bus sets it); another owner's runs are not ours. */
export async function handleMatchesEvent(deps: AppDeps, event: Event): Promise<void> {
  if (!event.type.startsWith("matches.")) return;
  const run = event.data.run as RunView | undefined;
  if (run !== undefined && run.owner.module !== "tournament") return;
  const runId = run?.id ?? (event.data.run_id as string | undefined);
  if (runId === undefined) return;
  await deps.db.tenant(async (c) => {
    const { rows } = await c.query(`SELECT id FROM tournament_sessions WHERE run_id = $1`, [runId]);
    const session = (rows[0] as { id: string } | undefined)?.id;
    if (session === undefined || !(await firstTime(c, event.id, deps.now()))) return;
    await onSession(deps, c, session, RUN, (w) =>
      apply(w, deps, event.tenant ?? "", event.type, event.data),
    );
  });
  await deps.outbox.flush();
}

/** How long a handled event's id is kept; a restart reads back less than this (listen.ts). */
export const SEEN_KEEP_MS = 48 * 3_600_000;

/** Seen events older than `SEEN_KEEP_MS` go (hourly upkeep): a restart reads back only half that. */
export async function dropSeen(c: SqlClient, now: Date): Promise<void> {
  await c.query(`DELETE FROM tournament_seen WHERE at < $1`, [
    new Date(now.getTime() - SEEN_KEEP_MS),
  ]);
}
