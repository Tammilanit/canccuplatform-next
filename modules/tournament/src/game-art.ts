/**
 * The session's game art on the event's own files (contracts/tournament.md, Sessions, Game art;
 * #1039). Screens read a cover only from the event's hostname (contracts/screen.md, Game art) and
 * pages allow images only from it (`img-src 'self'`), so art found on Steam or pasted as a link is
 * copied once: re-encoded like the other uploads, counted on the event's quota, kept under
 * `<tenant>/tournament/art/` (moved to the event's own bucket like the photos, #949) and served at
 * `/api/tournament/art/<file>`. A copy belongs to one session: it goes when the session goes or
 * its art changes. A link that cannot be copied stays the session's art as a link, as before the
 * copy, and the next save of the session tries again. A link is read before the write's
 * transaction (`readArts`, #1145): a slow one never holds the session rows or the quota's lock.
 */
import { isIP } from "node:net";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { holdCount, releaseHeld } from "@canccu/kit";
import type { SqlClient } from "@canccu/kit";
import { notFound } from "./errors.js";
import type { AppDeps } from "./http.js";
import { discardPhoto, readPhoto, writePhoto } from "./photos.js";
import { newId } from "./store.js";
import type { SessionRow } from "./types.js";

export const ART_PATH = "/api/tournament/art/";
/** Larger than any card or stage shows it (the screen blurs it at 640 px). */
const ART_EDGE = 1280;
/** One picture; the screen's own cover limit (modules/screen/src/stage/art.ts). */
const MAX_ART_BYTES = 8 * 1024 * 1024;
const MAX_ART_PIXELS = 40_000_000;
const ART_FORMATS = new Set(["jpeg", "png", "webp"]);
/** The whole read, redirects included: the session's save waits for it. */
const READ_DEADLINE_MS = 5000;
const MAX_REDIRECTS = 3;
const FILE = /^ga_[0-9a-f-]{36}\.webp$/;

/**
 * Whether the module may ask `url` for art. A crew member pastes the link and the server fetches
 * it, so only https on the default port of a named, dotted host: never an IP address, `localhost`
 * or a one-label name such as the stack's own services. What comes back is only ever kept as a
 * re-encoded picture, never shown as it came.
 */
function mayAsk(url: URL): boolean {
  const host = url.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    isIP(host) === 0 &&
    host.includes(".") &&
    host !== "localhost" &&
    !host.endsWith(".localhost")
  );
}

async function capped(body: ReadableStream<Uint8Array>): Promise<Buffer | null> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.length;
    if (size > MAX_ART_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

/** The bytes behind an art link; null for a link the module may not ask, or anything but a 200. */
export async function readArtLink(
  link: string,
  fetchFn: typeof fetch = fetch,
): Promise<Buffer | null> {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const signal = AbortSignal.timeout(READ_DEADLINE_MS);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!mayAsk(url)) return null;
      // Redirects by hand: each hop is checked as the first link was.
      const res = await fetchFn(url, {
        redirect: "manual",
        signal,
        headers: { accept: "image/*" },
      });
      const to = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && to !== null) {
        await res.body?.cancel();
        url = new URL(to, url);
        continue;
      }
      if (res.status !== 200 || res.body === null) {
        await res.body?.cancel();
        return null;
      }
      return await capped(res.body);
    }
    return null;
  } catch {
    return null;
  }
}

/** The picture upright, without metadata, within 1280 px, as WebP (a logo keeps its alpha); null: no picture. */
export async function cleanArt(bytes: Buffer): Promise<Buffer | null> {
  try {
    const meta = await sharp(bytes, { limitInputPixels: false }).metadata();
    if (!ART_FORMATS.has(meta.format) || meta.width * meta.height > MAX_ART_PIXELS) return null;
    return await sharp(bytes, { limitInputPixels: MAX_ART_PIXELS })
      .rotate()
      .resize({ width: ART_EDGE, height: ART_EDGE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    return null;
  }
}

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
 * The copies one write makes and those it replaces. The files are written inside the write's
 * transaction, so what it made goes if it fails, and what it replaced goes only once it commits.
 */
export class ArtFiles {
  readonly made: Copy[] = [];
  readonly replaced: Copy[] = [];

  /** The pictures read before the write (`readArts`): a link not among them is not copied. */
  constructor(readonly images: ReadonlyMap<string, Buffer | null> = new Map()) {}

  /** The session's copy goes once the write commits (the session is removed or its art changes). */
  drop(art: StoredArt): void {
    if (art.file !== null) this.replaced.push({ file: art.file, bytes: art.bytes });
  }
}

async function removeAll(deps: AppDeps, copies: Copy[]): Promise<void> {
  for (const x of copies) {
    await discardPhoto(deps, x.file, "art");
    await releaseHeld(deps.storage, x.bytes, deps.log);
  }
}

/** Runs one write with its art copies settled after it. */
export async function withArtFiles<T>(
  deps: AppDeps,
  write: (files: ArtFiles) => Promise<T>,
  images?: ReadonlyMap<string, Buffer | null>,
): Promise<T> {
  const files = new ArtFiles(images);
  let out: T;
  try {
    out = await write(files);
  } catch (err) {
    await removeAll(deps, files.made);
    throw err;
  }
  await removeAll(deps, files.replaced);
  return out;
}

const isLink = (url: string | null): url is string => url?.startsWith("https://") === true;

/** Whether `url` is the art kept `before`: its URL, or the link its copy came from. */
const sameArt = (url: string | null, before: StoredArt) =>
  url === before.url || (before.file !== null && url === before.source);

/** Whether keeping `url` over `before` makes a copy: a new link, or one whose copy failed before. */
const needsCopy = (url: string | null, before: StoredArt): url is string =>
  isLink(url) && !(sameArt(url, before) && before.file !== null);

/**
 * The pictures of the links these saves will copy, read and cleaned before the write's
 * transaction; null for a link that cannot be read or is no picture. Each link is read once.
 */
export async function readArts(
  deps: AppDeps,
  saves: { url: string | null; before: StoredArt }[],
): Promise<Map<string, Buffer | null>> {
  const out = new Map<string, Buffer | null>();
  for (const { url, before } of saves) {
    if (!needsCopy(url, before) || out.has(url)) continue;
    const read = await deps.games.fetchArt(url);
    out.set(url, read === null ? null : await cleanArt(read));
  }
  return out;
}

/** A copy of `link` on the event's files; null when it was not read, is no picture or passes the quota. */
async function copyOf(
  deps: AppDeps,
  c: SqlClient,
  files: ArtFiles,
  link: string,
): Promise<StoredArt | null> {
  const image = files.images.get(link) ?? null;
  if (image === null) return null;
  await holdCount(c, deps.storage);
  try {
    await deps.storage.reserve(image.length);
  } catch (err) {
    deps.log.warn({ err }, "the game art was not copied: the quota refused it");
    return null;
  }
  const file = `${newId("ga")}.webp`;
  try {
    await writePhoto(deps, file, image, "art");
  } catch (err) {
    deps.log.warn({ err }, "the game art was not copied: writing it failed");
    await discardPhoto(deps, file, "art");
    await releaseHeld(deps.storage, image.length, deps.log);
    return null;
  }
  files.made.push({ file, bytes: image.length });
  return { url: `${ART_PATH}${file}`, file, bytes: image.length, source: link };
}

/**
 * The art the session keeps for `url` (the art its game resolved to), given what it kept before.
 * The same art keeps its copy; a link is copied from its picture read before the write
 * (`readArts`); the copy it replaces goes once the write commits.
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
  if (!same) files.drop(before);
  if (!needsCopy(url, before)) return { ...NO_ART, url };
  return (await copyOf(deps, c, files, url)) ?? { ...NO_ART, url, source: url };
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
