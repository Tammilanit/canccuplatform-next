/**
 * Reading sessions and tournaments, and one write to one session: its row locked, the work, the
 * revision bumped and the events stored in the outbox in the same transaction (E12), as matches'
 * act.ts does for a run.
 */
import { randomUUID } from "node:crypto";
import type { Outbox, SqlClient } from "@lanstage/kit";
import { notFound } from "./errors.js";
import type {
  Actor,
  MatchRow,
  RegistrationRow,
  SessionRow,
  TournamentRow,
  TournamentSettings,
} from "./types.js";
import { sessionView } from "./views.js";

export const newId = (prefix: string): string => `${prefix}_${randomUUID()}`;

/** The product owner's timings of the final on the screens (#1183, #1184). */
export const DEFAULT_TIMINGS = {
  champion_minutes: 10,
  finalist_intro_minutes: 10,
  finalist_card_seconds: 10,
} as const;

export const DEFAULT_SETTINGS: TournamentSettings = {
  points: { ranks: [3, 2], rest: 1, no_show: 0 },
  final_size: 4,
  award_types: [],
  lobby_minutes: 15,
  last_call_minutes: 30,
  ...DEFAULT_TIMINGS,
};

/** A session with what its Session view needs (contracts/tournament.md, Sessions). */
export interface Loaded {
  s: SessionRow;
  t: TournamentRow;
  registrations: RegistrationRow[];
  matches: MatchRow[];
}

export async function loadTournament(
  c: SqlClient,
  id: string,
  lock = false,
): Promise<TournamentRow | null> {
  const { rows } = await c.query(
    `SELECT * FROM tournament_tournaments WHERE id = $1${lock ? " FOR UPDATE" : ""}`,
    [id],
  );
  return (rows[0] as TournamentRow | undefined) ?? null;
}

export async function mustTournament(c: SqlClient, id: string, lock = false) {
  const t = await loadTournament(c, id, lock);
  if (t === null) throw notFound("tournament");
  return t;
}

export async function loadSession(c: SqlClient, id: string, lock = false): Promise<Loaded | null> {
  const { rows } = await c.query(
    `SELECT * FROM tournament_sessions WHERE id = $1${lock ? " FOR UPDATE" : ""}`,
    [id],
  );
  const s = rows[0] as SessionRow | undefined;
  if (s === undefined) return null;
  const t = (await loadTournament(c, s.tournament_id)) as TournamentRow;
  const regs = await c.query(
    `SELECT * FROM tournament_registrations WHERE session_id = $1 ORDER BY registered_at, user_id`,
    [id],
  );
  const matches = await c.query(
    `SELECT * FROM tournament_matches WHERE session_id = $1 ORDER BY round, label, id`,
    [id],
  );
  return {
    s,
    t,
    registrations: regs.rows as unknown as RegistrationRow[],
    matches: matches.rows as unknown as MatchRow[],
  };
}

export async function mustSession(c: SqlClient, id: string, lock = false): Promise<Loaded> {
  const l = await loadSession(c, id, lock);
  if (l === null) throw notFound("session");
  return l;
}

/**
 * Every session of a tournament, locked in id order before a write that changes several of them
 * takes any other row. The privacy delete locks every session of the event first and only then the
 * rows it scrubs (privacy-walkers.ts, lockSessions): a write holding such a row while it waits for
 * a session would wait on the delete in a circle (#1453). All of them, not only those the write
 * will change: a session turns finished or final under its own lock, and a new final takes these
 * locks once its own row is in (routes-sessions.ts), so the set read afterwards is the set held.
 */
export async function lockSessionsOf(c: SqlClient, tournament: string): Promise<void> {
  await c.query(
    `SELECT id FROM tournament_sessions WHERE tournament_id = $1 ORDER BY id FOR UPDATE`,
    [tournament],
  );
}

export interface Work {
  c: SqlClient;
  /** The session as it was when the lock was taken. */
  l: Loaded;
  actor: Actor;
  now: Date;
  /** A `tournament.*` event carrying the session as it is after this write, plus `extra`. */
  emit(type: string, extra?: (after: Loaded) => Record<string, unknown>): void;
  /** An event with its own payload, built from the session after this write. */
  send(type: string, data: (after: Loaded) => Record<string, unknown>): void;
  /** The write changed the session without an event of its own: the revision still moves. */
  touch(): void;
}

export interface WriteDeps {
  outbox: Outbox;
  now: () => Date;
}

export async function onSession<T>(
  deps: WriteDeps,
  c: SqlClient,
  id: string,
  actor: Actor,
  fn: (w: Work) => Promise<T>,
): Promise<{ value: T; after: Loaded }> {
  const l = await mustSession(c, id, true);
  const queued: ((after: Loaded) => Promise<unknown>)[] = [];
  const changed = { touched: false };
  const w: Work = {
    c,
    l,
    actor,
    now: deps.now(),
    emit: (type, extra) => {
      queued.push((after) =>
        deps.outbox.add(
          c,
          type,
          { session: sessionView(after), ...(extra?.(after) ?? {}) },
          { version: 1 },
        ),
      );
    },
    send: (type, data) => {
      queued.push((after) => deps.outbox.add(c, type, data(after), { version: 1 }));
    },
    touch: () => {
      changed.touched = true;
    },
  };
  const value = await fn(w);
  if (!changed.touched && queued.length === 0) return { value, after: l };
  await c.query(`UPDATE tournament_sessions SET revision = revision + 1 WHERE id = $1`, [id]);
  const after = await mustSession(c, id);
  for (const add of queued) await add(after);
  return { value, after };
}

/** A line of the history (D7): who did what, when, and why. */
export async function remember(
  c: SqlClient,
  entry: {
    tournament_id: string;
    session_id?: string | null;
    action: string;
    reason?: string | null;
    actor: Actor;
    at: Date;
    data?: Record<string, unknown>;
  },
): Promise<void> {
  await c.query(
    `INSERT INTO tournament_history (tournament_id, session_id, action, reason, actor_user_id, actor_name, at, data)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      entry.tournament_id,
      entry.session_id ?? null,
      entry.action,
      entry.reason ?? null,
      entry.actor.user_id,
      entry.actor.name,
      entry.at,
      JSON.stringify(entry.data ?? {}),
    ],
  );
}

export const SCHEDULE: Actor = { user_id: null, name: "the schedule" };
