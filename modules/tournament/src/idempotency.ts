/**
 * Idempotent writes (E2): the same key from the same caller within 24 hours answers what the first
 * request answered and does nothing again, so a double tap or a retry never takes a step twice.
 * The key's row is written in the write's own transaction: a second request with the key waits on
 * the first and then reads its answer, and a write that failed (rolled back) leaves no key behind.
 * A write that reads ahead of its transaction (game art, #1145) first asks `stored` for a finished
 * answer: the read-ahead depends on state the first request may have changed (#1189).
 */
import type { SqlClient } from "@lanstage/kit";
import { invalid } from "./errors.js";

export interface Answer {
  status: number;
  body: unknown;
}

const KEY = /^[A-Za-z0-9_-]{8,64}$/;

export function keyOf(header: unknown): string {
  if (typeof header !== "string" || !KEY.test(header)) {
    throw invalid(
      "Idempotency-Key",
      "every write carries a key of 8 to 64 letters, digits, - or _",
    );
  }
  return header;
}

/** The finished answer stored for (caller, key), or null; never writes the key. */
export async function stored(c: SqlClient, caller: string, key: string): Promise<Answer | null> {
  const { rows } = await c.query(
    `SELECT status, body FROM tournament_idempotency WHERE caller = $1 AND key = $2`,
    [caller, key],
  );
  const row = rows[0] as { status: number | null; body: unknown } | undefined;
  return row?.status == null ? null : { status: row.status, body: row.body };
}

export async function once(
  c: SqlClient,
  caller: string,
  key: string,
  now: Date,
  run: () => Promise<Answer>,
): Promise<Answer> {
  const { rows } = await c.query(
    `INSERT INTO tournament_idempotency (caller, key, at) VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING RETURNING key`,
    [caller, key, now],
  );
  if (rows.length === 0) {
    const done = await stored(c, caller, key);
    if (done !== null) return done;
  }
  const answer = await run();
  await c.query(
    `UPDATE tournament_idempotency SET status = $3, body = $4 WHERE caller = $1 AND key = $2`,
    [caller, key, answer.status, JSON.stringify(answer.body ?? null)],
  );
  return answer;
}

/**
 * Replaces the finished answer of a score screen's upload (201 `{ screen }`): a screen matches
 * refused after the upload committed (screen-register.ts) answers the upload's retry with the
 * refusal, not with what it first committed. Found by the screen it answered, not by the request's
 * key, so the uploader's page load, which carries no key, keeps the refusal too (#1444).
 */
export async function restateUpload(
  c: SqlClient,
  caller: string,
  screen: string,
  answer: Answer,
): Promise<void> {
  await c.query(
    `UPDATE tournament_idempotency SET status = $3, body = $4
     WHERE caller = $1 AND status = 201 AND body->'screen'->>'id' = $2`,
    [caller, screen, answer.status, JSON.stringify(answer.body ?? null)],
  );
}

/** Keys older than a day go (hourly upkeep). */
export async function dropOldKeys(c: SqlClient, now: Date): Promise<void> {
  await c.query(`DELETE FROM tournament_idempotency WHERE at < $1`, [
    new Date(now.getTime() - 24 * 3_600_000),
  ]);
}
