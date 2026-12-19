/**
 * The demo event's cup on the dev server (O7): `events/demo/tournament.yaml`'s tournaments and
 * sessions, made through the module's own steps (each session with its run in matches and its
 * `tournament.session.added`), so the screens, the agenda and the hub see an ordinary tournament.
 * The sessions fall on today and tomorrow of the event's time zone, counted from the day of the
 * run, like the agenda's demo run of show (#978). A later day's run moves them while nobody
 * changed the cup by hand: the old sessions go as `DELETE` does (their runs cancelled with its
 * reason, a history line, their art copies removed, `tournament.session.removed`, so the agenda
 * drops their items) and the cup's are added again.
 * Never over work made by hand, unless `force`, which restores the cup.
 *
 * Every query reads and writes only the cup's own tournaments, found by the mark the seed left on
 * them (`demo_key`, #1053), never by name: names are not unique, and test cups run beside the demo
 * content on purpose (a busy evening is a test case), so their crew actions neither freeze the demo
 * cup nor are touched by the seed. Matches hears of the old runs only once the cup's change is
 * committed, so a rollback never leaves a session listed with a cancelled run.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SqlClient } from "@lanstage/kit";
import { parse } from "yaml";
import { ArtFiles, storedArt, withArtFiles } from "./game-art.js";
import { resolveGame } from "./games.js";
import type { Games } from "./games.js";
import { noteTenant } from "./db.js";
import type { AppDeps } from "./http.js";
import { RUN } from "./derive.js";
import { SESSION_REMOVED, cancelRun } from "./knobs.js";
import { leaderboardChanged } from "./points.js";
import { gameOf } from "./session-game.js";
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

type Deps = Pick<
  AppDeps,
  "db" | "outbox" | "matches" | "now" | "files" | "filesDir" | "storage" | "log"
>;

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
/**
 * The history's actors that are no person. A person's line is anything else, whether it names
 * them or, once they erased their data (privacy.ts), no longer does.
 */
const MACHINES = [SCHEDULE, RUN, DEMO_SEED].map((a) => a.name);

/** The cup's own tournaments by the `events/demo` name each was made for. */
type Found = Map<string, string>;

/**
 * The tournaments the seed marked, by their `demo_key`. A cup seeded before the mark (#1053) is
 * taken over once: the oldest tournament of the name that no person made or cloned (its history
 * has no such line), which only the seed does; a crew tournament of the name never is.
 */
async function cupTournaments(c: SqlClient, cup: Cup): Promise<Found> {
  const names = cup.tournaments.map((t) => t.name);
  const { rows } = await c.query(
    `SELECT id, demo_key FROM tournament_tournaments WHERE demo_key = ANY($1::text[])`,
    [names],
  );
  const found: Found = new Map(
    (rows as { id: string; demo_key: string }[]).map((r) => [r.demo_key, r.id]),
  );
  for (const name of names.filter((n) => !found.has(n))) {
    const old = await c.query(
      `UPDATE tournament_tournaments SET demo_key = name WHERE id = (
         SELECT t.id FROM tournament_tournaments t
         WHERE t.name = $1 AND t.demo_key IS NULL AND NOT EXISTS (
           SELECT 1 FROM tournament_history h WHERE h.tournament_id = t.id
             AND (h.action IN ('tournament.added', 'tournament.cloned')
                  OR NOT (h.actor_user_id IS NULL AND h.actor_name = ANY($2::text[]))))
         ORDER BY t.created_at, t.id LIMIT 1)
       RETURNING id`,
      [name, MACHINES],
    );
    const id = (old.rows[0] as { id: string } | undefined)?.id;
    if (id !== undefined) found.set(name, id);
  }
  return found;
}

/**
 * A person's line in the cup's history since its last restore (the crew's changes, a session
 * made or removed), or a session of the cup under way, which only a person starts or ends. The
 * schedule's and the run's steps do not count; another tournament's never do.
 */
async function changedByHand(c: SqlClient, cup: string[]): Promise<boolean> {
  const { rows } = await c.query(
    `SELECT 1 FROM tournament_history
     WHERE tournament_id = ANY($1::text[])
       AND NOT (actor_user_id IS NULL AND actor_name = ANY($3::text[]))
       AND id > COALESCE((SELECT max(id) FROM tournament_history
                          WHERE tournament_id = ANY($1::text[]) AND action = $2), 0)
     LIMIT 1`,
    [cup, RESTORED, MACHINES],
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
    links: () => Promise.resolve(null),
    art: () => Promise.resolve(null),
    fetchArt: () => Promise.resolve(null),
  };
  for (const s of sessions) {
    const { game, day, at, ...rest } = s;
    const n = readNewSession(
      await resolveGame(
        { ...deps, games: offline } as AppDeps,
        "",
        gameOf({ game: { id: null, name: game } }),
      ),
      { ...rest, starts_at: atLocal(today, day, at, zone).toISOString() },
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

/** An old session's run, cancelled in matches once the cup's change is committed. */
interface OldRun {
  session: string;
  run: string;
}

/**
 * Removes the cup's sessions as `DELETE /api/tournament/sessions/{id}` does, as the demo seed, and
 * answers their runs for `cancelRuns`: nothing goes to matches inside the transaction. Their art
 * copies go once it commits (`files`).
 */
async function removeSessions(
  deps: Deps,
  c: SqlClient,
  cup: string[],
  files: ArtFiles,
): Promise<OldRun[]> {
  const { rows } = await c.query(
    `SELECT * FROM tournament_sessions WHERE tournament_id = ANY($1::text[]) FOR UPDATE`,
    [cup],
  );
  const runs: OldRun[] = [];
  for (const s of rows as unknown as SessionRow[]) {
    files.drop(storedArt(s));
    await c.query(`DELETE FROM tournament_sessions WHERE id = $1`, [s.id]);
    await remember(c, {
      tournament_id: s.tournament_id,
      session_id: s.id,
      action: "session.removed",
      actor: DEMO_SEED,
      at: deps.now(),
    });
    await deps.outbox.add(
      c,
      "tournament.session.removed",
      { session_id: s.id, actor_user_id: null },
      { version: 1 },
    );
    runs.push({ session: s.id, run: s.run_id });
  }
  return runs;
}

/**
 * The old sessions' runs, cancelled after the commit. Matches refuses to cancel a settled run
 * (run_settled), so a finished session's run is left as is. One that fails does not stop the
 * others; the cup is in place by now, so the run ends in an error that names them.
 */
async function cancelRuns(deps: Deps, tenant: string, runs: OldRun[]): Promise<void> {
  const failed: string[] = [];
  for (const r of runs) {
    try {
      const run = await deps.matches.run(tenant, r.run);
      if (run.state === "cancelled" || run.state === "done") continue;
      const key = `demo-cup-off-${r.session}`.slice(0, 64);
      await cancelRun(deps as AppDeps, tenant, r.run, SESSION_REMOVED, key);
    } catch (e) {
      failed.push(`${r.run} (${(e as Error).message})`);
    }
  }
  if (failed.length > 0)
    throw new Error(
      `the demo cup is in place, but matches kept its old runs: ${failed.join(", ")}`,
    );
}

/** A tournament for the cup's `name`, marked as the seed's: the default only when the event has none. */
async function makeTournament(c: SqlClient, name: string, now: Date): Promise<string> {
  const id = newId("tn");
  await c.query(
    `INSERT INTO tournament_tournaments (id, name, is_default, settings, created_at, demo_key)
     VALUES ($1, $2, NOT EXISTS (SELECT 1 FROM tournament_tournaments WHERE is_default), $3, $4, $2)`,
    [id, name, JSON.stringify(DEFAULT_SETTINGS), now],
  );
  return id;
}

/**
 * `force`: the cup's name, settings, tie-break and finalists as made, its sessions gone (they
 * follow). The standings moved, so it ends as the crew's tie-break and finalists changes do: a new
 * leaderboard version and `tournament.leaderboard.changed`, which drops the old ones from screens.
 */
async function restore(deps: Deps, c: SqlClient, found: Found, now: Date): Promise<void> {
  for (const [name, id] of found) {
    await c.query(
      `UPDATE tournament_tournaments SET name = $2, settings = $3, tie_break = '[]',
         revision = revision + 1 WHERE id = $1`,
      [id, name, JSON.stringify(DEFAULT_SETTINGS)],
    );
    await c.query(`DELETE FROM tournament_finalists WHERE tournament_id = $1`, [id]);
    await remember(c, { tournament_id: id, action: RESTORED, actor: DEMO_SEED, at: now });
    await leaderboardChanged(deps, c, id);
  }
}

export async function seedDemoCup(
  deps: Deps,
  tenant: string,
  cup: Cup,
  zone: string,
  force = false,
): Promise<string[]> {
  // The schedule reaches an event once it is noted; a request notes it too, but the cup's
  // sign-ups must open on time before anyone has opened a page.
  await noteTenant(deps.db, tenant);
  const today = dayOf(deps.now(), zone);
  const write = (files: ArtFiles) =>
    deps.db.tenant(async (c) => {
      const found = await cupTournaments(c, cup);
      const ids = [...found.values()];
      const fresh = ids.length === 0;
      const none = (line: string) => ({ said: [line], runs: [] });
      if (!fresh && !force) {
        if (await changedByHand(c, ids)) return none(HAND_MADE);
        const first = await c.query(
          `SELECT min(starts_at) AS at FROM tournament_sessions WHERE tournament_id = ANY($1::text[])`,
          [ids],
        );
        const at = (first.rows[0] as { at: Date | null } | undefined)?.at ?? null;
        if (at !== null && dayOf(at, zone) === today) return none(UP_TO_DATE);
      }
      const runs = fresh ? [] : await removeSessions(deps, c, ids, files);
      if (!fresh && force) await restore(deps, c, found, deps.now());
      const out: string[] = [];
      for (const t of cup.tournaments) {
        const id = found.get(t.name) ?? (await makeTournament(c, t.name, deps.now()));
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
      return { said: out, runs };
    });
  const { said, runs } = await withArtFiles(deps as AppDeps, write);
  await deps.outbox.flush();
  await cancelRuns(deps, tenant, runs);
  return said;
}
