/**
 * The places the privacy delete (privacy.ts) cannot scrub in one statement, each rewritten by the
 * JSON paths its places name (privacy-places.ts). Each runs once, at its first place.
 */
import { randomUUID } from "node:crypto";
import type { SqlClient } from "@lanstage/kit";
import type { AppDeps } from "./http.js";
import { gameNamesIn, rewriteAt, scrubAt, unname } from "./privacy-json.js";
import type { Whom } from "./privacy-json.js";
import { REMOVED, lower } from "./privacy-names.js";
import type { GameNames } from "./privacy-names.js";
import { placesOf } from "./privacy-places.js";
import type { JsonPath, Walker } from "./privacy-places.js";
import { lockedNow, syncEntrants } from "./sessions.js";
import { onSession } from "./store.js";
import type { SessionRow } from "./types.js";

/** One delete: who, where, and what the walkers learn on the way. */
export interface Forget {
  deps: AppDeps;
  c: SqlClient;
  tenant: string;
  whom: Whom;
  /** The in-game names that stand for the person, by match. */
  names: GameNames;
}

const pathsOf = (walker: Walker, table: string, column: string): JsonPath[] =>
  placesOf(walker).flatMap((p) =>
    p.table === table && p.column === column && p.scrub.kind === "walk" ? p.scrub.paths : [],
  );
const json = (v: unknown) => (v === null ? null : JSON.stringify(v));
const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

/** The lobby roster names people as they signed up: the person's sign-up name leaves it. */
async function presence(f: Forget): Promise<void> {
  const { rows } = await f.c.query(
    `SELECT s.id, s.lobby_roster, r.name FROM tournament_sessions s
     JOIN tournament_registrations r ON r.session_id = s.id AND r.user_id = $1
     WHERE s.lobby_roster IS NOT NULL`,
    [f.whom.user],
  );
  const paths = pathsOf("presence", "tournament_sessions", "lobby_roster");
  for (const r of rows as { id: string; lobby_roster: unknown; name: string }[]) {
    let roster = r.lobby_roster;
    for (const p of paths)
      roster = rewriteAt(roster, p.path, (n) => (n === r.name ? undefined : n));
    if (changed(roster, r.lobby_roster))
      await f.c.query(`UPDATE tournament_sessions SET lobby_roster = $2 WHERE id = $1`, [
        r.id,
        json(roster),
      ]);
  }
}

const entrantsOf = (run: unknown, user: string): string[] =>
  ((run as { entrants?: { id: string; user_id: string | null }[] } | null)?.entrants ?? [])
    .filter((e) => e.user_id === user)
    .map((e) => e.id);

/**
 * Sign-ups to sessions not yet locked go (and the runs' entrants with them); a locked or finished
 * session keeps the person's place under their placeholder id, so counts, points and totals stay.
 * The run, the results and the reveal are scrubbed as stored after the sync, never as loaded
 * before it.
 */
async function sessions(f: Forget): Promise<void> {
  const { user } = f.whom;
  const { rows } = await f.c.query(
    `SELECT DISTINCT s.id FROM tournament_sessions s LEFT JOIN tournament_registrations r ON r.tenant_id = s.tenant_id AND r.session_id = s.id
     WHERE r.user_id = $1 OR strpos(s.run::text, $1) > 0 OR strpos(s.results::text, $1) > 0 OR strpos(s.reveal::text, $1) > 0`,
    [user],
  );
  const paths = (table: string, column: string) => pathsOf("sessions", table, column);
  for (const { id } of rows as { id: string }[]) {
    await onSession(f.deps, f.c, id, { user_id: user, name: REMOVED }, async (w) => {
      const s: SessionRow = w.l.s;
      const held = w.l.registrations.some((r) => r.user_id === user);
      if (held && !lockedNow(s)) {
        await w.c.query(
          `DELETE FROM tournament_registrations WHERE session_id = $1 AND user_id = $2`,
          [s.id, user],
        );
        await syncEntrants(f.deps, w, f.tenant, `forget-${s.id}-${randomUUID()}`.slice(0, 64));
      } else if (held)
        await w.c.query(
          `UPDATE tournament_registrations SET user_id = $3, discord_user_id = NULL, name = $4 WHERE session_id = $1 AND user_id = $2`,
          [s.id, user, f.whom.removed.id, REMOVED],
        );
      const { rows: now } = await w.c.query(`SELECT run FROM tournament_sessions WHERE id = $1`, [
        s.id,
      ]);
      const run: unknown = (now[0] as { run: unknown } | undefined)?.run ?? null;
      // The loaded run still lists a sign-up that syncEntrants just took out of the newer one.
      const ids = [...new Set([...entrantsOf(s.run, user), ...entrantsOf(run, user)])];
      f.whom.entrants.push(...ids);
      const here: Whom = { ...f.whom, entrants: ids };
      const at = (v: unknown, column: string, table = "tournament_sessions") =>
        v === null ? null : json(scrubAt(v, paths(table, column), here));
      await w.c.query(
        `UPDATE tournament_sessions SET run = $2, results = $3, reveal = $4 WHERE id = $1`,
        [s.id, at(run, "run"), at(s.results, "results"), at(s.reveal, "reveal")],
      );
      for (const m of w.l.matches.filter((x) => x.results !== null))
        await w.c.query(`UPDATE tournament_matches SET results = $2 WHERE id = $1`, [
          m.id,
          at(m.results, "results", "tournament_matches"),
        ]);
      w.touch();
    });
  }
}

/**
 * Every session of the event, locked before the delete reads or rewrites anything. A crew save,
 * Score ready or a decide locks its session first and only then reads or writes its sheet and
 * screens (routes-scoring.ts, score-ready.ts, routes-screens.ts): the delete waits for one under
 * way and reads what it committed, a match's first sheet included, which no lock on existing
 * sheets would cover; the next waits and reads what the delete wrote. Session before screen, as
 * those writers take them, and in id order, so no two wait on each other in a circle.
 */
export async function lockSessions(c: SqlClient): Promise<void> {
  await c.query(`SELECT id FROM tournament_sessions ORDER BY id FOR UPDATE`, []);
}

/** A score screen's read names its players in-game: the person's names become their placeholders. */
async function reads(f: Forget): Promise<void> {
  if (f.names.all.size === 0) return;
  const paths = pathsOf("reads", "tournament_screens", "read");
  // Locked: a read's answer written between this SELECT and the UPDATE would be lost.
  const { rows } = await f.c.query(
    `SELECT id, match_id, session_id, read FROM tournament_screens WHERE read IS NOT NULL FOR UPDATE`,
    [],
  );
  for (const r of rows as { id: string; match_id: string; session_id: string; read: unknown }[]) {
    const read = scrubAt(r.read, paths, { ...f.whom, names: f.names.of(r.match_id, r.session_id) });
    if (changed(read, r.read))
      await f.c.query(`UPDATE tournament_screens SET read = $2 WHERE id = $1`, [r.id, json(read)]);
  }
}

/**
 * A sheet holds the person by id (a walk-in's row, a link, a row's person) or by a row keyed by
 * one of their names (`s:<name>`), in its rows, awards, taps and what it published: every sheet is
 * walked, so a key the person has only in one of them is never missed.
 */
async function sheets(f: Forget): Promise<void> {
  // Every session is locked already (lockSessions): no save writes a sheet while this walks.
  const { rows } = await f.c.query(
    `SELECT match_id, session_id, decisions, published FROM tournament_sheets`,
    [],
  );
  for (const r of rows as {
    match_id: string;
    session_id: string;
    decisions: unknown;
    published: unknown;
  }[]) {
    const here = { ...f.whom, entrants: [], names: f.names.of(r.match_id, r.session_id) };
    const at = (v: unknown, column: string) =>
      v === null ? null : scrubAt(v, pathsOf("sheets", "tournament_sheets", column), here);
    const decisions = at(r.decisions, "decisions");
    const published = at(r.published, "published");
    if (changed(decisions, r.decisions) || changed(published, r.published))
      await f.c.query(
        `UPDATE tournament_sheets SET decisions = $2, published = $3 WHERE match_id = $1`,
        [r.match_id, json(decisions), json(published)],
      );
  }
}

/** Each version of a session's result as it was saved. */
async function versions(f: Forget): Promise<void> {
  const paths = pathsOf("versions", "tournament_result_versions", "results");
  const { rows } = await f.c.query(
    `SELECT session_id, version, results FROM tournament_result_versions WHERE strpos(results::text, $1) > 0`,
    [f.whom.user],
  );
  for (const v of rows as { session_id: string; version: number; results: unknown }[])
    await f.c.query(
      `UPDATE tournament_result_versions SET results = $3 WHERE session_id = $1 AND version = $2`,
      [v.session_id, v.version, json(scrubAt(v.results, paths, f.whom))],
    );
}

/**
 * A write's answer is kept 24 hours for its retry (idempotency.ts); the person's own went with
 * their keys. An answer another caller was given keeps its key, so their retry still answers,
 * without the person: their id, their keys and their in-game names as the sheets now have them.
 */
async function answers(f: Forget): Promise<void> {
  const { user } = f.whom;
  // The names are lowercased in JS, so the answers are too: SQL's lower() follows the database's
  // collation, and under C it leaves an Ä as it is (#1021). JSON escapes a quote or backslash in a
  // name: look for the escaped form.
  const escaped = [...f.names.all].map((n) => JSON.stringify(n).slice(1, -1));
  const { rows } = await f.c.query(
    `SELECT caller, key, body FROM tournament_idempotency WHERE strpos(body::text, $1) > 0 OR $2`,
    [user, escaped.length > 0],
  );
  const paths = pathsOf("answers", "tournament_idempotency", "body").filter((p) => p.as === "person"); // prettier-ignore
  for (const r of rows as { caller: string; key: string; body: unknown }[]) {
    const text = JSON.stringify(r.body);
    if (!text.includes(user) && !escaped.some((n) => lower(text).includes(n))) continue;
    // A scoring answer is one match's: the names that stand for the person there.
    const at = r.body as { session?: { id?: unknown }; match?: { id?: unknown } } | null;
    const [match, session] = [at?.match?.id, at?.session?.id];
    const tied = gameNamesIn(r.body, user);
    if (typeof match === "string" && typeof session === "string")
      for (const n of f.names.of(match, session)) tied.add(n);
    const here: Whom = { ...f.whom, names: tied };
    await f.c.query(`UPDATE tournament_idempotency SET body = $3 WHERE caller = $1 AND key = $2`, [
      r.caller,
      r.key,
      json(unname(scrubAt(r.body, paths, here), here)),
    ]);
  }
}

/**
 * The names the kept answers tie to the person (`gameNamesIn`), which their sheet may no longer
 * have: each needs a placeholder of its own, read before any answer is scrubbed.
 */
export async function answerNamesOf(c: SqlClient, user: string): Promise<Set<string>> {
  const { rows } = await c.query(
    `SELECT body FROM tournament_idempotency WHERE strpos(body::text, $1) > 0`,
    [user],
  );
  const found = new Set<string>();
  for (const r of rows as { body: unknown }[]) gameNamesIn(r.body, user, found);
  return found;
}

export const WALKERS: Record<Walker, (f: Forget) => Promise<void>> = {
  presence,
  sessions,
  reads,
  sheets,
  versions,
  answers,
};
