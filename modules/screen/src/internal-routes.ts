/**
 * What Moments asks Screen (contracts/screen.md, For Moments): a zone's energy and its sound
 * screen for the sound gates (D16, E12, E13), an asset its library links (D23), and the event's
 * images with their files for the crew spotlight's photo picker (#624), and the zones' names its
 * pages show instead of keys (#638), the layouts its Scenes editor picks from (#1705), and how
 * long "Pizza is here" holds the full screen, which admin gives only to Screen as Screen's setting
 * (#1184); and admin's control center asks how many
 * screens are paired and online (#744). Module calls
 * by the service name, so they name the event in `tenant_id` and need the kit's service identity
 * (app.ts installs it for `/internal/screen/`); no Caddy route reaches them.
 */
import { open } from "node:fs/promises";
import type { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { ServiceForbidden, withTenant } from "@lanstage/kit";
import type { EventFiles, TenantResolver } from "@lanstage/kit";
import { filePath } from "./assets/files.js";
import { ASSET_SELECT, fileUrl, viewAsset } from "./assets/store.js";
import type { AssetRow } from "./assets/store.js";
import { foodFullMinutesOf } from "./compose/arc.js";
import { LIVING } from "./compose/layouts-living.js";
import { composeZone } from "./compose/state.js";
import type { ComposeDeps, ZoneComposed } from "./compose/state.js";
import { healthOf } from "./health.js";
import { notFound } from "./http.js";
import { layoutsOf } from "./studio/event-layouts.js";
import { LAYOUT_EN } from "./studio/layout-messages.js";

type Query = { Querystring: { tenant_id?: string } };

/**
 * The sound gates' energy: the zone's scene's quiet mode, or quiet hours while it has none (a
 * scene takes the day's phase's place, D5); else its level, which the scene already set. None
 * moves as calm.
 */
export function energyOf(z: Pick<ZoneComposed, "phase" | "display" | "scene">): string {
  if (z.scene === null ? z.phase === "quiet_hours" : z.scene.quiet) return "quiet";
  const level = z.display.motion_level;
  return level === "party" || level === "lively" ? level : "calm";
}

export function internalRoutes(
  app: FastifyInstance,
  deps: ComposeDeps & { tenants: TenantResolver; filesRoot: string; files: EventFiles },
): void {
  const event = async (tenant: string | undefined) => {
    const ctx = tenant === undefined || tenant === "" ? null : await deps.tenants.byId(tenant);
    if (ctx === null) throw notFound();
    return ctx;
  };
  const now = () => (deps.now ?? Date.now)();

  app.get<Query & { Params: { zone_key: string } }>(
    "/internal/screen/zones/:zone_key/sound",
    async (request) => {
      const ctx = await event(request.query.tenant_id);
      return withTenant(ctx.tenant_id, async () => {
        const host = ctx.primary_hostname ?? "localhost";
        const z = await composeZone(deps, ctx, host, request.params.zone_key, undefined, false);
        if (z === null) throw notFound();
        // A scene's sound switch wins over the zone's while it names one (null keeps the zone's).
        const id = (z.scene?.sound ?? z.zone.sound.enabled) ? z.zone.sound.device_id : null;
        if (id === null) return { energy: energyOf(z), device: null };
        const { rows } = await deps.db.tenant((c) =>
          c.query(`SELECT name FROM devices WHERE id = $1`, [id]),
        );
        const health = (await healthOf(deps.kv, [id], now())).get(id) ?? {};
        return {
          energy: energyOf(z),
          device: {
            id,
            name: (rows[0]?.name as string | undefined) ?? id,
            online: health.online === true,
            audio_unlocked:
              typeof health.audio_unlocked === "boolean" ? health.audio_unlocked : null,
          },
        };
      });
    },
  );

  app.get<Query & { Params: { asset_id: string } }>(
    "/internal/screen/assets/:asset_id",
    async (request) => {
      const ctx = await event(request.query.tenant_id);
      return withTenant(ctx.tenant_id, () =>
        deps.db.tenant((c) => viewAsset(c, request.params.asset_id, now())),
      );
    },
  );

  // Moments' pages say "Main hall", not `main` (#638); a zone never seeded is simply not listed.
  app.get<Query>("/internal/screen/zones", async (request) => {
    const ctx = await event(request.query.tenant_id);
    const { rows } = await withTenant(ctx.tenant_id, () =>
      deps.db.tenant((c) => c.query(`SELECT key, name FROM screen_zones ORDER BY key`, [])),
    );
    return { zones: rows.map((r) => ({ key: r.key as string, name: r.name as string })) };
  });

  // The Scenes editor picks a layout as Studio offers it: its name and its boxes in miniature.
  // Living comes first, as in Studio's zone editor (shape-words.ts withLiving), drawn on One big's
  // boxes: no shape is playing for a scene still to come.
  app.get<Query>("/internal/screen/layouts", async (request) => {
    const ctx = await event(request.query.tenant_id);
    const known = await layoutsOf(deps.sources, ctx.tenant_id);
    const pulse = known.find((l) => l.id === "pulse");
    const layouts = pulse === undefined ? known : [{ ...pulse, id: LIVING, name: LAYOUT_EN["layout.living"] }, ...known]; // prettier-ignore
    return {
      layouts: layouts.map((l) => ({
        id: l.id,
        name: typeof l.name === "string" && l.name !== "" ? l.name : l.id,
        aspect: l.aspect,
        grid: l.grid,
        areas: l.regions.map((r) => r.area),
      })),
    };
  });

  app.get<Query>("/internal/screen/food-hold", async (request) => {
    const ctx = await event(request.query.tenant_id);
    return withTenant(ctx.tenant_id, async () => {
      // Read afresh, as an arrival is rare: the held copy may not have followed a change yet. A
      // failed read answers with what Screen holds.
      const fresh = deps.settings.load?.(ctx.tenant_id) ?? deps.settings.ensure();
      await fresh.catch(() => deps.settings.ensure());
      return { food_full_minutes: foodFullMinutesOf((key, fallback) => deps.settings.get(key, fallback)) }; // prettier-ignore
    });
  });

  // Admin's Screens tile (#744): counts only, and only for admin.
  app.get<Query>("/internal/screen/status", async (request) => {
    if (request.service !== "admin")
      throw new ServiceForbidden(`module ${request.service ?? "none"} may not call this`);
    const ctx = await event(request.query.tenant_id);
    // Health records sit under the tenant's keys, so they are read in its context too.
    return withTenant(ctx.tenant_id, async () => {
      const ids = await deps.db.tenant(async (c) => {
        // `devices` is one global table without RLS: the event's screens are those it holds now.
        const { rows } = await c.query(
          `SELECT id FROM devices WHERE current_tenant_id = $1 AND revoked_at IS NULL`,
          [ctx.tenant_id],
        );
        return rows.map((r) => r.id as string);
      });
      const health = await healthOf(deps.kv, ids, now());
      const online = ids.filter((id) => health.get(id)?.online === true).length;
      return { devices: ids.length, online };
    });
  });

  // The picker shows at most this many, newest first: a crew phone scrolls a short grid.
  app.get<Query>("/internal/screen/images", async (request) => {
    const ctx = await event(request.query.tenant_id);
    const rows = await withTenant(ctx.tenant_id, () =>
      deps.db.tenant(async (c) => {
        const { rows } = await c.query(
          `${ASSET_SELECT} WHERE a.kind = 'image' AND v.file IS NOT NULL
           ORDER BY a.created_at DESC, a.id DESC LIMIT ${String(IMAGES_LISTED)}`,
          [],
        );
        return rows as unknown as AssetRow[];
      }),
    );
    return {
      images: rows.map((r) => ({ id: r.id, title: r.title, url: fileUrl(r.file ?? "") })),
    };
  });

  // Crew without `screen.content.read` see the thumbnails through Moments; only images go.
  app.get<Query & { Params: { asset_id: string } }>(
    "/internal/screen/images/:asset_id",
    async (request, reply) => {
      const ctx = await event(request.query.tenant_id);
      // The file's path names the tenant, so it is built inside the tenant's context too.
      const found = await withTenant(ctx.tenant_id, async () => {
        const row = await deps.db.tenant(async (c) => {
          const { rows } = await c.query(`${ASSET_SELECT} WHERE a.id = $1`, [
            request.params.asset_id,
          ]);
          return rows[0] as unknown as AssetRow | undefined;
        });
        if (row?.kind !== "image" || row.file === null || row.mime_type === null) return null;
        const handle = await open(filePath(deps.filesRoot, row.file), "r").catch(() => null);
        const opened: { stream: Readable; size: number } | null =
          handle === null
            ? await deps.files.open(`files/${row.file}`)
            : { stream: handle.createReadStream(), size: (await handle.stat()).size };
        return opened === null ? null : { ...opened, mime: row.mime_type };
      });
      if (found === null) throw notFound();
      if (found.size >= 0) void reply.header("content-length", found.size);
      return reply
        .header("content-type", found.mime)
        .header("x-content-type-options", "nosniff")
        .send(found.stream);
    },
  );
}

const IMAGES_LISTED = 60;
