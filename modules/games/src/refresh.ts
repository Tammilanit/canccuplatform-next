/**
 * The daily refresh (D3 A, E6 A): Discord's list read again; each event's entries take Discord's
 * names, aliases and Steam sku where they differ. An organiser's own name stays (it is
 * kept apart and wins in every read).
 */
import { withTenant } from "@lanstage/kit";
import type { Outbox, SqlClient } from "@lanstage/kit";
import type { Db } from "./db.js";
import { refreshList } from "./list.js";
import type { ListSource, RefreshResult } from "./list.js";
import { gameView } from "./model.js";
import type { Entry, Game } from "./model.js";
import { bump, entry } from "./store.js";

export const REFRESH_MS = 24 * 3600_000;
/** After a failed refresh, the next try comes sooner; the last good list serves meanwhile. */
export const RETRY_MS = 3600_000;

export async function refresh(
  deps: { db: Db; outbox: Outbox; now: () => Date },
  source: ListSource,
): Promise<RefreshResult> {
  const result = await refreshList((fn) => deps.db.global(fn), source, deps.now());
  // Every good refresh, changed or not: a run that stopped after the list committed (a restart,
  // one event failing) leaves events behind, and the same list would never rename them later.
  // Up-to-date entries match nothing below.
  if (!result.ok) return result;
  const { rows } = await deps.db.global((c) => c.query(`SELECT tenant_id FROM games_tenants`, []));
  for (const { tenant_id } of rows as { tenant_id: string }[]) {
    await withTenant(tenant_id, async () => {
      await deps.db.tenant((c) => renameEntries(c, deps.outbox));
      await deps.outbox.flush();
    });
  }
  return result;
}

async function renameEntries(c: SqlClient, outbox: Outbox): Promise<void> {
  const { rows: stale } = await c.query(
    `SELECT e.id FROM games_entries e JOIN games_list l ON l.id = e.list_id
     WHERE e.status <> 'merged'
       AND (e.name <> l.name OR e.steam_sku IS DISTINCT FROM l.steam_sku
         OR NOT (e.name_aliases @> (ARRAY[l.name] || l.aliases)
                 AND (ARRAY[l.name] || l.aliases) @> e.name_aliases))
     ORDER BY e.id FOR UPDATE OF e`,
    [],
  );
  const ids = (stale as { id: string }[]).map((r) => r.id);
  if (ids.length === 0) return;
  const before = new Map<string, Game>();
  for (const id of ids) before.set(id, gameView((await entry(c, id)) as Entry));
  await c.query(
    `UPDATE games_entries e SET name = l.name,
       name_aliases = ARRAY(SELECT a FROM unnest(ARRAY[l.name] || l.aliases) WITH ORDINALITY
         AS u(a, n) GROUP BY a ORDER BY min(n)),
       steam_sku = l.steam_sku, revision = e.revision + 1
     FROM games_list l
     WHERE l.id = e.list_id AND e.id = ANY($1)`,
    [ids],
  );
  const v = await bump(c);
  for (const id of ids) {
    const e = (await entry(c, id)) as Entry;
    if (e.status !== "active") continue;
    const game = gameView(e);
    const changed = changedFields(before.get(id) as Game, game);
    // An organiser's own name hides Discord's: nothing a member sees changed.
    if (changed.length === 0) continue;
    await outbox.add(
      c,
      "games.game.changed",
      { game, changed, catalogue_version: v, actor_user_id: null },
      { version: 1 },
    );
  }
}

/** The game's fields a member sees differently, by the names `games.game.changed` uses. */
function changedFields(before: Game, after: Game): string[] {
  return (Object.keys(after) as (keyof Game)[]).filter(
    (k) => k !== "revision" && JSON.stringify(before[k]) !== JSON.stringify(after[k]),
  );
}
