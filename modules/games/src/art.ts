/**
 * Game art on the event's files (contracts/games.md, Art; the L3 note, D7). Screens and pages read
 * images only from the event's hostname, so each entry's art is copied once from the art order
 * (kit-ts `@lanstage/kit/art`) to `<tenant>/games/art/`, re-encoded, on the event's quota, and
 * served at `/api/games/art/<file>`: the square icon for lists, the large picture for heroes and
 * cards, each with its own size.
 *
 * A copy spans the database and the files, so it is never undone inline (AGENTS.md): the row is
 * committed as `writing` with its bytes reserved, then the file is written, then the row turns
 * `ready`. A replaced copy turns `dropping`. The sweep removes `dropping` copies and `writing`
 * ones a failure left behind, and gives their bytes back; the same sweep finds the art of entries
 * that still want it.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { FastifyInstance } from "fastify";
import { holdCount, releaseHeld, tenantFile } from "@lanstage/kit";
import type { SqlClient } from "@lanstage/kit";
import { artOrder } from "@lanstage/kit/art";
import type { CleanPicture } from "@lanstage/kit/art";
import { notFound } from "./errors.js";
import type { AppDeps } from "./http.js";

/** The large picture's edge: drawn at most 1.5× (3840 px wide, a 4K hero) from 2560 px. */
export const COVER_EDGE = 2560;
/** The icon's edge: lists draw it small. */
export const ICON_EDGE = 512;
/** A `writing` copy older than this was left behind by a failure. */
const STALE_MS = 15 * 60_000;
/** Entries a sweep looks at per event and round, so one event never holds the others up. */
const PER_SWEEP = 20;
/** No source answered: the next try waits longer each time, up to the last. */
const RETRY_MS = 6 * 3600_000;
const MAX_TRIES = 3;
const FILE = /^(icon|cover)_[0-9a-f-]{36}\.webp$/;

type Deps = Pick<AppDeps, "db" | "files" | "art" | "log" | "now">;
type Kind = "icon" | "cover";

const pathOf = (deps: Pick<AppDeps, "files">, file: string) =>
  tenantFile("games", `art/${file}`, deps.files.dir);

/** Removes the copies to drop and those a failure left behind; their bytes go back. */
async function cleanUp(deps: Deps, gameId?: string): Promise<void> {
  const stale = new Date(deps.now().getTime() - STALE_MS);
  const { rows } = await deps.db.tenant((c) =>
    c.query(
      `SELECT file FROM games_art WHERE ($2::text IS NULL OR game_id = $2)
         AND (state = 'dropping' OR (state = 'writing' AND created_at < $1))`,
      [stale, gameId ?? null],
    ),
  );
  for (const { file } of rows as { file: string }[]) {
    await rm(pathOf(deps, file), { force: true }).catch(() => undefined);
    await deps.db.tenant(async (c) => {
      await holdCount(c, deps.files.storage);
      const gone = await c.query(`DELETE FROM games_art WHERE file = $1 RETURNING bytes`, [file]);
      const bytes = (gone.rows[0] as { bytes: number } | undefined)?.bytes ?? 0;
      await releaseHeld(deps.files.storage, bytes, deps.log);
    });
  }
}

/** Step one: the copy's row, its bytes reserved, committed before the file exists. */
export async function reserveCopy(
  deps: Pick<AppDeps, "files">,
  c: SqlClient,
  gameId: string,
  kind: Kind,
  pic: CleanPicture,
  own: boolean,
  now: Date,
): Promise<string> {
  const file = `${kind}_${randomUUID()}.webp`;
  await holdCount(c, deps.files.storage);
  await deps.files.storage.reserve(pic.data.length);
  await c.query(
    `INSERT INTO games_art (file, game_id, kind, own, width, height, bytes, state, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'writing', $8)`,
    [file, gameId, kind, own, pic.width, pic.height, pic.data.length, now],
  );
  return file;
}

/** Steps two and three: the file, then the row turns `ready` and the copy it replaces `dropping`. */
export async function finishCopy(deps: Deps, file: string, data: Buffer): Promise<void> {
  const path = pathOf(deps, file);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
  const game = await deps.db.tenant(async (c) => {
    const { rows } = await c.query(`SELECT game_id, kind, own FROM games_art WHERE file = $1`, [
      file,
    ]);
    const row = rows[0] as { game_id: string; kind: Kind; own: boolean } | undefined;
    if (row === undefined) return null;
    // The organiser's own art wins: a copy the sweep made meanwhile never replaces it.
    await c.query(
      `UPDATE games_art SET state = 'dropping'
       WHERE game_id = $1 AND kind = $2 AND state = 'ready' AND (NOT own OR $3)`,
      [row.game_id, row.kind, row.own],
    );
    await c.query(
      `UPDATE games_art SET state = CASE WHEN EXISTS (SELECT 1 FROM games_art r
         WHERE r.game_id = $2 AND r.kind = $3 AND r.state = 'ready') THEN 'dropping' ELSE 'ready' END
       WHERE file = $1`,
      [file, row.game_id, row.kind],
    );
    return row.game_id;
  });
  if (game !== null) await cleanUp(deps, game);
}

/** The first link of `links` that gives a picture, cleaned within `edge`. */
async function firstPicture(
  deps: Deps,
  links: string[],
  edge: number,
): Promise<CleanPicture | null> {
  for (const link of links) {
    const bytes = await deps.art.fetch(link);
    const pic = bytes === null ? null : await deps.art.pictures.clean(bytes, edge);
    if (pic !== null) return pic;
  }
  return null;
}

/** Copies one picture; false when the quota refused it or the write failed (the sweep cleans). */
async function copy(deps: Deps, gameId: string, kind: Kind, pic: CleanPicture): Promise<boolean> {
  let file: string;
  try {
    file = await deps.db.tenant((c) => reserveCopy(deps, c, gameId, kind, pic, false, deps.now()));
  } catch (err) {
    deps.log.warn({ err, game: gameId }, "game art not copied: the quota refused it");
    return false;
  }
  try {
    await finishCopy(deps, file, pic.data);
    return true;
  } catch (err) {
    deps.log.warn({ err, game: gameId }, "game art not copied: writing it failed");
    return false;
  }
}

interface Wanted {
  id: string;
  list_id: string;
  steam_sku: string | null;
  icon_hash: string | null;
  cover_image_hash: string | null;
  has_icon: boolean;
  has_cover: boolean;
  art_tries: number;
  revision: number;
}

/** One round for the current event: clean up, then find the art of entries that want it. */
export async function sweepArt(deps: Deps): Promise<void> {
  await cleanUp(deps);
  const now = deps.now();
  const { rows } = await deps.db.tenant((c) =>
    c.query(
      `SELECT e.id, e.list_id, coalesce(e.store_ids->>'steam', e.steam_sku) AS steam_sku,
         l.icon_hash, l.cover_image_hash, e.art_tries, e.revision,
         EXISTS (SELECT 1 FROM games_art a WHERE a.game_id = e.id AND a.kind = 'icon'
                 AND a.state = 'ready') AS has_icon,
         EXISTS (SELECT 1 FROM games_art a WHERE a.game_id = e.id AND a.kind = 'cover'
                 AND a.state = 'ready' AND (a.own OR NOT e.art_cover_stale)) AS has_cover
       FROM games_entries e LEFT JOIN games_list l ON l.id = e.list_id
       WHERE e.art_wanted AND e.status <> 'merged' AND (e.art_after IS NULL OR e.art_after <= $1)
       ORDER BY e.created_at, e.id LIMIT ${PER_SWEEP}`,
      [now],
    ),
  );
  for (const w of rows as unknown as Wanted[]) {
    const order = artOrder({ ...w, id: w.list_id });
    // No source answered (it may be down): tried again later, a few times. A copy that failed
    // (the quota, the write) is tried again once the cleanup has run, however often.
    let missing = false;
    let failed = false;
    let coverDone = false;
    const want: [Kind, string[], number][] = [];
    if (!w.has_icon && order.icon !== null) want.push(["icon", [order.icon], ICON_EDGE]);
    if (!w.has_cover && order.large.length > 0) want.push(["cover", order.large, COVER_EDGE]);
    for (const [kind, links, edge] of want) {
      const pic = await firstPicture(deps, links, edge);
      if (pic === null) missing = true;
      else if (!(await copy(deps, w.id, kind, pic))) failed = true;
      else if (kind === "cover") coverDone = true;
    }
    const tries = missing ? w.art_tries + 1 : w.art_tries;
    const after = failed ? STALE_MS : RETRY_MS * tries;
    // Only the row this round read: a change meanwhile (a new Steam id re-arms the large
    // picture, moderation.ts) bumps the revision, so the game stays wanted for the next round.
    await deps.db.tenant((c) =>
      c.query(
        `UPDATE games_entries SET art_wanted = $2, art_tries = $3, art_after = $4,
           art_cover_stale = art_cover_stale AND NOT $5 WHERE id = $1 AND revision = $6`,
        [
          w.id,
          failed || (missing && tries < MAX_TRIES),
          tries,
          new Date(now.getTime() + after),
          coverDone,
          w.revision,
        ],
      ),
    );
  }
}

/** The copy as a guest's browser and the screens (through the edge) read it. */
export function artRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get<{ Params: { file: string } }>("/api/games/art/:file", async (request, reply) => {
    const file = request.params.file;
    if (!FILE.test(file)) throw notFound("art");
    const { rows } = await deps.db.tenant((c) =>
      c.query(`SELECT 1 FROM games_art WHERE file = $1 AND state = 'ready'`, [file]),
    );
    if (rows.length === 0) throw notFound("art");
    const bytes = await readFile(pathOf(deps, file)).catch(() => {
      throw notFound("art");
    });
    // A new copy is a new file name, so a name's bytes never change.
    return reply
      .type("image/webp")
      .header("cache-control", "public, max-age=31536000, immutable")
      .send(bytes);
  });
}
