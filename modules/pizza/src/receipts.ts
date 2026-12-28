/**
 * Receipts (#644; contracts/pizza.md, Receipts): photos of what the pizzeria was paid, kept with
 * the order in the files volume, per event, location stripped. A receipt can show card digits, so
 * only the holder, the crew and the organiser (`pizza.record.read`) see one, and every photo of the
 * event goes at the 12-month anonymisation.
 */
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { KitError, NotSignedIn, tenantFile } from "@lanstage/kit";
import type { Caller } from "./policy.js";
import type { SqlClient, TenantContext } from "@lanstage/kit";
import { eventArchived, notFound, ok, tenantOf, whoIs, write } from "./http.js";
import type { AppDeps } from "./http.js";
import { Conflict, cannot } from "./conflicts.js";
import { keyOf, storedAnswer } from "./idempotency.js";
import { newId } from "./ids.js";
import { CALLED_IN } from "./model.js";
import { PHOTO_TYPES, cleanPhoto, photoOf } from "./photos.js";
import { authorize } from "./policy.js";
import { facts, orderFor } from "./present.js";
import { getOrder, logStep } from "./store.js";
import type { OrderRow } from "./store.js";

/** Enough for an order paid in parts; more is a mistake, not a receipt. */
export const MAX_RECEIPTS = 10;

export interface ReceiptRow {
  id: string;
  order_id: string;
  file: string;
  type: string;
  bytes: number;
  added_at: Date;
  added_by_user_id: string | null;
  added_by_name: string | null;
  read: Record<string, unknown> | null;
}

const MODULE = "pizza";
export const receiptPath = (root: string, file: string) =>
  tenantFile(MODULE, `receipts/${file}`, root);

export function receiptView(r: ReceiptRow) {
  return {
    id: r.id,
    order_id: r.order_id,
    type: r.type,
    bytes: r.bytes,
    added_at: r.added_at.toISOString(),
    added_by:
      r.added_by_user_id === null ? null : { user_id: r.added_by_user_id, name: r.added_by_name },
    read: r.read,
  };
}

export async function receiptsOf(c: SqlClient, orderId: string): Promise<ReceiptRow[]> {
  const { rows } = await c.query(
    `SELECT * FROM pizza_receipts WHERE order_id = $1 ORDER BY added_at, id`,
    [orderId],
  );
  return rows as unknown as ReceiptRow[];
}

export async function getReceipt(c: SqlClient, id: string): Promise<ReceiptRow | null> {
  const { rows } = await c.query(`SELECT * FROM pizza_receipts WHERE id = $1`, [id]);
  return (rows[0] as ReceiptRow | undefined) ?? null;
}

/** The receipt and its order, for a caller who may `action` on that order's money. */
export async function receiptFor(
  c: SqlClient,
  deps: AppDeps,
  request: Parameters<typeof tenantOf>[0],
  id: string,
  action: "receipt.read" | "receipt.add",
): Promise<{ receipt: ReceiptRow; order: OrderRow }> {
  const { caller } = await whoIs(deps, request);
  const receipt = await getReceipt(c, id);
  if (receipt === null) throw notFound("receipt");
  const order = (await getOrder(c, receipt.order_id)) as OrderRow;
  authorize(action, caller, facts(tenantOf(request), deps.now(), order));
  return { receipt, order };
}

/**
 * Every receipt photo of the event, at the anonymisation and when the event is deleted: `files`
 * are the receipts' file names, read before their rows go. Each is removed through tenants first,
 * so a copy in the event's bucket goes too (contracts/tenants.md, Event storage); a tenants that
 * does not answer fails the whole delete, which the event's handler then runs again.
 */
export async function deleteReceiptFiles(
  deps: Pick<AppDeps, "filesRoot" | "files">,
  files: string[],
): Promise<void> {
  for (const file of files) await deps.files.remove(`receipts/${file}`);
  await rm(dirname(receiptPath(deps.filesRoot, "x")), { recursive: true, force: true });
}

/** The receipts' file names, for `deleteReceiptFiles`. */
export async function receiptFiles(c: SqlClient): Promise<string[]> {
  const { rows } = await c.query(`SELECT file FROM pizza_receipts`, []);
  return (rows as { file: string }[]).map((r) => r.file);
}

/**
 * Offers again the receipts that rows name and that are still on the platform (a lost offer).
 * Never the whole tree: a file whose write failed has no row, must not move, and so is still
 * found by the anonymisation's folder delete.
 */
export async function reofferReceipts(
  deps: Pick<AppDeps, "filesRoot" | "files">,
  c: SqlClient,
): Promise<void> {
  for (const file of await receiptFiles(c)) {
    const size = await stat(receiptPath(deps.filesRoot, file)).then(
      (s) => s.size,
      () => null,
    );
    if (size !== null) await deps.files.offer(`receipts/${file}`, size);
  }
}

/** The photo, wherever it is kept; null when it is gone. */
export async function readReceipt(deps: AppDeps, file: string): Promise<Buffer | null> {
  const opened = await deps.files.open(`receipts/${file}`);
  if (opened === null) return null;
  const chunks: Buffer[] = [];
  for await (const chunk of opened.stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

export function receiptRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.post<{ Params: { id: string } }>("/api/pizza/orders/:id/receipts", async (request, reply) => {
    // The sender first (#1696): re-encoding is the slow part, so nobody who may not add a receipt
    // gets the server to do it. Then re-encoded before the order's lock is taken, holding nobody
    // up, and checked again under the lock, since the order may move on meanwhile. A retry whose
    // key already answered skips both: write()'s once() replays that answer (E2).
    const replay = await mayAdd(deps, request, request.params.id);
    const early = replay ? null : await cleanOf(request);
    // Offered to the event's bucket only once its row committed: a failed write's file is never
    // moved, so the anonymisation, which deletes the folder, still finds it.
    const written: { file?: string; bytes?: number } = {};
    const answered = await write(deps, request, reply, async (c, w) => {
      const order = await getOrder(c, request.params.id, true);
      if (order === null) throw notFound();
      addable(order, w.caller, w.ctx, w.now);
      // Under the lock only when the stored answer went (a day old) between mayAdd and here.
      const { image: clean, type } = early ?? (await cleanOf(request));
      if ((await receiptsOf(c, order.id)).length >= MAX_RECEIPTS) {
        throw new Conflict("too_many_receipts", `An order keeps at most ${MAX_RECEIPTS} receipts.`);
      }
      const id = newId("pr");
      const file = `${id}.${(PHOTO_TYPES[type] as { ext: string }).ext}`;
      const path = receiptPath(deps.filesRoot, file);
      // Written before the row: a transaction that fails after leaves a file no row names, which
      // the anonymisation still deletes with the whole folder.
      await onVolume(async () => {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, clean);
      });
      const { rows } = await c.query(
        `INSERT INTO pizza_receipts (id, order_id, file, type, bytes, added_at, added_by_user_id, added_by_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [id, order.id, file, type, clean.length, w.now, w.session.userId, w.session.userName],
      );
      await logStep(
        c,
        order.id,
        w.now,
        { user_id: w.session.userId, name: w.session.userName },
        "receipt_added",
      );
      written.file = file;
      written.bytes = clean.length;
      return ok(receiptView(rows[0] as unknown as ReceiptRow), 201);
    });
    if (written.file !== undefined && written.bytes !== undefined)
      await deps.files.offer(`receipts/${written.file}`, written.bytes);
    return answered;
  });

  app.get<{ Params: { id: string } }>("/api/pizza/orders/:id/receipts", async (request) => {
    const ctx = tenantOf(request);
    const { caller } = await whoIs(deps, request);
    return deps.db.tenant(async (c) => {
      const { order } = await orderFor(
        c,
        request.params.id,
        "receipt.read",
        caller,
        ctx,
        deps.now(),
      );
      return { receipts: (await receiptsOf(c, order.id)).map(receiptView) };
    });
  });

  app.get<{ Params: { id: string } }>("/api/pizza/receipts/:id/photo", async (request, reply) => {
    const { receipt } = await deps.db.tenant((c) =>
      receiptFor(c, deps, request, request.params.id, "receipt.read"),
    );
    const bytes = await readReceipt(deps, receipt.file);
    if (bytes === null) throw notFound("receipt");
    return reply
      .type(receipt.type)
      .header("cache-control", "private, no-store")
      .header("x-content-type-options", "nosniff")
      .send(bytes);
  });
}

/** Whether this caller may add a receipt to this order now; throws why not. */
function addable(order: OrderRow, caller: Caller, ctx: TenantContext, now: Date): void {
  authorize("receipt.add", caller, facts(ctx, now, order));
  if (order.state === "cancelled" || !CALLED_IN.includes(order.state)) throw cannot("total", order);
}

/**
 * The write's own checks, before the photo is read: a session, an open event, a key, then either
 * the key's stored answer (true: a retry, which write() replays whatever the order is now) or the
 * right and the order.
 */
async function mayAdd(deps: AppDeps, request: FastifyRequest, id: string): Promise<boolean> {
  const ctx = tenantOf(request);
  const { session, caller } = await whoIs(deps, request);
  if (session === null || caller === null) throw new NotSignedIn("sign in first");
  if (ctx.status === "archived") throw eventArchived();
  const key = keyOf(request.headers["idempotency-key"]);
  const now = deps.now();
  return deps.db.tenant(async (c) => {
    if ((await storedAnswer(c, session.userId, key)) !== null) return true;
    const order = await getOrder(c, id);
    if (order === null) throw notFound();
    addable(order, caller, ctx, now);
    return false;
  });
}

async function cleanOf(request: FastifyRequest) {
  const { photo, type } = photoOf(request.body, request.headers["content-type"]);
  return cleanPhoto(photo, type);
}

/** A volume the module may not write answers 503 an operator can act on, not a 500. */
async function onVolume(fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    const code = (err as { code?: unknown }).code;
    if (code === "EACCES" || code === "EPERM" || code === "EROFS" || code === "ENOSPC") {
      throw new KitError(
        "The files volume cannot be written, so receipts are off. Tell an operator.",
        {
          status: 503,
          code: "files_unavailable",
        },
      );
    }
    throw err;
  }
}
