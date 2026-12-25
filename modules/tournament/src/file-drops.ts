/**
 * Files dropped after a commit (#1274, migration 011). A write that spans our rows and a file (and
 * tenants' record of the file, which may be in the event's bucket) never undoes the file inline:
 * it records the file "to drop" in its own transaction.
 *
 * - A new picture is recorded before it is written, due once its grace is over, and the write
 *   that keeps it takes the record back in its own transaction (`stageFile`, `keepFile`). A write
 *   that never commits leaves its file due; the old picture stays as it was.
 * - A replaced or deleted picture is recorded due at once in the transaction that lets it go
 *   (`dropLater`), so the answer depends on the commit alone.
 * - A session's game art copy goes both ways (game-art.ts, #1431): staged before the write that
 *   keeps it, recorded due when its session goes or its art changes.
 * - A score screen matches has no screenshot of loses its file after `REGISTER_DEADLINE_MS`, its
 *   row kept `failed` for its uploader's next page to say so (#1586); one it has stays, its file
 *   with it, for its uploader's next page to finish (screen-register.ts).
 *
 * The upkeep's sweep (`sweepFiles`) then forgets each file in tenants, deletes it and gives its
 * bytes back, one file per transaction; a file it cannot drop yet (tenants down) stays recorded
 * and is tried again at the next upkeep, behind the files due before it. Doing it twice is harmless: a file already gone is
 * forgotten again and deleted as nothing, and the record goes only with its bytes' release.
 */
import { holdCount } from "@lanstage/kit";
import type { SqlClient } from "@lanstage/kit";
import type { AppDeps } from "./http.js";
import { removePhoto, writePhoto } from "./photos.js";

export type DropKind = "photos" | "screens" | "art";

/** A picture's write not committed by then has failed: its file is an orphan. */
export const PENDING_GRACE_MS = 10 * 60_000;
/** A score screen matches has no screenshot of by then has failed: its file is dropped. */
export const REGISTER_DEADLINE_MS = 60 * 60_000;
/** One sweep's work per event; the next upkeep takes the rest. */
const SWEEP_LIMIT = 200;
/**
 * A file that failed to drop is due again after this, an upkeep on: behind the files due before
 * it, so a batch full of files that keep failing never keeps the others waiting.
 */
const RETRY_AFTER_MS = 60 * 60_000;

type Deps = Pick<AppDeps, "db" | "files" | "filesDir" | "storage" | "log" | "now">;

export async function dropLater(
  c: SqlClient,
  kind: DropKind,
  file: string,
  bytes: number,
  due: Date,
): Promise<void> {
  await c.query(
    `INSERT INTO tournament_file_drops (kind, file, bytes, due_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (tenant_id, kind, file) DO NOTHING`,
    [kind, file, bytes, due],
  );
}

/**
 * Records the new picture as pending, reserves its bytes and writes it. The record commits first
 * and alone, so nothing that fails after it (the write, the row's transaction) needs an undo.
 */
export async function stageFile(
  deps: Deps,
  kind: DropKind,
  file: string,
  image: Buffer,
): Promise<void> {
  await deps.db.tenant(async (c) => {
    await holdCount(c, deps.storage);
    await dropLater(c, kind, file, image.length, new Date(deps.now().getTime() + PENDING_GRACE_MS));
    // Last: a refusal (the quota, an archived event) rolls the record back, and nothing is held.
    await deps.storage.reserve(image.length);
  });
  await writePhoto(deps, file, image, kind);
}

/** Takes a staged file's record back; false when the sweep had it after its grace (it is gone). */
export async function takeBack(c: SqlClient, kind: DropKind, file: string): Promise<boolean> {
  const { rows } = await c.query(
    `DELETE FROM tournament_file_drops WHERE kind = $1 AND file = $2 RETURNING file`,
    [kind, file],
  );
  return rows.length > 0;
}

/** The write that keeps its staged picture takes the record back, in its own transaction. */
export async function keepFile(c: SqlClient, kind: DropKind, file: string): Promise<void> {
  // Only after the grace, which no live write lasts: the sweep has the file, so this write fails.
  if (!(await takeBack(c, kind, file)))
    throw new Error(`the staged file ${kind}/${file} was already dropped`);
}

/**
 * Score screens still `registering` after the deadline that matches has no screenshot of: their
 * files are due, their rows stay `failed` with no bytes, for the uploader's next page to say "Not
 * sent" (`tellNotSent`). One with a `screenshot_id` stays: matches may hold it saved, with its
 * file named, after an answer lost on the way back.
 */
async function unregistered(c: SqlClient, now: Date): Promise<void> {
  // The old bytes come from the row before the update: RETURNING sees the new 0.
  await c.query(
    `WITH gone AS (
       UPDATE tournament_screens t SET state = 'failed', bytes = 0
       FROM tournament_screens o
       WHERE t.tenant_id = o.tenant_id AND t.id = o.id
         AND t.state = 'registering' AND t.screenshot_id IS NULL AND t.created_at < $1
       RETURNING o.file, o.bytes)
     INSERT INTO tournament_file_drops (kind, file, bytes, due_at)
     SELECT 'screens', file, bytes, $2 FROM gone
     ON CONFLICT (tenant_id, kind, file) DO NOTHING`,
    [new Date(now.getTime() - REGISTER_DEADLINE_MS), now],
  );
}

/** Drops one recorded file; false when another sweep has it or it is gone already. */
async function dropOne(deps: Deps, kind: DropKind, file: string): Promise<boolean> {
  return deps.db.tenant(async (c) => {
    const { rows } = await c.query(
      `SELECT bytes FROM tournament_file_drops WHERE kind = $1 AND file = $2 FOR UPDATE SKIP LOCKED`,
      [kind, file],
    );
    const held = rows[0] as { bytes: number } | undefined;
    if (held === undefined) return false;
    await holdCount(c, deps.storage);
    // Tenants' forget and the delete; throws while tenants is down, and the record stays.
    await removePhoto(deps.files, file, kind);
    // Released as for a local file: tenants counts a moved one's bytes again when it is forgotten.
    await deps.storage.release(held.bytes);
    await c.query(`DELETE FROM tournament_file_drops WHERE kind = $1 AND file = $2`, [kind, file]);
    return true;
  });
}

/** The upkeep's sweep of the current event (`withTenant`): the number of files dropped. */
export async function sweepFiles(deps: Deps): Promise<number> {
  const now = deps.now();
  const due = await deps.db.tenant(async (c) => {
    await unregistered(c, now);
    const { rows } = await c.query(
      `SELECT kind, file FROM tournament_file_drops WHERE due_at <= $1 ORDER BY due_at, file LIMIT $2`,
      [now, SWEEP_LIMIT],
    );
    return rows as { kind: DropKind; file: string }[];
  });
  let dropped = 0;
  let failed: Error | null = null;
  for (const d of due) {
    // One file that cannot go yet never holds up the others.
    try {
      if (await dropOne(deps, d.kind, d.file)) dropped += 1;
    } catch (err) {
      failed ??= err instanceof Error ? err : new Error(String(err));
      // Not deferred, the file stays due where it was: tried again first at the next upkeep.
      await deps.db
        .tenant((c) =>
          c.query(`UPDATE tournament_file_drops SET due_at = $3 WHERE kind = $1 AND file = $2`, [
            d.kind,
            d.file,
            new Date(now.getTime() + RETRY_AFTER_MS),
          ]),
        )
        .catch((e: unknown) => {
          deps.log.warn({ err: e, kind: d.kind, file: d.file }, "a file's drop was not deferred");
        });
    }
  }
  if (failed !== null) throw failed;
  return dropped;
}
