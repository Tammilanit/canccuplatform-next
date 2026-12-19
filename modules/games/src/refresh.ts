/**
 * The daily refresh (D3 A, E6 A): Discord's list read again; when it changed, each event's
 * entries take Discord's new names, aliases and Steam sku. An organiser's own name stays (it is
 * kept apart and wins in every read).
 */
import { withTenant } from "@lanstage/kit";
import type { Outbox } from "@lanstage/kit";
import type { Db } from "./db.js";
import { refreshList } from "./list.js";
import type { ListSource, RefreshResult } from "./list.js";
import { gameView } from "./model.js";
import type { Entry } from "./model.js";
import { bump, entry } from "./store.js";

export const REFRESH_MS = 24 * 3600_000;
/** After a failed refresh, the next try comes sooner; the last good list serves meanwhile. */
export const RETRY_MS = 3600_000;

export async function refresh(
  deps: { db: Db; outbox: Outbox; now: () => Date },
  source: ListSource,
): Promise<RefreshResult> {
  const result = await refreshList((fn) => deps.db.global(fn), source, deps.now());
  if (!result.changed) return result;
  const { rows } = await deps.db.global((c) => c.query(`SELECT tenant_id FROM games_tenants`, []));
  for (const { tenant_id } of rows as { tenant_id: string }[]) {
    await withTenant(tenant_id, async () => {
      await deps.db.tenant(async (c) => {
        const { rows: renamed } = await c.query(
          `UPDATE games_entries e SET name = l.name,
             name_aliases = ARRAY(SELECT a FROM unnest(ARRAY[l.name] || l.aliases) WITH ORDINALITY
               AS u(a, n) GROUP BY a ORDER BY min(n)),
             steam_sku = l.steam_sku, revision = e.revision + 1
           FROM games_list l
           WHERE l.id = e.list_id AND e.status <> 'merged'
             AND (e.name <> l.name OR e.steam_sku IS DISTINCT FROM l.steam_sku
               OR NOT (e.name_aliases @> (ARRAY[l.name] || l.aliases)
                       AND (ARRAY[l.name] || l.aliases) @> e.name_aliases))
           RETURNING e.id`,
          [],
        );
        if (renamed.length === 0) return;
        const v = await bump(c);
        for (const { id } of renamed as { id: string }[]) {
          const e = (await entry(c, id)) as Entry;
          if (e.status !== "active") continue;
          await deps.outbox.add(
            c,
            "games.game.changed",
            { game: gameView(e), changed: ["name"], catalogue_version: v, actor_user_id: null },
            { version: 1 },
          );
        }
      });
      await deps.outbox.flush();
    });
  }
  return result;
}
