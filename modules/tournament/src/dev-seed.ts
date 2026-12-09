/**
 * The demo event's cup on the dev server (O7): `events/demo/tournament.yaml`'s tournaments and
 * sessions, made through the module's own steps (each session with its run in matches and its
 * `tournament.session.added`), so the screens, the agenda and the hub see an ordinary tournament.
 * The sessions fall on today and tomorrow of the event's time zone, counted from the day of the
 * run, like the agenda's demo run of show (#978). A later day's run moves them while nobody
 * changed the event's tournaments by hand: the old sessions go as `DELETE` does (their runs
 * cancelled, `tournament.session.removed`, so the agenda drops their items) and the cup's are
 * added again. Never over work made by hand.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SqlClient } from "@canccu/kit";
import { parse } from "yaml";
import { ArtFiles } from "./game-art.js";
import type { Games } from "./games.js";
import type { AppDeps } from "./http.js";
import { cancelRun } from "./knobs.js";
import { insertSession, lockedNow, readNewSession } from "./sessions.js";
import { DEFAULT_SETTINGS, SCHEDULE, newId, onSession } from "./store.js";
import type { SessionRow } from "./types.js";

export class Refused extends Error {}

interface CupSession extends Record<string, unknown> {
  game: string;
  /** 0 today, 1 tomorrow. */
  day: number;
  /** The event's local time, "HH:MM". */
  at: string;
}
export interface Cup {
  tournaments: { name: string; sessions: CupSession[] }[];
}

export async function demoCup(dir: string): Promise<Cup> {
  return parse(await readFile(join(dir, "tournament.yaml"), "utf8")) as Cup;
}

type Deps = Pick<AppDeps, "db" | "outbox" | "matches" | "now">;

export const HAND_MADE = "the event's tournaments were changed by hand: nothing changed";
export const UP_TO_DATE = "the demo cup is on today: nothing changed";

/** The local date of `d` in `zone`, "YYYY-MM-DD". */
const dayOf = (d: Date, zone: string): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);

/** The instant of `hhmm` on the local `date` plus `days` in `zone`. */
function atLocal(date: string, days: number, hhmm: string, zone: string): Date {
  const day = new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000);
  const guess = Date.parse(`${day.toISOString().slice(0, 10)}T${hhmm}:00Z`);
  const shown = (ms: number): number => {
    const p = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(ms));
    const get = (k: string) => p.find((x) => x.type === k)?.value ?? "00";
    return Date.parse(
      `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:00Z`,
    );
  };
  // The zone's offset at the guess, applied once and checked once more across a DST change.
  let at = guess;
  for (let i = 0; i < 2; i += 1) at += guess - shown(at);
  return new Date(at);
}

/**
 * A person's line in the history (the crew's changes, a tournament or session made or removed),
 * or a session under way, which only a person starts or ends. The schedule's steps do not count.
 */
async function changedByHand(c: SqlClient): Promise<boolean> {
  const { rows } = await c.query(
    `SELECT 1 FROM tournament_history WHERE actor_user_id IS NOT NULL LIMIT 1`,
    [],
  );
  if (rows.length > 0) return true;
  const sessions = await c.query(`SELECT status, run FROM tournament_sessions`, []);
  return (sessions.rows as unknown as SessionRow[]).some(lockedNow);
}

async function addSessions(
  deps: Deps,
  c: SqlClient,
  tenant: string,
  tournament: string,
  sessions: CupSession[],
  today: string,
  zone: string,
): Promise<void> {
  // The demo runs offline: its games are names, with no catalogue and no art search.
  const offline: Games = {
    catalogue: () => Promise.resolve(null),
    art: () => Promise.resolve(null),
    fetchArt: () => Promise.resolve(null),
  };
  for (const s of sessions) {
    const { game, day, at, ...rest } = s;
    const n = await readNewSession(
      { ...deps, games: offline } as AppDeps,
      "",
      {
        ...rest,
        game: { id: null, name: game },
        starts_at: atLocal(today, day, at, zone).toISOString(),
      },
      tournament,
      newId("ts"),
    );
    // No art (offline), so no copy is made.
    await insertSession(
      deps as AppDeps,
      c,
      tenant,
      n,
      `demo-cup-${n.id}`.slice(0, 64),
      new ArtFiles(),
    );
    await onSession(deps, c, n.id, SCHEDULE, (w) => {
      w.emit("tournament.session.added", () => ({ actor_user_id: null }));
      if (w.l.s.status === "registration_open")
        w.emit("tournament.registration.opened", () => ({ actor_user_id: null }));
      return Promise.resolve();
    });
  }
}

/** Removes the event's sessions as `DELETE /api/tournament/sessions/{id}` does, as no person. */
async function removeSessions(deps: Deps, c: SqlClient, tenant: string): Promise<void> {
  const { rows } = await c.query(`SELECT id, run_id FROM tournament_sessions FOR UPDATE`, []);
  for (const s of rows as { id: string; run_id: string }[]) {
    await cancelRun(deps as AppDeps, tenant, s.run_id, null, `demo-cup-off-${s.id}`.slice(0, 64));
    await c.query(`DELETE FROM tournament_sessions WHERE id = $1`, [s.id]);
    await deps.outbox.add(
      c,
      "tournament.session.removed",
      { session_id: s.id, actor_user_id: null },
      { version: 1 },
    );
  }
}

async function tournamentNamed(c: SqlClient, name: string, first: boolean, now: Date) {
  const { rows } = await c.query(`SELECT id FROM tournament_tournaments WHERE name = $1`, [name]);
  const found = (rows[0] as { id: string } | undefined)?.id;
  if (found !== undefined) return found;
  const id = newId("tn");
  await c.query(
    `INSERT INTO tournament_tournaments (id, name, is_default, settings, created_at) VALUES ($1, $2, $3, $4, $5)`,
    [id, name, first, JSON.stringify(DEFAULT_SETTINGS), now],
  );
  return id;
}

export async function seedDemoCup(
  deps: Deps,
  tenant: string,
  cup: Cup,
  zone: string,
): Promise<string[]> {
  const today = dayOf(deps.now(), zone);
  const said = await deps.db.tenant(async (c) => {
    const { rows } = await c.query(`SELECT 1 FROM tournament_tournaments LIMIT 1`, []);
    const fresh = rows.length === 0;
    if (!fresh) {
      if (await changedByHand(c)) return [HAND_MADE];
      const first = await c.query(`SELECT min(starts_at) AS at FROM tournament_sessions`, []);
      const at = (first.rows[0] as { at: Date | null } | undefined)?.at ?? null;
      if (at !== null && dayOf(at, zone) === today) return [UP_TO_DATE];
      await removeSessions(deps, c, tenant);
    }
    const out: string[] = [];
    for (const [i, t] of cup.tournaments.entries()) {
      const id = await tournamentNamed(c, t.name, fresh && i === 0, deps.now());
      await addSessions(deps, c, tenant, id, t.sessions, today, zone);
      const n = String(t.sessions.length);
      out.push(
        fresh
          ? `made ${t.name} with ${n} sessions`
          : `moved ${t.name}'s ${n} sessions to today and tomorrow`,
      );
    }
    return out;
  });
  await deps.outbox.flush();
  return said;
}
