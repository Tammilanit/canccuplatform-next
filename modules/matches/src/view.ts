/** The Run shape of the API and of every `matches.*` event (contracts/matches.md, The Run). */
import { group_winner, next } from "@lanstage/tourney-core";
import { coreGames } from "./store.js";
import type { MatchRow, RequestRow, Run, StepRow } from "./types.js";

const iso = (d: Date | null) => (d === null ? null : d.toISOString());

const runnerOf = (user: string | null, name: string | null, since: Date | null) =>
  user === null ? null : { user_id: user, name: name ?? "", since: iso(since) };

function stepView(s: StepRow, undoable: boolean) {
  return {
    step: s.step,
    state: s.state,
    taken_by:
      s.taken_by_name === null ? null : { user_id: s.taken_by_user_id, name: s.taken_by_name },
    taken_at: iso(s.taken_at),
    undoable,
  };
}

const text = (v: unknown) => (typeof v === "string" ? v : null);

/**
 * Who the bot found in voice but could not move (contracts/bot.md, Moves): the desk lists them so
 * the crew moves them by hand. Only the Person, team and room of each entry reach the view.
 */
function notMoved(q: RequestRow) {
  const given = q.answer?.not_moved;
  return (Array.isArray(given) ? (given as Record<string, unknown>[]) : []).map((p) => {
    const room = p.room as Record<string, unknown> | null | undefined;
    return {
      user_id: text(p.user_id),
      discord_user_id: text(p.discord_user_id),
      name: text(p.name) ?? "",
      team: text(p.team),
      room:
        room === null || typeof room !== "object"
          ? null
          : {
              room_key: text(room.room_key),
              channel_id: text(room.channel_id),
              name: text(room.name),
            },
    };
  });
}

/** The run's latest done step, the only one undo takes back, while the run is not locked. */
function undoableStep(r: Run): string | null {
  if (r.run.state !== "setup") return null;
  const done = r.steps.filter((s) => s.scope === "" && s.state === "done");
  return done.at(-1)?.step ?? null;
}

/** A match's winning side, or null while undecided (solo rounds: decided at Score ready). */
export function winnerOf(r: Run, m: MatchRow): string | null {
  if (r.run.format === null || r.run.mode === "solo_rounds") return null;
  return group_winner(r.run.format, coreGames(r, m.id)) as string | null;
}

export function matchView(r: Run, m: MatchRow) {
  const sides = m.sides.map((id) => {
    const team = r.teams.find((t) => t.id === id);
    return {
      side_id: id,
      team_id: team?.id ?? null,
      name: team?.name ?? r.entrants.find((e) => e.id === id)?.name ?? "",
      entrant_ids: team ? team.members.map((x) => x.entrant_id) : [id],
    };
  });
  return {
    id: m.id,
    round: m.round,
    group: m.grp,
    label: m.label,
    state: m.state,
    sides,
    runner: runnerOf(m.runner_user_id, m.runner_name, m.runner_since),
    steps: r.steps.filter((s) => s.scope === m.id).map((s) => stepView(s, false)),
    games: r.games
      .filter((g) => g.match_id === m.id)
      .map((g) => ({ number: g.number, result: g.result })),
    winner: winnerOf(r, m),
    scored_at: iso(m.scored_at),
  };
}

export function runView(r: Run) {
  const run = r.run;
  const undoable = undoableStep(r);
  return {
    id: run.id,
    purpose: run.purpose,
    owner: { module: run.owner_module, id: run.owner_id },
    game: { id: run.game_id, name: run.game_name },
    mode: run.mode,
    settings: run.settings,
    state: run.state,
    runner: runnerOf(run.runner_user_id, run.runner_name, run.runner_since),
    delay_minutes: run.delay_minutes,
    restarts: run.restarts,
    format: run.format,
    seed: run.seed,
    seeding: run.seeding,
    steps: r.steps.filter((s) => s.scope === "").map((s) => stepView(s, s.step === undoable)),
    entrants: r.entrants.map((e) => ({
      id: e.id,
      user_id: e.user_id,
      discord_user_id: e.discord_user_id,
      name: e.name,
    })),
    teams: r.teams,
    leftovers: r.teams.length === 0 ? [] : leftovers(r),
    keep_apart: r.apart,
    rounds: r.rounds.map((x) => ({
      number: x.number,
      seed: x.seed,
      opened_at: iso(x.opened_at),
      match_ids: r.matches.filter((m) => m.round === x.number).map((m) => m.id),
    })),
    matches: r.matches.map((m) => matchView(r, m)),
    next_round_open: nextRoundOpen(r),
    rooms: r.rooms,
    requests: r.requests.map((q) => ({
      id: q.id,
      kind: q.kind,
      match_id: q.match_id,
      state: q.state,
      sent_at: iso(q.sent_at),
      answered_at: iso(q.answered_at),
      ...(q.kind === "moves" ? { not_moved: notMoved(q) } : {}),
    })),
    placements: run.placements,
    cancel_reason: run.cancel_reason,
    revision: run.revision,
    created_at: iso(run.created_at),
    locked_at: iso(run.locked_at),
    settled_at: iso(run.settled_at),
    cancelled_at: iso(run.cancelled_at),
  };
}

export type RunView = ReturnType<typeof runView>;

/** Entrants in no team, in sign-up order. */
export function leftovers(r: Run): string[] {
  const placed = new Set(r.teams.flatMap((t) => t.members.map((m) => m.entrant_id)));
  return r.entrants.filter((e) => !placed.has(e.id)).map((e) => e.id);
}

/** "Next round" opens when every match of the latest round is scored and the bracket goes on. */
export function nextRoundOpen(r: Run): boolean {
  if (r.run.state !== "locked" || r.run.format === null) return false;
  const last = r.rounds.at(-1);
  if (last === undefined) return false;
  const current = r.matches.filter((m) => m.round === last.number);
  if (current.length === 0 || !current.every((m) => m.state === "scored")) return false;
  // The core says whether a round follows: a reset final is played only when it is due. The
  // random source is never kept, so a fixed one does for asking.
  const following = next(r.run.format, coreGames(r), () => 0.5, r.run.seeding ?? undefined);
  return following !== null && following.round > last.number;
}
