/**
 * The footage's files (#951) on the event's storage: an upload streams to `tmp/` (never held in
 * memory: a clip may be 200 MB), is checked by its first bytes, never by its name or the type the
 * browser claims, and is moved under `<tenant>/tournament/footage/` only by the write that keeps
 * its row. Reads and deletes go through the kit's `eventFiles`, which finds a file that moved to
 * the event's own bucket (contracts/tenants.md, Event storage).
 */
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import type { Readable } from "node:stream";
import type { FastifyRequest } from "fastify";
import { type EventFiles, KitError, requireTenant } from "@lanstage/kit";

export interface Sniffed {
  kind: "photo" | "clip";
  type: string;
  ext: string;
}

const MP4_BRANDS = /^(isom|iso[2456]|mp4[12]|avc1|M4V |3g)/;

/** What the first bytes say a file is; null for anything but the photo and clip types taken. */
export function sniff(head: Buffer): Sniffed | null {
  const at = (i: number, s: string) => head.subarray(i, i + s.length).toString("latin1") === s;
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)
    return { kind: "photo", type: "image/jpeg", ext: "jpg" };
  if (at(0, "\x89PNG")) return { kind: "photo", type: "image/png", ext: "png" };
  if (at(0, "RIFF") && at(8, "WEBP")) return { kind: "photo", type: "image/webp", ext: "webp" };
  if (at(4, "ftypqt")) return { kind: "clip", type: "video/quicktime", ext: "mov" };
  // Only video brands: HEIC, AVIF and M4A share the ISO-BMFF box but are not clips.
  if (at(4, "ftyp") && MP4_BRANDS.test(head.subarray(8, 12).toString("latin1")))
    return { kind: "clip", type: "video/mp4", ext: "mp4" };
  if (at(0, "\x1a\x45\xdf\xa3")) return { kind: "clip", type: "video/webm", ext: "webm" };
  return null;
}

export async function sniffFile(path: string): Promise<Sniffed | null> {
  const handle = await open(path, "r");
  try {
    const head = Buffer.alloc(16);
    await handle.read(head, 0, 16, 0);
    return sniff(head);
  } finally {
    await handle.close();
  }
}

const tenantDir = (root: string) => join(root, requireTenant(), "tournament");
export const footageDir = (root: string) => join(tenantDir(root), "footage");
export const footagePath = (root: string, file: string) => join(footageDir(root), file);
/** The name eventFiles knows a footage file by. */
export const relative = (file: string) => `footage/${file}`;

/** A fresh path under the module's `tmp/`, which no offer ever moves. */
export async function tmpPath(root: string): Promise<string> {
  const dir = join(tenantDir(root), "tmp");
  await mkdir(dir, { recursive: true });
  return join(dir, `footage-${randomUUID()}`);
}

export const tooLarge = (mb: number, what: string) =>
  new KitError(`A ${what} may be at most ${String(mb)} MB.`, {
    status: 413,
    code: "file_too_large",
  });

export interface Received {
  fields: Record<string, string[]>;
  file: { path: string; bytes: number } | null;
}

/**
 * The form's fields and its one file, streamed to `tmp/` within `maxBytes` (the larger limit:
 * the file's own kind is only known from its bytes). Needs @fastify/multipart in the scope.
 */
export async function receive(
  request: FastifyRequest,
  root: string,
  maxBytes: number,
): Promise<Received> {
  const fields: Record<string, string[]> = {};
  let file: Received["file"] = null;
  try {
    for await (const part of request.parts({
      limits: { fileSize: maxBytes + 1, files: 1, fields: 40 },
    })) {
      if (part.type === "field") {
        (fields[part.fieldname] ??= []).push(String(part.value));
        continue;
      }
      const path = await tmpPath(root);
      let bytes = 0;
      const counter = new Transform({
        transform(chunk: Buffer, _enc, done) {
          bytes += chunk.length;
          done(bytes > maxBytes ? tooLarge(Math.floor(maxBytes / 1e6), "file") : null, chunk);
        },
      });
      try {
        await pipeline(part.file, counter, createWriteStream(path));
      } catch (err) {
        await rm(path, { force: true });
        throw err;
      }
      file = bytes === 0 ? (await rm(path, { force: true }), null) : { path, bytes };
    }
  } catch (err) {
    if (file !== null) await rm(file.path, { force: true });
    if (err instanceof KitError) throw err;
    if ((err as { code?: string }).code === "FST_REQ_FILE_TOO_LARGE")
      throw tooLarge(Math.floor(maxBytes / 1e6), "file");
    throw new KitError("The form could not be read.", { status: 400, code: "invalid_request" });
  }
  return { fields, file };
}

/** Moves a checked file into place and offers it to the event's bucket later (`offer`). */
export async function place(root: string, from: string, file: string): Promise<void> {
  await mkdir(footageDir(root), { recursive: true });
  await rename(from, footagePath(root, file));
}

export async function offer(deps: { files: EventFiles }, file: string, bytes: number) {
  await deps.files.offer(relative(file), bytes);
}

/** Deletes the file wherever it is; a local one even when tenants cannot be asked. */
export async function removeFile(deps: { filesDir: string; files: EventFiles }, file: string) {
  await deps.files
    .remove(relative(file))
    .catch(() => rm(footagePath(deps.filesDir, file), { force: true }));
}

export interface Served {
  stream: Readable;
  size: number;
  /** The byte range served, when the request asked for one and the file is local. */
  range: { start: number; end: number } | null;
}

/**
 * The file for a read: a local one by the range asked for (a `<video>` seeks by ranges), else the
 * bucket copy whole. Null when it is in neither.
 */
export async function serve(
  deps: { filesDir: string; files: EventFiles },
  file: string,
  rangeHeader: string | undefined,
): Promise<Served | null> {
  const local = footagePath(deps.filesDir, file);
  const size = await stat(local).then(
    (s) => s.size,
    () => null,
  );
  if (size === null) {
    const opened = await deps.files.open(relative(file));
    return opened === null ? null : { stream: opened.stream, size: opened.size, range: null };
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader ?? "");
  if (m === null || (m[1] === "" && m[2] === "") || size === 0)
    return { stream: createReadStream(local), size, range: null };
  const start = m[1] === "" ? Math.max(0, size - Number(m[2])) : Number(m[1]);
  const end = m[1] === "" || m[2] === "" ? size - 1 : Math.min(size - 1, Number(m[2]));
  if (start > end) return { stream: createReadStream(local), size, range: null };
  return { stream: createReadStream(local, { start, end }), size, range: { start, end } };
}
