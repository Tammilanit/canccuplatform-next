/**
 * A living zone's shape row (`screen_zone_shapes`, migration 023; #1496 plan D3), read in the
 * event's tenant context. Only the live compose writes it, with a compare-and-set on what it read,
 * so two containers composing the same zone at once store one shape and one T.
 */
import type { SqlClient } from "@lanstage/kit";
import { SHAPES, isShape } from "./layouts-living.js";
import type { ShapeRow } from "./shape-step.js";

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** The zone's row, or null: none yet, or one of a zone made again under the same key. */
export async function readShape(
  c: SqlClient,
  zoneKey: string,
  epoch: string,
): Promise<ShapeRow | null> {
  const { rows } = await c.query(
    `SELECT epoch, shape, since, wanted, wanted_since, photo_key, photo_at, pending
       FROM screen_zone_shapes WHERE zone_key = $1`,
    [zoneKey],
  );
  const r = rows[0];
  if (r === undefined || r.epoch !== epoch) return null;
  return {
    shape: r.shape,
    since: Number(r.since),
    wanted: r.wanted,
    wanted_since: Number(r.wanted_since),
    photo_key: (r.photo_key as string | null) ?? null,
    photo_at: num(r.photo_at),
    pending: (r.pending as ShapeRow["pending"]) ?? null,
  } as ShapeRow;
}

/**
 * Every zone's shape now, as its landscape layout's id (the zones list draws that layout), by key:
 * rows of a zone made again under the same key are left out. A shape is not a layout id: `big`
 * plays `pulse` and `six` plays `dashboard`.
 */
export async function readShapes(c: SqlClient): Promise<Map<string, string>> {
  const { rows } = await c.query(
    `SELECT s.zone_key, s.shape FROM screen_zone_shapes s
       JOIN screen_zones z ON z.key = s.zone_key AND z.epoch = s.epoch`,
  );
  const shapes = new Map<string, string>();
  for (const r of rows) if (isShape(r.shape)) shapes.set(r.zone_key as string, SHAPES[r.shape].landscape); // prettier-ignore
  return shapes;
}

export const sameRow = (a: ShapeRow, b: ShapeRow) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Stores `next` where the row is still `old` (null: none, or another epoch's). False: another
 * container wrote first; the caller reads the winner's row and composes from it.
 */
export async function writeShape(
  c: SqlClient,
  zoneKey: string,
  epoch: string,
  old: ShapeRow | null,
  next: ShapeRow,
): Promise<boolean> {
  if (old !== null && sameRow(old, next)) return true;
  const values = [zoneKey, epoch, next.shape, next.since, next.wanted, next.wanted_since, next.photo_key, next.photo_at, next.pending === null ? null : JSON.stringify(next.pending)]; // prettier-ignore
  if (old === null) {
    const { rows } = await c.query(
      `INSERT INTO screen_zone_shapes (zone_key, epoch, shape, since, wanted, wanted_since, photo_key, photo_at, pending)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       ON CONFLICT (tenant_id, zone_key) DO UPDATE SET epoch = EXCLUDED.epoch, shape = EXCLUDED.shape,
         since = EXCLUDED.since, wanted = EXCLUDED.wanted, wanted_since = EXCLUDED.wanted_since,
         photo_key = EXCLUDED.photo_key, photo_at = EXCLUDED.photo_at, pending = EXCLUDED.pending
       WHERE screen_zone_shapes.epoch <> EXCLUDED.epoch
       RETURNING zone_key`,
      values,
    );
    return rows.length === 1;
  }
  const { rows } = await c.query(
    `UPDATE screen_zone_shapes SET shape = $3, since = $4, wanted = $5, wanted_since = $6,
       photo_key = $7, photo_at = $8, pending = $9::jsonb
     WHERE zone_key = $1 AND epoch = $2 AND shape = $10 AND since = $11 AND wanted = $12
       AND wanted_since = $13 AND photo_key IS NOT DISTINCT FROM $14
       AND photo_at IS NOT DISTINCT FROM $15 AND pending IS NOT DISTINCT FROM $16::jsonb
     RETURNING zone_key`,
    [...values, old.shape, old.since, old.wanted, old.wanted_since, old.photo_key, old.photo_at, old.pending === null ? null : JSON.stringify(old.pending)], // prettier-ignore
  );
  return rows.length === 1;
}

/**
 * Forgets the zone's row, so a zone that lives again starts from the rule's shape at once, as a
 * new zone does, never from the shape it stored before a hold (window, scene or the crew's).
 * With `read`: only that row, so a stale held compose never drops the row a living one just wrote.
 */
export async function forgetShape(c: SqlClient, zoneKey: string, read?: ShapeRow): Promise<void> {
  if (read === undefined) {
    await c.query(`DELETE FROM screen_zone_shapes WHERE zone_key = $1`, [zoneKey]);
    return;
  }
  await c.query(
    `DELETE FROM screen_zone_shapes WHERE zone_key = $1 AND since = $2 AND wanted_since = $3`,
    [zoneKey, read.since, read.wanted_since],
  );
}
