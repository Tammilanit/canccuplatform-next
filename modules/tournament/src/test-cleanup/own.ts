/**
 * The tournament's own part of the test-run cleanup (#1034): the Test Cup's files, its sessions
 * as the module's own remove takes them (finished ones too), then every other row of the run.
 * Each step reads what is still there, so a rerun does only what is left.
 */
import { KitError, releaseHeld } from "@lanstage/kit";
import type { AppDeps } from "../http.js";
import { cancelRun } from "../knobs.js";
import { removePhoto } from "../photos.js";
import type { TestScope } from "./scope.js";

type Deps = Pick<AppDeps, "db" | "outbox" | "matches" | "files" | "storage" | "log">;

/**
 * Each file goes with its row in one transaction; its bytes are released after the commit, so a
 * crash in between leaves the quota counting too much rather than releasing the same bytes twice.
 */
export async function removeRunFiles(deps: Deps, scope: TestScope): Promise<number> {
  const found = await deps.db.tenant(async (c) => {
    const { rows } = await c.query(
      `SELECT 'photos' AS kind, id, file, bytes FROM tournament_photos WHERE tournament_id = $1
       UNION ALL
       SELECT 'screens', id, file, bytes FROM tournament_screens WHERE session_id = ANY($2)
       UNION ALL
       SELECT 'footage', id, file, bytes FROM tournament_footage
         WHERE session_id = ANY($2) OR user_id = ANY($3)`,
      [scope.tournament_id, scope.session_ids, scope.sim_user_ids],
    );
    return rows as {
      kind: "photos" | "screens" | "footage";
      id: string;
      file: string | null;
      bytes: number | string;
    }[];
  });
  let removed = 0;
  for (const f of found) {
    let extra = 0;
    const gone = await deps.db.tenant(async (c) => {
      const table = `tournament_${f.kind}`;
      const { rows: gone } = await c.query(
        `DELETE FROM ${table} WHERE id = $1 RETURNING ${f.kind === "footage" ? "original_file, original_bytes" : "1"}`,
        [f.id],
      );
      if (gone.length === 0) return false;
      if (f.kind === "footage") {
        // A clip's upload as sent is a second file with its own reservation.
        const g = gone[0] as { original_file: string | null; original_bytes: string | number };
        if (g.original_file !== null) await deps.files.remove(`footage/${g.original_file}`);
        extra = Number(g.original_bytes);
        if (f.file !== null) await deps.files.remove(`footage/${f.file}`);
        return true;
      }
      // A reading names its screen only: it goes with it, as nothing else can find it later.
      if (f.kind === "screens")
        await c.query(`DELETE FROM tournament_reads WHERE screen_id = $1`, [f.id]);
      await removePhoto(deps.files, f.file ?? "", f.kind);
      return true;
    });
    if (!gone) continue;
    await releaseHeld(deps.storage, Number(f.bytes) + extra, deps.log);
    removed += 1;
  }
  return removed;
}

/** Refusals that mean the run needs no cancel: already cancelled, or settled (finished). */
const DONE_RUN = new Set(["run_cancelled", "run_settled"]);

/**
 * As `DELETE /api/tournament/sessions/{id}` does, as no person, without its refusal of a started
 * session: the run cancelled while it can be, the row gone, `tournament.session.removed` sent (the
 * agenda drops the item).
 */
export async function removeRunSessions(
  deps: Deps,
  tenant: string,
  scope: TestScope,
): Promise<number> {
  const ids = await deps.db.tenant(async (c) => {
    const { rows } = await c.query(`SELECT id FROM tournament_sessions WHERE id = ANY($1)`, [
      scope.session_ids,
    ]);
    return (rows as { id: string }[]).map((r) => r.id);
  });
  let removed = 0;
  for (const id of ids) {
    removed += await deps.db.tenant(async (c) => {
      const { rows } = await c.query(
        `SELECT run_id, status FROM tournament_sessions WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const s = rows[0] as { run_id: string; status: string } | undefined;
      if (s === undefined) return 0;
      if (s.status !== "finished" && s.status !== "cancelled") {
        try {
          const key = `test-cleanup-${id}`.slice(0, 64);
          await cancelRun(deps as AppDeps, tenant, s.run_id, "The test run was cleaned up.", key);
        } catch (e) {
          if (!(e instanceof KitError) || !DONE_RUN.has(e.code)) throw e;
        }
      }
      await c.query(`DELETE FROM tournament_sessions WHERE id = $1`, [id]);
      await deps.outbox.add(
        c,
        "tournament.session.removed",
        { session_id: id, actor_user_id: null },
        { version: 1 },
      );
      return 1;
    });
  }
  await deps.outbox.flush(tenant);
  return removed;
}

/**
 * What is left of the run after its sessions and files: by tournament and session, and the
 * simulated people's own rows. Real people's in-game names and idempotency rows stay (kept by
 * design: the names are theirs, the keys expire in 24 hours).
 */
const ROWS: [table: string, where: string][] = [
  ["tournament_history", "tournament_id = $1 OR session_id = ANY($2)"],
  ["tournament_game_names", "user_id = ANY($3)"],
  // The dev reader's registered shots (#1040): they name the players of the run's matches.
  ["tournament_dev_readings", "session_id = ANY($2)"],
  ["tournament_idempotency", "caller = ANY(SELECT 'user:' || u FROM unnest($3::text[]) u)"],
  ["tournament_sessions", "id = ANY($2)"],
  ["tournament_tournaments", "id = $1"],
];

/** `where` with the scope's values it names, renumbered: Postgres wants each one it is sent used. */
function bound(where: string, scope: TestScope): [string, unknown[]] {
  const all = [scope.tournament_id, scope.session_ids, scope.sim_user_ids];
  const used = [...new Set([...where.matchAll(/\$(\d)/g)].map((m) => Number(m[1])))].sort();
  const text = where.replace(/\$(\d)/g, (_, n: string) => `$${used.indexOf(Number(n)) + 1}`);
  return [text, used.map((n) => all[n - 1])];
}

export async function deleteRunRows(deps: Deps, scope: TestScope): Promise<Record<string, number>> {
  return deps.db.tenant(async (c) => {
    const removed: Record<string, number> = {};
    for (const [table, where] of ROWS) {
      const [text, values] = bound(where, scope);
      const { rows } = await c.query(`DELETE FROM ${table} WHERE ${text} RETURNING 1`, values);
      removed[table] = rows.length;
    }
    return removed;
  });
}

export async function ownResidue(deps: Deps, scope: TestScope): Promise<Record<string, number>> {
  const rows: [string, string][] = [
    ...ROWS,
    ["tournament_photos", "tournament_id = $1"],
    ["tournament_footage", "session_id = ANY($2) OR user_id = ANY($3)"],
    ["tournament_screens", "session_id = ANY($2)"],
    [
      "tournament_reads",
      "screen_id IN (SELECT id FROM tournament_screens WHERE session_id = ANY($2))",
    ],
  ];
  return deps.db.tenant(async (c) => {
    const left: Record<string, number> = {};
    for (const [table, where] of rows) {
      const [text, values] = bound(where, scope);
      const { rows: found } = await c.query(
        `SELECT count(*)::int AS n FROM ${table} WHERE ${text}`,
        values,
      );
      const n = (found[0] as { n: number }).n;
      if (n > 0) left[table] = n;
    }
    return left;
  });
}
