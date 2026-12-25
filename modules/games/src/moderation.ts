/**
 * Changes to the event's catalogue (contracts/games.md, Moderation, Main games, Ignore): each in
 * one tenant transaction that bumps `catalogue_version`, writes the audit entry and stores its
 * events in the outbox before it commits, so nothing changes unrecorded (pizza's audit rule).
 */
import type { Session, SqlClient } from "@lanstage/kit";
import { conflict, invalid, notFound } from "./errors.js";
import type { AppDeps } from "./http.js";
import { keyOf, listGame } from "./list.js";
import { gameView, listIdOf } from "./model.js";
import type { Entry, Game } from "./model.js";
import type { StoreLink } from "./stores.js";
import { oneGame } from "./catalogue.js";
import { noteTenant } from "./db.js";
import { bump, entry, entryOrEnter } from "./store.js";

export interface Change {
  c: SqlClient;
  now: Date;
  actor: Session;
  /** The version after this change: bumped once, on the first call. */
  version(): Promise<number>;
  emit(type: string, data: Record<string, unknown>): Promise<void>;
  audit(
    action: string,
    target: string,
    changes?: Record<string, { old: unknown; new: unknown }>,
  ): Promise<void>;
}

/** One change of the catalogue; its events go out once it has committed. */
export async function change<T>(
  deps: AppDeps,
  tenant: string,
  actor: Session,
  fn: (w: Change) => Promise<T>,
): Promise<T> {
  // The sweeps (art, the wiki check) find the events games serves here.
  await noteTenant(deps.db, tenant);
  const out = await deps.db.tenant(async (c) => {
    let v: number | null = null;
    const w: Change = {
      c,
      now: deps.now(),
      actor,
      version: async () => (v ??= await bump(c)),
      emit: async (type, data) => {
        await deps.outbox.add(c, type, data, { version: 1 });
      },
      audit: (action, target, changes) =>
        deps.audit({
          tenant_id: tenant,
          actor_user_id: actor.userId,
          action,
          target: { type: "game", id: target },
          ...(changes === undefined ? {} : { changes }),
        }),
    };
    return fn(w);
  });
  await deps.outbox.flush();
  return out;
}

/** The game `id` as an entry, entering a listed game; `games.game.added` names who brought it in. */
export async function entered(w: Change, id: string): Promise<Entry> {
  const got = await entryOrEnter(w.c, id, w.now);
  if (got === null) throw notFound("game");
  if (got.added) {
    await w.emit("games.game.added", {
      game: gameView(got.entry),
      catalogue_version: await w.version(),
      actor_user_id: w.actor.userId,
    });
  }
  return got.entry;
}

export const reread = async (c: SqlClient, id: string): Promise<Entry> =>
  (await entry(c, id)) as Entry;

/**
 * `games.game.changed` for `game`. A hidden game's event never carries the game, so an entry a
 * moderator removed is not broadcast again.
 */
export async function emitChanged(w: Change, game: Game, changed: string[]): Promise<void> {
  const base = { changed, catalogue_version: await w.version(), actor_user_id: w.actor.userId };
  await w.emit(
    "games.game.changed",
    game.status === "hidden"
      ? { ...base, game_id: game.id, status: game.status }
      : { ...base, game },
  );
}

/** Main games: the whole ordered list, no cap (U9 B). A listed game not entered yet enters. */
export async function setFeatured(w: Change, ids: string[]): Promise<void> {
  const { rows } = await w.c.query(
    `SELECT id FROM games_entries WHERE featured_position IS NOT NULL ORDER BY featured_position`,
    [],
  );
  const before = (rows as { id: string }[]).map((r) => r.id);
  for (const id of ids) {
    const e = await entered(w, id);
    if (e.status !== "active") throw conflict("game_not_active", `${id} is not an active game.`);
  }
  await w.c.query(
    `UPDATE games_entries SET featured_position = NULL WHERE featured_position IS NOT NULL`,
    [],
  );
  for (const [i, id] of ids.entries()) {
    await w.c.query(`UPDATE games_entries SET featured_position = $2 WHERE id = $1`, [id, i]);
  }
  if (before.join() === ids.join()) return;
  await w.version();
  await w.audit("games.featured.set", "featured", { featured: { old: before, new: ids } });
}

/** Ignore (E4): left out of every count, list and surge; it keeps `status: hidden`. */
export async function ignore(w: Change, id: string): Promise<Game> {
  const e = await entered(w, id);
  if (e.status === "merged") throw conflict("game_merged", "A merged game cannot be ignored.");
  if (e.status === "hidden") return gameView(e);
  await w.c.query(
    `UPDATE games_entries SET status = 'hidden', ignored_at = $2, ignored_by = $3,
       ignored_by_name = $4, featured_position = NULL, revision = revision + 1 WHERE id = $1`,
    [id, w.now, w.actor.userId, w.actor.userName],
  );
  const v = await w.version();
  await w.audit("games.game.ignored", id, { status: { old: "active", new: "hidden" } });
  // A hidden game's events never carry the game, so what a moderator removed is not broadcast.
  const data = { game_id: id, catalogue_version: v, actor_user_id: w.actor.userId };
  await w.emit("games.game.ignored", data);
  await w.emit("games.game.changed", { ...data, status: "hidden", changed: ["status"] });
  return gameView(await reread(w.c, id));
}

export async function unignore(w: Change, id: string): Promise<Game> {
  const e = await entry(w.c, id, true);
  if (e === null) {
    // A listed game that has not entered is active already: un-ignoring it changes nothing.
    const listed = await oneGame(w.c, id);
    if (listed === null) throw notFound("game");
    return listed;
  }
  if (e.status === "merged") throw conflict("game_merged", "A merged game cannot be changed.");
  if (e.status === "active") return gameView(e);
  await w.c.query(
    `UPDATE games_entries SET status = 'active', ignored_at = NULL, ignored_by = NULL,
       ignored_by_name = NULL, unignored_at = $2, revision = revision + 1 WHERE id = $1`,
    [id, w.now],
  );
  const v = await w.version();
  await w.audit("games.game.unignored", id, { status: { old: "hidden", new: "active" } });
  const game = gameView(await reread(w.c, id));
  const data = { game, catalogue_version: v, actor_user_id: w.actor.userId };
  await w.emit("games.game.unignored", data);
  await w.emit("games.game.changed", { ...data, changed: ["status"] });
  return game;
}

export interface Edit {
  revision: number;
  name?: string;
  store_ids?: Record<string, string>;
  /** The organiser's own store links; null brings back the list's. */
  store_links?: StoreLink[] | null;
  discord?: { application_ids: string[]; name_aliases: string[] };
}

/** An identifier already on another game of the event, or another listed game's own id. */
async function checkFree(w: Change, self: Entry, ids: string[], aliases: string[]): Promise<void> {
  const keys = aliases.map(keyOf);
  const { rows } = await w.c.query(
    `SELECT id FROM games_entries WHERE id <> $1 AND status <> 'merged' AND (
       (application_ids || added_application_ids) && $2::text[]
       OR EXISTS (SELECT 1 FROM unnest(name_aliases || added_aliases) a
                  WHERE lower(regexp_replace(btrim(a), '\\s+', ' ', 'g')) = ANY($3::text[])))
     LIMIT 1`,
    [self.id, ids, keys],
  );
  let taken = rows.length > 0;
  for (const id of ids) {
    if (taken || id === self.list_id) continue;
    taken = (await listGame(w.c, id)) !== null;
  }
  if (taken) throw conflict("identifier_taken", "An identifier is already another game's.");
}

/** The organiser's name (E6 A: it wins over Discord's), store ids and added identifiers. */
export async function edit(w: Change, id: string, b: Edit): Promise<Game> {
  const e = await entry(w.c, id, true);
  if (e === null) throw notFound("game");
  if (e.status === "merged") throw conflict("game_merged", "A merged game cannot be changed.");
  if (e.revision !== b.revision) throw conflict("version_conflict", "The game changed meanwhile.");
  const changes: Record<string, { old: unknown; new: unknown }> = {};
  const before = gameView(e);
  if (b.name !== undefined && b.name !== before.name) {
    changes.name = { old: before.name, new: b.name };
    await w.c.query(`UPDATE games_entries SET own_name = $2 WHERE id = $1`, [id, b.name]);
  }
  if (b.store_ids !== undefined) {
    changes.store_ids = { old: before.store_ids, new: b.store_ids };
    await w.c.query(`UPDATE games_entries SET store_ids = $2 WHERE id = $1`, [id, b.store_ids]);
    // The large picture comes from Steam first: a new Steam id has the sweep look again, and its
    // copy replaces the old one unless the organiser uploaded their own (art.ts).
    if ((b.store_ids.steam ?? e.steam_sku) !== (before.store_ids.steam ?? null)) {
      await w.c.query(
        `UPDATE games_entries SET art_wanted = true, art_tries = 0, art_after = NULL,
           art_cover_stale = true WHERE id = $1`,
        [id],
      );
    }
  }
  if (b.store_links !== undefined) {
    changes.store_links = { old: e.store_links, new: b.store_links };
    await w.c.query(`UPDATE games_entries SET store_links = $2 WHERE id = $1`, [
      id,
      b.store_links === null ? null : JSON.stringify(b.store_links),
    ]);
  }
  if (b.discord !== undefined) {
    const ids = b.discord.application_ids.filter((a) => !e.application_ids.includes(a));
    const aliases = b.discord.name_aliases.filter((a) => !e.name_aliases.includes(a));
    await checkFree(w, e, ids, aliases);
    changes.discord = { old: before.discord, new: b.discord };
    await w.c.query(
      `UPDATE games_entries SET added_application_ids = $2, added_aliases = $3 WHERE id = $1`,
      [id, ids, aliases],
    );
  }
  if (Object.keys(changes).length === 0) return before;
  await w.c.query(`UPDATE games_entries SET revision = revision + 1 WHERE id = $1`, [id]);
  const v = await w.version();
  await w.audit("games.game.changed", id, changes);
  const game = gameView(await reread(w.c, id));
  await w.emit("games.game.changed", {
    game,
    changed: Object.keys(changes),
    catalogue_version: v,
    actor_user_id: w.actor.userId,
  });
  return game;
}

/**
 * Merge (E5 A): final; the merged game's identifiers move to `into` at this event, so its
 * activities count there, and Notify moves its followers on `games.game.merged`.
 */
export async function merge(w: Change, id: string, into: string, revision: number): Promise<Game> {
  if (id === into) throw invalid("into", "is the game itself");
  const e = await entry(w.c, id, true);
  if (e === null) throw notFound("game");
  if (e.status === "merged") throw conflict("game_merged", "Merging is final.");
  if (e.revision !== revision) throw conflict("version_conflict", "The game changed meanwhile.");
  const target = await entry(w.c, into, true);
  if (target === null && listIdOf(into) === null) throw notFound("game");
  const t = target ?? (await entered(w, into));
  if (t.status !== "active") throw conflict("game_not_active", "Merge only into an active game.");
  const ids = [...e.application_ids, ...e.added_application_ids].filter(
    (a) => !t.application_ids.includes(a) && !t.added_application_ids.includes(a),
  );
  const aliases = [...e.name_aliases, ...e.added_aliases].filter(
    (a) => !t.name_aliases.includes(a) && !t.added_aliases.includes(a),
  );
  await w.c.query(
    `UPDATE games_entries SET status = 'merged', merged_into = $2, application_ids = '{}',
       name_aliases = '{}', added_application_ids = '{}', added_aliases = '{}',
       featured_position = NULL, revision = revision + 1 WHERE id = $1`,
    [id, into],
  );
  await w.c.query(
    `UPDATE games_entries SET added_application_ids = added_application_ids || $2::text[],
       added_aliases = added_aliases || $3::text[], revision = revision + 1 WHERE id = $1`,
    [into, ids, aliases],
  );
  const v = await w.version();
  await w.audit("games.game.merged", id, { merged_into: { old: null, new: into } });
  await w.emit("games.game.merged", {
    game_id: id,
    into_game_id: into,
    catalogue_version: v,
    actor_user_id: w.actor.userId,
  });
  return gameView(await reread(w.c, into));
}
