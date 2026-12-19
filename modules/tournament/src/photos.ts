/**
 * The champions page's photos (D9): a JPEG, PNG or WebP body, checked by its content and
 * re-encoded once, upright and without its metadata (a phone photo's location among it), before it
 * is kept on the files volume under `<tenant>/tournament/photos/` within the event's quota. As
 * pizza's receipt photos (modules/pizza/src/photos.ts), which this follows. An event with its own
 * bucket gets each picture moved there after it is written (contracts/tenants.md, Event storage):
 * reads and deletes go through the kit's `eventFiles`, which finds it either way.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { type EventFiles, KitError, requireTenant } from "@lanstage/kit";

const TYPES: Record<string, "jpeg" | "png" | "webp"> = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};
export const MAX_PHOTO_BYTES = 30 * 1024 * 1024;
/** Big enough for a screen's hero, small enough for a phone's data. */
const LONG_EDGE = 2048;
/** Pixels a photo may declare: large phone photos fit, decompression bombs do not. */
const MAX_INPUT_PIXELS = 200_000_000;

const unsupported = () =>
  new KitError("Send a JPEG, PNG or WebP photo.", { status: 415, code: "unsupported_media_type" });
const tooLarge = () =>
  new KitError("A photo may be at most 30 MB.", { status: 413, code: "file_too_large" });

/** An image body as a Buffer, refused early with the contract's codes. */
export function photoBodies(app: FastifyInstance): void {
  app.addContentTypeParser(/^image\//, (request, payload, done) => {
    const type = (request.headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (TYPES[type] === undefined) {
      payload.resume();
      done(unsupported());
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    payload.on("data", (chunk: Buffer) => {
      if (failed) return;
      size += chunk.length;
      if (size > MAX_PHOTO_BYTES) {
        failed = true;
        done(tooLarge());
        return;
      }
      chunks.push(chunk);
    });
    payload.on("end", () => {
      if (!failed) done(null, Buffer.concat(chunks));
    });
    payload.on("error", (err) => {
      if (!failed) done(err);
    });
  });
}

/** The photo upright, without metadata, within the long edge: JPEG (WebP stays WebP). */
export async function cleanPhoto(body: unknown, contentType: string | undefined) {
  const type = (contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const want = TYPES[type];
  if (!Buffer.isBuffer(body) || want === undefined) throw unsupported();
  const invalid = () =>
    new KitError("This photo could not be read.", { status: 400, code: "image_invalid" });
  let meta;
  try {
    meta = await sharp(body, { limitInputPixels: false }).metadata();
  } catch {
    throw invalid();
  }
  if (meta.format !== want || meta.width * meta.height > MAX_INPUT_PIXELS) throw invalid();
  const pipeline = sharp(body, { limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize({ width: LONG_EDGE, height: LONG_EDGE, fit: "inside", withoutEnlargement: true });
  if (want === "webp")
    return {
      image: await pipeline.webp({ quality: 85 }).toBuffer(),
      type: "image/webp",
      ext: "webp",
    };
  return {
    image: await pipeline.flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer(),
    type: "image/jpeg",
    ext: "jpg",
  };
}

/**
 * The event's own folder for the champions' photos, the score screens or the sessions' game art
 * (game-art.ts); a file name is the picture's id and its extension.
 */
type Kind = "photos" | "screens" | "art";
const folder = (root: string, kind: Kind) => join(root, requireTenant(), "tournament", kind);

const relative = (kind: Kind, file: string) => `${kind}/${file}`;

export async function writePhoto(
  deps: { filesDir: string; files: EventFiles },
  file: string,
  bytes: Buffer,
  kind: Kind = "photos",
): Promise<void> {
  await mkdir(folder(deps.filesDir, kind), { recursive: true });
  await writeFile(join(folder(deps.filesDir, kind), file), bytes);
  await deps.files.offer(relative(kind, file), bytes.length);
}

export async function readPhoto(
  files: EventFiles,
  file: string,
  kind: Kind = "photos",
): Promise<Buffer> {
  const opened = await files.open(relative(kind, file));
  if (opened === null)
    throw new KitError("This picture is gone.", { status: 404, code: "not_found" });
  const chunks: Buffer[] = [];
  for await (const chunk of opened.stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** Deletes the picture wherever it is (contracts/tenants.md, Event storage). */
export async function removePhoto(
  files: EventFiles,
  file: string,
  kind: Kind = "photos",
): Promise<void> {
  await files.remove(relative(kind, file));
}

/**
 * A write that failed, or a file its replacement's commit left behind: the picture goes, even when
 * tenants cannot be asked. Only a copy already in the event's bucket then stays, an orphan to sweep.
 */
export async function discardPhoto(
  deps: { filesDir: string; files: EventFiles },
  file: string,
  kind: Kind = "photos",
): Promise<void> {
  await removePhoto(deps.files, file, kind).catch(() =>
    rm(join(folder(deps.filesDir, kind), file), { force: true }),
  );
}
