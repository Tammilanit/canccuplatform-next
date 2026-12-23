/**
 * The living layout's zone rules (#1496; contracts/screen.md, The living layout): the change-over
 * of zones saved before it (read-time, no backfill), a living zone's `regions` (shared settings,
 * never hand-set boxes), and the hold (`PUT /api/screen/zones/{zone_key}/hold`).
 */
import type { FastifyInstance } from "fastify";
import { handSetBoxes, ownLayoutId } from "./compose/box-settings.js";
import { LIVING } from "./compose/layouts-living.js";
import { forgetShape } from "./compose/shape-store.js";
import { MAX_LAYOUTS } from "./zone-input.js";
import { actorOf, assertWritable, body, invalidRequest, needs, notFound, tenantOf, versionConflict } from "./http.js"; // prettier-ignore
import type { ZoneDeps } from "./zones.js";

type Regions = Record<string, Record<string, unknown>>;

const unset = (regions: Regions | null | undefined): boolean =>
  Object.values(regions ?? {}).every((s) => Object.keys(s ?? {}).length === 0);

/**
 * A zone saved before the living layout (`living_known` false) as it reads now: on `null`,
 * `pulse` or `dashboard` with no box set by hand it is living; otherwise it holds its layout with
 * its boxes as they are. A held `null` stays `null`, not `pulse`: on a portrait screen it draws
 * the 9:16 Pulse, as before, where a `pulse` with hand-set boxes keeps its own grid (U3 A).
 * Rows saved since pass unchanged.
 */
export function changeOver<
  R extends { layout_id: string | null; regions: Regions; living_known?: boolean },
>(row: R): R {
  // prettier-ignore
  if (row.living_known !== false) return row;
  const old = row.layout_id;
  const living = (old === null || old === "pulse" || old === "dashboard") && handSetBoxes(row.regions).length === 0; // prettier-ignore
  return { ...row, layout_id: living ? LIVING : old };
}

/** 400 for a living zone's `regions` that set a box by hand: that is a hold. */
export function livingRegionsError(regions: Regions): string | null {
  const [box] = handSetBoxes(regions);
  if (box === undefined) return null;
  return `\`regions.${box}\` sets the box by hand, which holds the screen: hold a shape first (PUT …/hold), or leave out widgets, pin, area and hidden.`; // prettier-ignore
}

type ByKey = { Params: { zone_key: string } };

/** Holds a shape or any layout (`layout_id`), or lets go (`null`: living), swapping the boxes' settings. */
export function holdRoute(
  app: FastifyInstance,
  deps: ZoneDeps,
  view: (row: Record<string, unknown>) => Record<string, unknown>,
  columns: string,
): void {
  app.put<ByKey>(
    "/api/screen/zones/:zone_key/hold",
    { preHandler: needs(deps.rights, "screen.zones.write") },
    async (request) => {
      // prettier-ignore
      const ctx = tenantOf(request);
      assertWritable(ctx);
      const b = body(request);
      const to = b.layout_id ?? LIVING;
      if (typeof to !== "string" || !/^[a-z0-9_]{1,40}$/.test(to)) throw invalidRequest("`layout_id` must be a layout id such as `busy`, or null to let go."); // prettier-ignore
      if (typeof b.revision !== "number") throw invalidRequest("`revision` is required: send the revision you read."); // prettier-ignore
      const actor = actorOf(request);
      const saved = await deps.db.tenant(async (c) => {
        const { rows } = await c.query(`SELECT ${columns} FROM screen_zones WHERE key = $1 FOR UPDATE`, [request.params.zone_key]); // prettier-ignore
        const raw = rows[0];
        if (raw === undefined) throw notFound();
        const before = changeOver(raw as { layout_id: string | null; regions: Regions; living_known?: boolean; regions_by_layout?: Record<string, Regions> | null; revision: number }); // prettier-ignore
        if (before.revision !== b.revision) throw versionConflict();
        // A held `null` keeps its settings under `pulse`, its own layout (box-settings.ts).
        const from = before.layout_id;
        if (from === to) return null;
        const byLayout: Record<string, Regions> = { ...(before.regions_by_layout ?? {}), [ownLayoutId(from)]: before.regions }; // prettier-ignore
        const regions = byLayout[to] ?? {};
        // A layout with nothing set keeps no entry, and the swap keeps the limit a save checks, so
        // the zone stays savable (zone-input.ts).
        const kept = Object.fromEntries(Object.entries(byLayout).filter(([id, r]) => id !== to && !unset(r))); // prettier-ignore
        if (Object.keys(kept).length > MAX_LAYOUTS) throw invalidRequest(`The zone keeps box settings for ${String(MAX_LAYOUTS)} other layouts, the most it can: clear one layout's settings in Studio, or hold one of those layouts.`); // prettier-ignore
        const after = await c.query(
          `UPDATE screen_zones SET layout_id = $2, regions = $3, regions_by_layout = $4, living_known = true,
           revision = revision + 1, updated_at = now() WHERE key = $1 RETURNING ${columns}`,
          [request.params.zone_key, to, JSON.stringify(regions), JSON.stringify(kept)],
        );
        // The way back to living starts from the rule's shape at once (shape-store.ts).
        await forgetShape(c, request.params.zone_key);
        await deps.audit({
          tenant_id: ctx.tenant_id,
          actor_user_id: actor,
          action: "screen.zone.changed",
          target: { type: "zone", id: request.params.zone_key },
          changes: { layout_id: { from, to } },
        });
        return after.rows[0] ?? null;
      });
      if (saved === null) {
        const { rows } = await deps.db.tenant((c) => c.query(`SELECT ${columns} FROM screen_zones WHERE key = $1`, [request.params.zone_key])); // prettier-ignore
        return view(rows[0] ?? {});
      }
      const changed = ["layout_id", "regions", "regions_by_layout"];
      await deps.bus.publish("screen.zone.saved", { zone_key: request.params.zone_key, revision: saved.revision, changed, actor_user_id: actor }, { version: 1 }); // prettier-ignore
      return view(saved);
    },
  );
}
