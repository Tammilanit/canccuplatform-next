/**
 * The score-screen reader's switch, daily bound and provider key, the tournament's own (the PR's
 * decision: a key of its own, as pizza's, so no secret travels between modules). The key is
 * write-only (`admin.integrations.write`): sealed with the platform's secrets key and bound to its
 * event, so it opens nowhere else; no answer, log line, audit entry or event holds it, and set,
 * replace and revoke are audited. The reader runs only while the event turned it on (the lead), a
 * key is set and the provider has not refused it, and the day's reads are not used up.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { KitError, checkAdminAccess } from "@lanstage/kit";
import type { SqlClient } from "@lanstage/kit";
import { CREW, SETTINGS, checkWritable, crew, signedIn, tenantOf } from "./http.js";
import type { AppDeps } from "./http.js";
import type { DevReader } from "./dev-reader.js";
import { MissingRight } from "@lanstage/kit";
import { PROVIDER, costMicroUsd } from "./reader.js";
import type { ReadReason, ReadUsage, Reader } from "./reader.js";
import { newId } from "./store.js";
import { bool, body, int } from "./validate.js";
import { invalid } from "./errors.js";

/** Admin's right over the event's integrations, as for pizza's reader key. */
export const INTEGRATIONS = "admin.integrations.write";

interface ReaderRow {
  enabled: boolean;
  daily_reads: number;
  sealed: string | null;
  last4: string | null;
  set_at: Date | null;
  set_by_user_id: string | null;
  set_by_name: string | null;
  last_used_at: Date | null;
  rejected_at: Date | null;
}

const aad = (tenant: string) => `tournament/reader_key/${tenant}`;
const KEY_RE = /^[\x21-\x7e]{8,300}$/;

export const readerOff = () =>
  new KitError("The reader is off here: score by hand.", { status: 409, code: "reader_off" });

async function row(c: SqlClient): Promise<ReaderRow> {
  const { rows } = await c.query(`SELECT * FROM tournament_reader`, []);
  return (
    (rows[0] as ReaderRow | undefined) ?? {
      enabled: false,
      daily_reads: 100,
      sealed: null,
      last4: null,
      set_at: null,
      set_by_user_id: null,
      set_by_name: null,
      last_used_at: null,
      rejected_at: null,
    }
  );
}

const ensureRow = (c: SqlClient) =>
  c.query(`INSERT INTO tournament_reader DEFAULT VALUES ON CONFLICT DO NOTHING`, []);

/** The event's day as its own calendar has it, for the daily bound. */
const dayOf = (d: Date, zone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);

async function readsOn(c: SqlClient, day: string): Promise<number> {
  const { rows } = await c.query(
    `SELECT count(*)::int AS n FROM tournament_reads WHERE day = $1 AND counted`,
    [day],
  );
  return (rows[0] as { n: number }).n;
}

/** A key that can be opened; the dev reader reads without one (dev-reader.ts). */
const keyed = (r: ReaderRow, deps: AppDeps) => r.sealed !== null && deps.secrets !== null;

/** Whether the scoring page offers the reader: on, with a key the provider has not refused. */
export async function readerAvailable(c: SqlClient, deps: AppDeps): Promise<boolean> {
  const r = await row(c);
  return r.enabled && (keyed(r, deps) ? r.rejected_at === null : deps.devReader !== undefined);
}

export interface Taken {
  reader: Reader;
  readId: string;
  /** The key used, so a refusal stops only that key; null for the dev reader's keyless read. */
  sealed: string | null;
}

/**
 * The event's reader for one read, or why there is none. The read is reserved under a lock on the
 * event's reads, so two reads at once cannot together pass the daily bound; `noteRead` records
 * how it ended. A reservation never noted (the process died mid-call) counts as failed.
 */
export async function takeReader(
  c: SqlClient,
  deps: AppDeps,
  tenant: string,
  zone: string,
  screenId: string,
): Promise<Taken> {
  const r = await row(c);
  if (!(await readerAvailable(c, deps))) throw readerOff();
  await c.query(
    `SELECT pg_advisory_xact_lock(hashtext(current_setting('lanstage.tenant') || ':tournament-reads'))`,
    [],
  );
  const now = deps.now();
  const day = dayOf(now, zone);
  if ((await readsOn(c, day)) >= r.daily_reads)
    throw new KitError("Today's reads are used up: score by hand.", {
      status: 429,
      code: "reader_limit",
    });
  const id = newId("rd");
  await c.query(
    `INSERT INTO tournament_reads (id, at, day, screen_id, outcome) VALUES ($1, $2, $3, $4, 'failed')`,
    [id, now, day, screenId],
  );
  // Available without a key that opens: the dev reader's keyless read.
  if (r.sealed === null || deps.secrets === null)
    return { reader: (deps.devReader as DevReader).keyless, readId: id, sealed: null };
  return {
    reader: deps.readerFor(deps.secrets.openText(r.sealed, aad(tenant))),
    readId: id,
    sealed: r.sealed,
  };
}

export type ReadOutcome = "ok" | "rejected" | ReadReason;

/** Ends the provider billed nothing for: logged, not counted against the day (as pizza's). */
const NOT_BILLED: ReadonlySet<ReadOutcome> = new Set([
  "rejected",
  "rate_limited",
  "service_down",
  "timeout",
  "out_of_credit",
]);

/** How a reserved read ended; a refused key stops the reader only if it is still the key used. */
export async function noteRead(
  c: SqlClient,
  taken: Taken,
  r: { outcome: ReadOutcome; reason: string | null; usage: ReadUsage | null; ms: number },
  now: Date,
): Promise<void> {
  await c.query(
    `UPDATE tournament_reads SET outcome = $2, reason = $3, input_tokens = $4, output_tokens = $5,
       cost_micro_usd = $6, ms = $7, counted = $8 WHERE id = $1`,
    [
      taken.readId,
      r.outcome,
      r.reason?.slice(0, 200) ?? null,
      r.usage?.input_tokens ?? null,
      r.usage?.output_tokens ?? null,
      r.usage === null ? 0 : costMicroUsd(r.usage),
      Math.max(0, Math.round(r.ms)),
      !NOT_BILLED.has(r.outcome),
    ],
  );
  if (taken.sealed === null) return;
  await c.query(
    `UPDATE tournament_reader SET last_used_at = $1${r.outcome === "rejected" ? ", rejected_at = COALESCE(rejected_at, $1)" : ""} WHERE sealed = $2`,
    [now, taken.sealed],
  );
}

async function status(c: SqlClient, deps: AppDeps, zone: string) {
  const r = await row(c);
  return {
    provider: PROVIDER.name,
    model: PROVIDER.model,
    enabled: r.enabled,
    daily_reads: r.daily_reads,
    reads_today: await readsOn(c, dayOf(deps.now(), zone)),
    available: await readerAvailable(c, deps),
    key: {
      set: r.sealed !== null,
      last4: r.last4,
      set_by: r.set_by_user_id === null ? null : { user_id: r.set_by_user_id, name: r.set_by_name },
      set_at: r.set_at?.toISOString() ?? null,
      last_used_at: r.last_used_at?.toISOString() ?? null,
      rejected: r.rejected_at !== null,
    },
  };
}

export type ReaderStatus = Awaited<ReturnType<typeof status>>;

export const readerStatus = (c: SqlClient, deps: AppDeps, zone: string) => status(c, deps, zone);

/** An integrations admin, from where admin may be reached. */
async function integrations(deps: AppDeps, request: FastifyRequest) {
  const session = await signedIn(deps, request);
  if (!session.rights.has(INTEGRATIONS)) throw new MissingRight(`needs ${INTEGRATIONS}`);
  checkAdminAccess(tenantOf(request), request.ip);
  return session;
}

/** Sets or replaces the key (sealed, the last four kept); audited without the key. */
export async function setKey(deps: AppDeps, request: FastifyRequest, apiKey: unknown) {
  const session = await integrations(deps, request);
  checkWritable(request);
  const ctx = tenantOf(request);
  if (typeof apiKey !== "string" || !KEY_RE.test(apiKey.trim()))
    throw invalid("api_key", "the provider's key, 8 to 300 characters without spaces");
  if (deps.secrets === null)
    throw new KitError("No secrets key is set on this platform, so no API key can be kept.", {
      status: 503,
      code: "secrets_unavailable",
    });
  const sealed = deps.secrets.seal(apiKey.trim(), aad(ctx.tenant_id));
  const last4 = apiKey.trim().slice(-4);
  return deps.db.tenant(async (c) => {
    const had = await row(c);
    await ensureRow(c);
    await c.query(
      `UPDATE tournament_reader SET provider = $1, sealed = $2, last4 = $3, set_at = $4, set_by_user_id = $5,
         set_by_name = $6, last_used_at = NULL, rejected_at = NULL`,
      [PROVIDER.id, sealed, last4, deps.now(), session.userId, session.userName],
    );
    await deps.audit({
      tenant_id: ctx.tenant_id,
      actor_user_id: session.userId,
      action: had.sealed === null ? "tournament.reader_key.set" : "tournament.reader_key.replaced",
      target: { type: "integration", id: "tournament_reader" },
      changes: { last4: { old: had.last4, new: last4 } },
    });
    return status(c, deps, ctx.time_zone);
  });
}

export async function revokeKey(deps: AppDeps, request: FastifyRequest) {
  const session = await integrations(deps, request);
  checkWritable(request);
  const ctx = tenantOf(request);
  return deps.db.tenant(async (c) => {
    const had = await row(c);
    if (had.sealed !== null) {
      await c.query(
        `UPDATE tournament_reader SET provider = NULL, sealed = NULL, last4 = NULL, set_at = NULL,
           set_by_user_id = NULL, set_by_name = NULL, last_used_at = NULL, rejected_at = NULL`,
        [],
      );
      await deps.audit({
        tenant_id: ctx.tenant_id,
        actor_user_id: session.userId,
        action: "tournament.reader_key.revoked",
        target: { type: "integration", id: "tournament_reader" },
        changes: { last4: { old: had.last4, new: null } },
      });
    }
    return status(c, deps, ctx.time_zone);
  });
}

/** The lead turns the reader on or off for the event and sets its daily bound. */
export async function setReader(
  deps: AppDeps,
  request: FastifyRequest,
  b: Record<string, unknown>,
) {
  await crew(deps, request, [SETTINGS]);
  checkWritable(request);
  const ctx = tenantOf(request);
  return deps.db.tenant(async (c) => {
    const had = await row(c);
    await ensureRow(c);
    await c.query(`UPDATE tournament_reader SET enabled = $1, daily_reads = $2`, [
      bool(b, "enabled", had.enabled),
      int(b, "daily_reads", 1, 1000, had.daily_reads),
    ]);
    return status(c, deps, ctx.time_zone);
  });
}

export function readerRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get("/api/tournament/reader", async (request) => {
    await crew(deps, request, [SETTINGS, CREW]);
    return deps.db.tenant((c) => status(c, deps, tenantOf(request).time_zone));
  });
  app.put("/api/tournament/reader", async (request) => setReader(deps, request, body(request)));
  app.put("/api/tournament/reader/key", async (request) =>
    setKey(deps, request, body(request).api_key),
  );
  app.delete("/api/tournament/reader/key", async (request) => revokeKey(deps, request));
}
