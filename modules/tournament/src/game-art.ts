/**
 * The session's game art on the event's own files (contracts/tournament.md, Sessions, Game art;
 * #1039). Screens read a cover only from the event's hostname (contracts/screen.md, Game art) and
 * pages allow images only from it (`img-src 'self'`), so art found on Steam or pasted as a link is
 * copied once: re-encoded like the other uploads, counted on the event's quota, kept under
 * `<tenant>/tournament/art/` (moved to the event's own bucket like the photos, #949) and served at
 * `/api/tournament/art/<file>`. A copy belongs to one session: it goes when the session goes or
 * its art changes. A link that cannot be copied stays the session's art as a link, as before the
 * copy, and the next save of the session tries again. A link is read, and its copy staged, before
 * the write's transaction (`stageArts`, #1145): a slow one never holds the session rows or the
 * quota's lock. No copy is ever undone inline (#1431, the #1274 rule): each goes through the
 * tournament's file drops (file-drops.ts) with the upkeep's sweep.
 */
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { pictures } from "@lanstage/kit/art";
import type { SqlClient } from "@lanstage/kit";
import { notFound } from "./errors.js";
import { dropLater, stageFile, takeBack } from "./file-drops.js";
import type { AppDeps } from "./http.js";
import { readPhoto } from "./photos.js";
import { newId } from "./store.js";
import type { SessionRow } from "./types.js";

export const ART_PATH = "/api/tournament/art/";
const FILE = /^ga_[0-9a-f-]{36}\.webp$/;

// One implementation of reading and cleaning art for every module (contracts/games.md, Art).
export { readArtLink } from "@lanstage/kit/art";
export const { cleanArt } = pictures(sharp);

/** The session's art as kept: the URL shown, and the copy behind it, if any. */
export interface StoredArt {
  url: string | null;
  file: string | null;
  bytes: number;
  /** The link the art came from. */
  source: string | null;
}
export const NO_ART: StoredArt = { url: null, file: null, bytes: 0, source: null };

export const storedArt = (s: SessionRow): StoredArt => ({
  url: s.game_art_url,
  file: s.game_art_file,
  bytes: s.game_art_bytes,
  source: s.game_art_source,
});

interface Copy {
  file: string;
  bytes: number;
}

/**
 * The copies staged for one write, by the link each copies (`stageArts`). Each is recorded "to
 * drop" and written before the write's transaction; the write that keeps one takes its record
 * back in its own transaction, so one it leaves (it failed, or no longer needed the copy) goes
 * with the upkeep's sweep once its grace is over.
 */
export class ArtFiles {
  constructor(private readonly staged: ReadonlyMap<string, Copy[]> = new Map()) {}

  /** A staged copy of `link`, each to one session only. */
  take(link: string): Copy | undefined {
    return this.staged.get(link)?.shift();
  }
}

/** The session's copy goes once the write commits (the session is removed or its art changes). */
export async function dropArt(
  deps: Pick<AppDeps, "now">,
  c: SqlClient,
  art: StoredArt,
): Promise<void> {
  if (art.file !== null) await dropLater(c, "art", art.file, art.bytes, deps.now());
}

const isLink = (url: string | null): url is string => url?.startsWith("https://") === true;

/** Whether `url` is the art kept `before`: its URL, or the link its copy came from. */
const sameArt = (url: string | null, before: StoredArt) =>
  url === before.url || (before.file !== null && url === before.source);

/** Whether keeping `url` over `before` makes a copy: a new link, or one whose copy failed before. */
const needsCopy = (url: string | null, before: StoredArt): url is string =>
  isLink(url) && !(sameArt(url, before) && before.file !== null);

/** One copy staged; null when the quota refused it or it was not written. */
async function stageCopy(deps: AppDeps, image: Buffer): Promise<Copy | null> {
  const file = `${newId("ga")}.webp`;
  try {
    await stageFile(deps, "art", file, image);
  } catch (err) {
    // The art stays a link. A copy recorded before its write failed goes with the sweep.
    deps.log.warn({ err }, "the game art was not copied");
    return null;
  }
  return { file, bytes: image.length };
}

/**
 * The copies these saves will keep, staged before the write's transaction: one per save of a
 * link that needs a copy, its picture read and cleaned once per link. A link that cannot be read
 * or is no picture, or whose copy the quota refuses, has none, and stays the session's art.
 */
export async function stageArts(
  deps: AppDeps,
  saves: { url: string | null; before: StoredArt }[],
): Promise<ArtFiles> {
  const images = new Map<string, Buffer | null>();
  const staged = new Map<string, Copy[]>();
  for (const { url, before } of saves) {
    if (!needsCopy(url, before)) continue;
    if (!images.has(url)) {
      const read = await deps.games.fetchArt(url);
      images.set(url, read === null ? null : await cleanArt(read));
    }
    const image = images.get(url) ?? null;
    const copy = image === null ? null : await stageCopy(deps, image);
    if (copy !== null) staged.set(url, [...(staged.get(url) ?? []), copy]);
  }
  return new ArtFiles(staged);
}

/**
 * The staged copy of `link` the write keeps; null when none was staged, or the sweep dropped it
 * already: a clone stages every session's copy before its one write, which may outlast an early
 * copy's grace (#1471). The art then stays a link, as when the copy fails.
 */
async function copyOf(c: SqlClient, files: ArtFiles, link: string): Promise<StoredArt | null> {
  const copy = files.take(link);
  if (copy === undefined) return null;
  if (!(await takeBack(c, "art", copy.file))) return null;
  return { url: `${ART_PATH}${copy.file}`, file: copy.file, bytes: copy.bytes, source: link };
}

/**
 * The art the session keeps for `url` (the art its game resolved to), given what it kept before.
 * The same art keeps its copy; a link keeps the copy staged before the write (`stageArts`); the
 * copy it replaces is recorded to drop in the write's transaction.
 */
export async function keepArt(
  deps: AppDeps,
  c: SqlClient,
  files: ArtFiles,
  url: string | null,
  before: StoredArt,
): Promise<StoredArt> {
  const same = sameArt(url, before);
  if (same && !needsCopy(url, before)) return before;
  if (!same) await dropArt(deps, c, before);
  if (!needsCopy(url, before)) return { ...NO_ART, url };
  return (await copyOf(c, files, url)) ?? { ...NO_ART, url, source: url };
}

/** The copy as a guest's browser and the screens (through the edge) read it. */
export function artRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get<{ Params: { file: string } }>(`${ART_PATH}:file`, async (request, reply) => {
    const file = request.params.file;
    if (!FILE.test(file)) throw notFound("art");
    const { rows } = await deps.db.tenant((c) =>
      c.query(`SELECT 1 FROM tournament_sessions WHERE game_art_file = $1`, [file]),
    );
    if (rows.length === 0) throw notFound("art");
    const bytes = await readPhoto(deps.files, file, "art");
    // A new copy is a new file name, so a name's bytes never change.
    return reply
      .type("image/webp")
      .header("cache-control", "public, max-age=31536000, immutable")
      .send(bytes);
  });
}
