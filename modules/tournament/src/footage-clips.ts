/**
 * The codec step (D30 C; footage-codec.ts), apart from the upload: converting a long clip takes
 * minutes, so the upload answers at once and a clip shows on the screens once this has run. One
 * clip at a time per call, claimed in Postgres so two containers never take the same one; a claim
 * older than the longest conversion is taken again (the container that held it stopped). The
 * clip stays on the platform volume until it is done, then it is offered to the event's bucket.
 */
import { rm, stat } from "node:fs/promises";
import { holdCount, releaseHeld, withTenant } from "@lanstage/kit";
import { planFor } from "./footage-codec.js";
import { footagePath, offer, place, removeFile, tmpPath } from "./footage-files.js";
import type { AppDeps } from "./http.js";

const STALE_MS = 30 * 60_000;

interface Claimed {
  id: string;
  file: string;
  bytes: string;
}

async function claim(deps: AppDeps): Promise<Claimed | null> {
  const now = deps.now();
  return deps.db.tenant(async (c) => {
    const { rows } = await c.query(
      `UPDATE tournament_footage SET codec = 'working', codec_at = $1
       WHERE id = (SELECT id FROM tournament_footage
         WHERE file IS NOT NULL AND (codec = 'pending' OR (codec = 'working' AND codec_at < $2))
         ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)
       RETURNING id, file, bytes`,
      [now, new Date(now.getTime() - STALE_MS)],
    );
    return (rows[0] as Claimed | undefined) ?? null;
  });
}

/** Writes the outcome; false when the crew deleted the clip meanwhile (its new file then goes). */
async function settle(
  deps: AppDeps,
  id: string,
  o: {
    codec: "ok" | "warn";
    file?: string;
    bytes?: number;
    original?: string;
    originalBytes?: number;
    grew?: number;
  },
): Promise<boolean> {
  return deps.db.tenant(async (c) => {
    await holdCount(c, deps.storage);
    const { rows } = await c.query(
      `UPDATE tournament_footage SET codec = $2, codec_at = NULL,
         file = coalesce($3, file), bytes = coalesce($4, bytes), type = CASE WHEN $3::text IS NULL THEN type ELSE 'video/mp4' END,
         original_file = coalesce($5, original_file), original_bytes = coalesce($6, original_bytes)
       WHERE id = $1 RETURNING id`,
      [id, o.codec, o.file ?? null, o.bytes ?? null, o.original ?? null, o.originalBytes ?? null],
    );
    return rows.length > 0;
  });
}

async function one(deps: AppDeps, clip: Claimed): Promise<void> {
  const input = footagePath(deps.filesDir, clip.file);
  const plan = planFor(await deps.codec.probe(input));
  const before = Number(clip.bytes);
  if (plan === "keep" || plan === "warn") {
    if (await settle(deps, clip.id, { codec: plan === "keep" ? "ok" : "warn" }))
      await offer(deps, clip.file, before);
    return;
  }
  const out = await tmpPath(deps.filesDir);
  try {
    if (plan === "remux") await deps.codec.remux(input, out);
    else await deps.codec.transcode(input, out);
  } catch (err) {
    deps.log.warn({ err, footage: clip.id, plan }, "a clip could not be made playable");
    await rm(out, { force: true });
    if (await settle(deps, clip.id, { codec: "warn" })) await offer(deps, clip.file, before);
    return;
  }
  const made = (await stat(out)).size;
  const name = `${clip.id}${plan === "remux" ? "" : "-h264"}.mp4`;
  // The new file's bytes are counted before it is kept; a remux replaces the upload's.
  await deps.storage.reserve(made).catch(async (err: unknown) => {
    await rm(out, { force: true });
    throw err;
  });
  if (plan === "remux") {
    await place(deps.filesDir, out, name);
    const done = await settle(deps, clip.id, { codec: "ok", file: name, bytes: made });
    // The upload goes only once the row points at the new file; a failed settle must not lose the clip.
    if (name !== clip.file) await rm(input, { force: true });
    if (!done) return dropMade(deps, name, made);
    await releaseHeld(deps.storage, before, deps.log);
    await offer(deps, name, made);
    return;
  }
  await place(deps.filesDir, out, name);
  const kept = await settle(deps, clip.id, {
    codec: "ok",
    file: name,
    bytes: made,
    original: clip.file,
    originalBytes: before,
  });
  if (!kept) return dropMade(deps, name, made);
  await offer(deps, name, made);
  await offer(deps, clip.file, before);
}

async function dropMade(deps: AppDeps, name: string, bytes: number) {
  await removeFile(deps, name);
  await releaseHeld(deps.storage, bytes, deps.log);
}

/** Every clip of the event waiting for the codec step, one after another. */
export async function processClips(deps: AppDeps, tenant: string): Promise<number> {
  return withTenant(tenant, async () => {
    let done = 0;
    for (let clip = await claim(deps); clip !== null; clip = await claim(deps)) {
      await one(deps, clip).catch((err: unknown) => {
        deps.log.warn({ err, footage: clip.id }, "the codec step failed; it is tried again later");
      });
      done += 1;
    }
    return done;
  });
}
