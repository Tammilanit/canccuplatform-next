/**
 * The demo event's cup on the dev server (O7): `events/demo/tournament.yaml`'s tournaments and
 * sessions, made through the module's own steps (each session with its run in matches and its
 * `tournament.session.added`), so the screens, the agenda and the hub see an ordinary tournament.
 * The sessions fall on today and tomorrow of the event's time zone, counted from the day of the
 * run, like the agenda's demo run of show (#978). A later day's run moves them while nobody
 * changed the cup by hand: the old sessions go as `DELETE` does (their runs cancelled,
 * `tournament.session.removed`, so the agenda drops their items) and the cup's are added again.
 * Never over work made by hand, unless `force`, which restores the cup.
 *
 * Every query reads and writes only the cup's own tournaments, found by the names the YAML gives
 * them (#1037): test cups run beside the demo content on purpose (a busy evening is a test case),
 * so their crew actions neither freeze the demo cup nor are touched by the seed.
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
import { DEFAULT_SETTINGS, SCHEDULE, newId, onSession, remember } from "./store.js";
import type { Actor, SessionRow } from "./types.js";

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

export const HAND_MADE = "the demo cup was changed by hand: nothing changed";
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

/** The history line a forced run leaves: the crew's changes before it no longer count. */
const RESTORED = "tournament.demo_restored";
const DEMO_SEED: Actor = { user_id: null, name: "the demo seed" };

/** The cup's own tournaments: those named as `events/demo` names its tournaments. */
async function cupTournaments(c: SqlClient, cup: Cup): Promise<string[]> {
  const { rows } = await c.query(
    `SELECT id FROM tournament_tournaments WHERE name = ANY($1::text[])`,
    [cup.tournaments.map((t) => t.name)],
  );
  return (rows as { id: string }[]).map((r) => r.id);
}

/**
 * A person's line in the cup's history since its last restore (the crew's changes, a session
 * made or removed), or a session of the cup under way, which only a person starts or ends. The
 * schedule's steps do not count; another tournament's never do.
 */
async function changedByHand(c: SqlClient, cup: string[]): Promise<boolean> {
  const { rows } = await c.query(
    `SELECT 1 FROM tournament_history
     WHERE tournament_id = ANY($1::text[]) AND actor_user_id IS NOT NULL
       AND id > COALESCE((SELECT max(id) FROM tournament_history
                          WHERE tournament_id = ANY($1::text[]) AND action = $2), 0)
     LIMIT 1`,
    [cup, RESTORED],
  );
  if (rows.length > 0) return true;
  const sessions = await c.query(
    `SELECT status, run FROM tournament_sessions WHERE tournament_id = ANY($1::text[])`,
    [cup],
  );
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

/** Removes the cup's sessions as `DELETE /api/tournament/sessions/{id}` does, as no person. */
async function removeSessions(
  deps: Deps,
  c: SqlClient,
  tenant: string,
  cup: string[],
): Promise<void> {
  const { rows } = await c.query(
    `SELECT id, run_id FROM tournament_sessions WHERE tournament_id = ANY($1::text[]) FOR UPDATE`,
    [cup],
  );
  for (const s of rows as { id: string; run_id: string }[]) {
    // Matches refuses to cancel a settled run (run_settled): a finished session's run is left as is.
    const run = await deps.matches.run(tenant, s.run_id);
    if (run.state !== "cancelled" && run.state !== "done")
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

/** The cup's tournament of this name, made if missing: the default only when the event has none. */
async function tournamentNamed(c: SqlClient, name: string, now: Date): Promise<string> {
  const { rows } = await c.query(`SELECT id FROM tournament_tournaments WHERE name = $1`, [name]);
  const found = (rows[0] as { id: string } | undefined)?.id;
  if (found !== undefined) return found;
  const id = newId("tn");
  await c.query(
    `INSERT INTO tournament_tournaments (id, name, is_default, settings, created_at)
     VALUES ($1, $2, NOT EXISTS (SELECT 1 FROM tournament_tournaments WHERE is_default), $3, $4)`,
    [id, name, JSON.stringify(DEFAULT_SETTINGS), now],
  );
  return id;
}

/** `force`: the cup's settings, tie-break and finalists as made; its sessions follow. */
async function restore(c: SqlClient, cup: string[], now: Date): Promise<void> {
  await c.query(
    `UPDATE tournament_tournaments SET settings = $2, tie_break = '[]', revision = revision + 1
     WHERE id = ANY($1::text[])`,
    [cup, JSON.stringify(DEFAULT_SETTINGS)],
  );
  await c.query(`DELETE FROM tournament_finalists WHERE tournament_id = ANY($1::text[])`, [cup]);
  for (const id of cup)
    await remember(c, { tournament_id: id, action: RESTORED, actor: DEMO_SEED, at: now });
}

export async function seedDemoCup(
  deps: Deps,
  tenant: string,
  cup: Cup,
  zone: string,
  force = false,
): Promise<string[]> {
  const today = dayOf(deps.now(), zone);
  const said = await deps.db.tenant(async (c) => {
    const ids = await cupTournaments(c, cup);
    const fresh = ids.length === 0;
    if (!fresh && !force) {
      if (await changedByHand(c, ids)) return [HAND_MADE];
      const first = await c.query(
        `SELECT min(starts_at) AS at FROM tournament_sessions WHERE tournament_id = ANY($1::text[])`,
        [ids],
      );
      const at = (first.rows[0] as { at: Date | null } | undefined)?.at ?? null;
      if (at !== null && dayOf(at, zone) === today) return [UP_TO_DATE];
    }
    if (!fresh) await removeSessions(deps, c, tenant, ids);
    if (!fresh && force) await restore(c, ids, deps.now());
    const out: string[] = [];
    for (const t of cup.tournaments) {
      const id = await tournamentNamed(c, t.name, deps.now());
      await addSessions(deps, c, tenant, id, t.sessions, today, zone);
      const n = String(t.sessions.length);
      out.push(
        fresh
          ? `made ${t.name} with ${n} sessions`
          : force
            ? `restored ${t.name} with ${n} sessions`
            : `moved ${t.name}'s ${n} sessions to today and tomorrow`,
      );
    }
    return out;
  });
  await deps.outbox.flush();
  return said;
}
