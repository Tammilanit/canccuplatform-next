/**
 * `GET /internal/screen/readiness` (contracts/screen.md, For admin; #1599): what admin's "Before
 * the doors open" asks of the screens. Every zone of the event has a paired screen that is
 * online: one assigned to the zone, mirroring it, or mirroring a screen of it.
 */
import type { FastifyInstance } from "fastify";
import { onlyAdminReadiness, readinessBody, withTenant } from "@lanstage/kit";
import type { ReadinessCheck, TenantResolver } from "@lanstage/kit";
import type { Db } from "./db.js";
import { healthOf } from "./health.js";
import type { Kv } from "./kv.js";
import { notFound } from "./http.js";

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const READ = "screen.devices.read";
const PAIR = "screen.devices.pair";
const DEVICES = "/admin/screen/devices";

const word = (n: number): string => WORDS[n] ?? String(n);
const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function names(list: readonly string[]): string {
  const all = [...list].sort((a, b) => a.localeCompare(b));
  const last = all.pop() ?? "";
  return `${all.length > 0 ? `${all.join(", ")} and ` : ""}${last}.`;
}

interface Zone {
  name: string;
  screens: string[];
}

/** The check from each zone's screens and which screens are online. */
export function zonesCheck(zones: readonly Zone[], online: ReadonlySet<string>): ReadinessCheck {
  const without = zones.filter((z) => !z.screens.some((id) => online.has(id)));
  const unpaired = without.every((z) => z.screens.length === 0);
  let text: string;
  let why: string;
  if (zones.length === 0 || zones.every((z) => z.screens.length === 0)) {
    text = "No screen is paired";
    why = "Nothing shows in the hall yet.";
  } else if (without.length === 1) {
    const [{ name, screens }] = without as [Zone];
    text = screens.length === 0 ? `${name} has no screen` : `${name} has no screen online`;
    const others = zones.length - 1;
    if (others === 0) why = "Nothing shows in the hall.";
    else why = `The other ${others === 1 ? "place has" : `${word(others)} places have`} one.`;
  } else {
    text = `${upper(word(without.length))} places have no screen ${unpaired ? "paired" : "online"}`;
    why = names(without.map((z) => z.name));
  }
  return {
    id: "screen.zones",
    name: "screens",
    severity: "minor",
    ready: without.length === 0 && zones.length > 0,
    text,
    why,
    read_right: READ,
    fix: unpaired
      ? { href: DEVICES, label: "Pair a screen", right: PAIR }
      : { href: DEVICES, label: "Check the screens", right: READ },
  };
}

export function readinessRoutes(
  app: FastifyInstance,
  deps: { db: Db; kv: Kv; tenants: TenantResolver; now?: () => number },
): void {
  app.get<{ Querystring: { tenant_id?: string } }>(
    "/internal/screen/readiness",
    async (request) => {
      onlyAdminReadiness(request.service);
      const tenant = request.query.tenant_id;
      const ctx = tenant === undefined || tenant === "" ? null : await deps.tenants.byId(tenant);
      if (ctx === null) throw notFound();
      return withTenant(ctx.tenant_id, async () => {
        const { zones, rows } = await deps.db.tenant(async (c) => ({
          zones: (await c.query(`SELECT key, name FROM screen_zones ORDER BY key`, [])).rows,
          // `devices` is global: the event's screens are those it holds now, not revoked.
          rows: (
            await c.query(
              `SELECT a.device_id, a.zone_key, a.mirror_zone_key, m.zone_key AS mirror_of_zone
                 FROM screen_assignments a
                 JOIN devices d ON d.id = a.device_id
                 LEFT JOIN screen_assignments m ON m.device_id = a.mirror_device_id
                WHERE d.current_tenant_id = $1 AND d.revoked_at IS NULL`,
              [ctx.tenant_id],
            )
          ).rows,
        }));
        const ids = rows.map((r) => r.device_id as string);
        const health = await healthOf(deps.kv, ids, (deps.now ?? Date.now)());
        const online = new Set(ids.filter((id) => health.get(id)?.online === true));
        const list = zones.map((z) => ({
          name: z.name as string,
          screens: rows
            .filter((r) => [r.zone_key, r.mirror_zone_key, r.mirror_of_zone].includes(z.key))
            .map((r) => r.device_id as string),
        }));
        return readinessBody([zonesCheck(list, online)]);
      });
    },
  );
}
