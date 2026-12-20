/**
 * One item into the crew's queue (#951): a file or a link from the hub, a Discord post the bot
 * picked up, or a #photos picture a crew member reacted to (approved at once, D32 A). Everything
 * is checked before anything is kept: the session, the tags, the link's host, the file's type by
 * its bytes and its size. A photo is re-encoded without its metadata (a phone photo's location);
 * a clip waits for the codec step (footage-clips.ts) before it is offered to the event's bucket.
 */
import { readFile, rm, writeFile } from "node:fs/promises";
import type { FastifyRequest } from "fastify";
import { KitError, holdCount, releaseHeld } from "@lanstage/kit";
import type { SqlClient } from "@lanstage/kit";
import { conflict, invalid } from "./errors.js";
import { offer, place, removeFile, sniffFile, tmpPath, tooLarge } from "./footage-files.js";
import type { Received } from "./footage-files.js";
import { checkLink } from "./footage-links.js";
import { footageView, rowOf, settingsOf } from "./footage.js";
import type { Settings } from "./footage.js";
import { idFor } from "./http.js";
import type { AppDeps } from "./http.js";
import { keyOf, once } from "./idempotency.js";
import type { Answer } from "./idempotency.js";
import { cleanPhoto } from "./photos.js";
import { mustSession } from "./store.js";

export interface Sender {
  user_id: string | null;
  discord_user_id: string | null;
  name: string;
}

export interface Incoming {
  /** Null: the session that started last (the bot's posts name none). */
  session_id: string | null;
  link: string | null;
  tagged: string[];
  file: Received["file"];
  source: "hub" | "discord" | "photos";
  source_ref: string | null;
  sender: Sender;
}

const MB = 1_000_000;
/** The larger limit: what a form's file may be before its bytes say which kind it is. */
export const maxBytes = (s: Settings) => Math.max(s.clip_mb, s.photo_mb) * MB;

/** The form's fields as one item, or 400. */
export function incomingOf(r: Received, sender: Sender, session_id = r.fields.session_id?.[0]) {
  const link = r.fields.link?.[0]?.trim() ?? "";
  if (r.file === null && link === "") throw invalid("file", "send a file or paste a link");
  return {
    session_id: session_id ?? null,
    link: link === "" ? null : link,
    tagged: [...new Set(r.fields.tagged ?? [])].slice(0, 20),
    file: r.file,
    sender,
  };
}

async function sessionFor(c: SqlClient, id: string | null, now: Date): Promise<string> {
  if (id !== null) {
    const l = await mustSession(c, id);
    if (l.s.status === "cancelled")
      throw conflict("session_cancelled", "That session was cancelled.");
    return l.s.id;
  }
  const { rows } = await c.query(
    `SELECT id FROM tournament_sessions WHERE status <> 'cancelled' AND starts_at <= $1
     AND starts_at > $1 - interval '12 hours' ORDER BY starts_at DESC, id LIMIT 1`,
    [now],
  );
  const found = (rows[0] as { id: string } | undefined)?.id;
  if (found === undefined) throw conflict("no_session", "No session has started yet.");
  return found;
}

/** Tags are the session's own players: their names as they signed up. */
async function tagsOf(c: SqlClient, session: string, ids: string[]) {
  if (ids.length === 0) return [];
  const { rows } = await c.query(
    `SELECT DISTINCT ON (user_id) user_id, name FROM tournament_registrations
     WHERE session_id = $1 AND user_id = ANY($2) ORDER BY user_id, registered_at DESC`,
    [session, ids],
  );
  const found = new Map(
    (rows as { user_id: string; name: string }[]).map((r) => [r.user_id, r.name]),
  );
  if (ids.some((id) => !found.has(id))) throw invalid("tagged", "tag only the session's players");
  return ids.map((user_id) => ({ user_id, name: found.get(user_id) ?? "" }));
}

/** A Discord sender as the tournament knows them: their sign-up's account and name. */
export async function discordSender(c: SqlClient, discordUserId: string): Promise<Sender> {
  const { rows } = await c.query(
    `SELECT user_id, name FROM tournament_registrations WHERE discord_user_id = $1
     ORDER BY registered_at DESC LIMIT 1`,
    [discordUserId],
  );
  const r = rows[0] as { user_id: string | null; name: string } | undefined;
  return {
    user_id: r?.user_id ?? null,
    discord_user_id: discordUserId,
    name: r?.name ?? "Discord member",
  };
}

interface Ready {
  path: string;
  bytes: number;
  kind: "photo" | "clip";
  type: string;
  ext: string;
}

/** A received or copied file, checked and made ready to keep; its tmp file goes on a refusal. */
async function ready(deps: AppDeps, s: Settings, path: string, bytes: number): Promise<Ready> {
  try {
    const sniffed = await sniffFile(path);
    if (sniffed === null)
      throw new KitError("Send a JPEG, PNG or WebP photo, or an MP4, MOV or WebM clip.", {
        status: 415,
        code: "unsupported_media_type",
      });
    if (sniffed.kind === "clip") {
      if (bytes > s.clip_mb * MB) throw tooLarge(s.clip_mb, "clip");
      return { path, bytes, ...sniffed };
    }
    if (bytes > s.photo_mb * MB) throw tooLarge(s.photo_mb, "photo");
    const clean = await cleanPhoto(await readFile(path), sniffed.type);
    await writeFile(path, clean.image);
    return { path, bytes: clean.image.length, kind: "photo", type: clean.type, ext: clean.ext };
  } catch (err) {
    await rm(path, { force: true });
    throw err;
  }
}

/** The link's saved copy, or null when the host did not give one (the sender is asked for the file). */
async function copyOf(deps: AppDeps, s: Settings, link: string): Promise<Ready | null> {
  const to = await tmpPath(deps.filesDir);
  const got = await deps.fetchLink(link, { maxBytes: maxBytes(s), hosts: s.hosts, to });
  if ("failed" in got) {
    await rm(to, { force: true });
    return null;
  }
  return ready(deps, s, to, got.bytes).catch(() => null);
}

/** The write's answer, kept for its retry (as `idempotent`, but a page sends it on as a redirect). */
export async function addFootage(
  deps: AppDeps,
  request: FastifyRequest,
  caller: string,
  inc: Incoming,
): Promise<Answer> {
  const now = deps.now();
  let file: Ready | null = null;
  try {
    const { s, session, tagged } = await deps.db.tenant(async (c) => {
      const s = await settingsOf(c);
      const session = await sessionFor(c, inc.session_id, now);
      return { s, session, tagged: await tagsOf(c, session, inc.tagged) };
    });
    const link = inc.link === null ? null : checkLink(inc.link, s.hosts).toString();
    if (inc.file !== null) {
      const received = inc.file;
      inc.file = null;
      file = await ready(deps, s, received.path, received.bytes);
    }
    const copy = file === null && link !== null ? await copyOf(deps, s, link) : null;
    if (copy !== null) file = copy;
    const kept = file;
    const id = idFor(request, "ft", "footage");
    const name = kept === null ? null : `${id}.${kept.ext}`;
    const did = { ran: false };
    const key = keyOf(request.headers["idempotency-key"]);
    const answered = await deps.db.tenant((c) =>
      once(c, caller, key, now, async () => {
        did.ran = true;
        await holdCount(c, deps.storage);
        if (kept !== null && name !== null) {
          await deps.storage.reserve(kept.bytes);
          await place(deps.filesDir, kept.path, name);
        }
        try {
          await c.query(
            `INSERT INTO tournament_footage (id, session_id, kind, source, source_ref, state, link, copy,
             file, type, bytes, codec, user_id, discord_user_id, name, tagged, decided_at, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
            [
            id, session, kept?.kind ?? "link", inc.source, inc.source_ref,
            inc.source === "photos" ? "approved" : "pending", link,
            // A link sent with its file needs no copy: nothing to ask the sender for (#1253).
            link === null ? "none" : copy !== null ? "saved" : kept !== null ? "none" : "failed",
            name, kept?.type ?? null, kept?.bytes ?? 0, kept?.kind === "clip" ? "pending" : "ok",
            inc.sender.user_id, inc.sender.discord_user_id, inc.sender.name, JSON.stringify(tagged),
            inc.source === "photos" ? now : null, now,
          ], // prettier-ignore
          );
        } catch (err) {
          if (name !== null) await removeFile(deps, name);
          if (kept !== null) await releaseHeld(deps.storage, kept.bytes, deps.log);
          if ((err as { code?: string }).code === "23505")
            throw conflict("footage_exists", "That message is in the queue already.");
          throw err;
        }
        return { status: 201, body: { footage: footageView(await rowOf(c, id)) } };
      }),
    );
    if (!did.ran && kept !== null) await rm(kept.path, { force: true });
    // A clip is offered once the codec step has made it playable (footage-clips.ts).
    if (did.ran && kept?.kind === "photo" && name !== null) await offer(deps, name, kept.bytes);
    return answered;
  } finally {
    if (inc.file !== null) await rm(inc.file.path, { force: true });
    if (file !== null) await rm(file.path, { force: true });
  }
}
