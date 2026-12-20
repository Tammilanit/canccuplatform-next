/**
 * What games consumes (contracts/games.md, Consumes): the bot's counts, which bring listed games
 * into the event's catalogue, and the tenants module's clone and delete. Events come at least
 * once and to every container, so each handler is idempotent.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { withTenant } from "@lanstage/kit";
import type { Event, SqlClient } from "@lanstage/kit";
import { orderedEntries } from "./catalogue.js";
import { asTenant, noteTenant } from "./db.js";
import { gamesOn } from "./http.js";
import type { AppDeps } from "./http.js";
import { keyOf, listGame, matchList } from "./list.js";
import type { ListGame } from "./list.js";
import { gameView } from "./model.js";
import type { Entry } from "./model.js";
import { bump, enter, entryByIdentifiers } from "./store.js";
import { countMinute } from "./surges.js";

type Deps = Pick<
  AppDeps,
  "db" | "outbox" | "tenants" | "reads" | "log" | "now" | "surgeRule" | "files"
>;

const TENANT_ID = /^[a-z][a-z0-9-]{2,31}$/;

interface Activity {
  application_id: string | null;
  name: string;
  players: number;
}

function activitiesOf(e: Event): Activity[] {
  const raw = e.data.activities;
  if (!Array.isArray(raw)) return [];
  return (raw as Record<string, unknown>[])
    .filter((a) => typeof a.name === "string")
    .map((a) => ({
      application_id: typeof a.application_id === "string" ? a.application_id : null,
      name: a.name as string,
      players: typeof a.players === "number" && a.players > 0 ? Math.floor(a.players) : 0,
    }));
}

/**
 * A listed game enters when an activity at the event first matches it (contracts/games.md, The
 * catalogue). An entry the activity already names, ignored or not, stays as it is (E4); an
 * activity not on the list is not a game and leaves nothing behind. Then the minute's players
 * per active game go through the surge rule (surges.ts), an empty minute too: it can end one.
 */
export async function handleBotEvent(deps: Deps, e: Event): Promise<void> {
  if (e.source !== "bot" || e.type !== "bot.activities.counted" || e.tenant === undefined) return;
  const ctx = await deps.tenants.byId(e.tenant);
  if (ctx === null || ctx.status === "archived" || !gamesOn(ctx)) return;
  const at = new Date(typeof e.data.counted_at === "string" ? e.data.counted_at : e.time);
  if (Number.isNaN(at.getTime())) return;
  const activities = activitiesOf(e);
  const tenant = e.tenant;
  const rule = await deps.surgeRule(tenant).catch((err: unknown) => {
    deps.log.warn({ err, tenant }, "the event's settings are unread: no surge this minute");
    return null;
  });
  await noteTenant(deps.db, tenant);
  await deps.db.tenant(async (c) => {
    for (const a of activities) {
      const g = await newListedGame(c, a);
      if (g === null) continue;
      const made = await enter(c, g, deps.now());
      if (made === null) {
        deps.log.warn({ tenant }, "the event's catalogue is full: no game enters");
        break;
      }
      if (!made.added) continue;
      await deps.outbox.add(
        c,
        "games.game.added",
        { game: gameView(made.entry), catalogue_version: await bump(c), actor_user_id: null },
        { version: 1 },
      );
    }
    const counts = new Map<string, number>();
    for (const a of activities) {
      const found = await entryOf(c, a);
      // Ignored (hidden) and merged games never surge; an activity on no entry is no game.
      if (found === null || found.status !== "active" || a.players === 0) continue;
      counts.set(found.id, (counts.get(found.id) ?? 0) + a.players);
    }
    await countMinute(c, deps.outbox, at, counts, rule);
  });
  await deps.outbox.flush();
}

/** The entry an activity counts for: by its application id first, then by its name. */
async function entryOf(c: SqlClient, a: Activity): Promise<Entry | null> {
  if (a.application_id !== null) {
    const byId = await entryByIdentifiers(c, a.application_id, null);
    if (byId !== null) return byId;
  }
  const key = keyOf(a.name);
  return key === "" ? null : entryByIdentifiers(c, null, key);
}

/**
 * The listed game an activity brings in, or null when an entry already has it or it is no game.
 * The order is the bot's (`Catalogue.place`, contracts/games.md, The catalogue): the application
 * id on the entries, then on the list, and only then the name. Discord's list has many games that
 * share a name, so an entry found by name first would keep out the game the bot counts by id.
 */
async function newListedGame(c: SqlClient, a: Activity): Promise<ListGame | null> {
  if (a.application_id !== null) {
    if ((await entryByIdentifiers(c, a.application_id, null)) !== null) return null;
    const byId = await listGame(c, a.application_id);
    if (byId !== null) return byId;
  }
  const key = keyOf(a.name);
  if (key === "" || (await entryByIdentifiers(c, null, key)) !== null) return null;
  const listId = await matchList(c, null, a.name);
  return listId === null ? null : listGame(c, listId);
}

/** Who ignored a game is the module's only personal data (#1266): these clear it. */
const FORGET_IGNORER = `UPDATE games_entries SET ignored_by = NULL, ignored_by_name = NULL`;

/** A tenants event of one event: the clone (D6 A), the event's personal retention. */
export async function handleTenantEvent(deps: Deps, e: Event): Promise<void> {
  if (e.tenant === undefined || e.source !== "tenants") return;
  if (e.type === "tenants.retention.reached" && e.data.data_class === "personal") {
    await deps.db.tenant((c) => c.query(`${FORGET_IGNORER} WHERE ignored_by IS NOT NULL`, []));
    return;
  }
  if (e.type !== "tenants.tenant.cloned") return;
  const source = e.data.source_tenant_id;
  if (typeof source === "string" && TENANT_ID.test(source) && source !== e.tenant) {
    await cloneFrom(deps, source, e.tenant);
  }
}

/** A platform event of the tenants module: a deleted user is forgotten, a deleted event's rows go (E9). */
export async function handlePlatformEvent(deps: Deps, e: Event): Promise<void> {
  if (e.source !== "tenants") return;
  if (e.type === "tenants.user.deleted" && typeof e.data.user_id === "string") {
    const user = e.data.user_id;
    const { rows } = await deps.db.global((c) =>
      c.query(`SELECT tenant_id FROM games_tenants`, []),
    );
    for (const { tenant_id } of rows as { tenant_id: string }[]) {
      await withTenant(tenant_id, () =>
        deps.db.tenant((c) => c.query(`${FORGET_IGNORER} WHERE ignored_by = $1`, [user])),
      );
    }
    return;
  }
  if (e.type !== "tenants.tenant.deleted") return;
  const tenant = e.data.tenant_id;
  if (typeof tenant !== "string") return;
  await deps.db.global(async (c) => {
    // The app role is bound by RLS: a deleted event's rows go with the tenant set to it.
    await asTenant(c, tenant);
    for (const t of [
      "games_entries",
      "games_event",
      "games_outbox",
      "games_art",
      "games_minutes",
      "games_surges",
    ]) {
      await c.query(`DELETE FROM ${t}`, []);
    }
    await c.query(`DELETE FROM games_tenants WHERE tenant_id = $1`, [tenant]);
    await c.query(`DELETE FROM games_outbox_tenants WHERE tenant_id = $1`, [tenant]);
  });
  // The event's art copies go with it; tenants forgets the event's counts itself.
  if (TENANT_ID.test(tenant)) {
    await rm(join(deps.files.dir, tenant, "games"), { recursive: true, force: true });
  }
}

/**
 * What the clone copies of each entry: with the links, the note and the wiki choice. Art copies
 * belong to the source's files: the new event's sweep copies the art again, on its own quota.
 */
const COPIED = `id, list_id, name, own_name, application_ids, name_aliases, added_application_ids,
  added_aliases, steam_sku, store_ids, status, merged_into, featured_position, ignored_at,
  revision, created_at, store_links, note, note_updated_at, wiki_url, wiki_none, wiki_found,
  wiki_checked_url`;
const WIKI = `wiki_main, wiki_example, wiki_example_game, wiki_pattern, wiki_pattern_typed, wiki_lan`;

/**
 * Clone with the series (tenants.md, Series and clone; D6 A): the source's entries with Main
 * games, the ignore list and merges, and a snapshot of its order, into an event that has no
 * entries yet. The tenants module checked the series and the caller before it emitted
 * `tenants.tenant.cloned`.
 */
async function cloneFrom(deps: Deps, source: string, target: string): Promise<void> {
  const order = await withTenant(source, () =>
    orderedEntries(deps as AppDeps, source, false).catch(() => null),
  );
  await noteTenant(deps.db, target);
  await deps.db.global(async (c: SqlClient) => {
    await asTenant(c, target);
    const has = await c.query(`SELECT 1 FROM games_entries LIMIT 1`, []);
    if (has.rows.length > 0) return;
    await asTenant(c, source);
    const { rows } = await c.query(`SELECT ${COPIED} FROM games_entries`, []);
    const wiki = await c.query(`SELECT ${WIKI} FROM games_event`, []);
    await asTenant(c, target);
    await c.query(
      `INSERT INTO games_entries (${COPIED})
       SELECT ${COPIED} FROM jsonb_populate_recordset(NULL::games_entries, $1::jsonb)`,
      [JSON.stringify(rows)],
    );
    await c.query(
      `INSERT INTO games_event (catalogue_version, snapshot, cloned_from) VALUES (1, $1, $2)
       ON CONFLICT (tenant_id) DO UPDATE SET catalogue_version = games_event.catalogue_version + 1,
         snapshot = EXCLUDED.snapshot, cloned_from = EXCLUDED.cloned_from`,
      [order?.games.map((g) => g.id) ?? [], source],
    );
    const w = wiki.rows[0];
    if (w !== undefined) {
      // The wiki setting, with a new revision so the new event's check runs.
      await c.query(
        `UPDATE games_event SET (${WIKI}) = (SELECT ${WIKI}
           FROM jsonb_populate_record(NULL::games_event, $1::jsonb)), wiki_revision = 1`,
        [JSON.stringify(w)],
      );
    }
  });
}
