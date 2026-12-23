/** The current theme and the served theme files (contracts/theming.md, Upload safety). */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  InfoPagesClosed,
  NotSignedIn,
  checkInfoAccess,
  requireTenant,
  sessionIdFromCookie,
} from "@lanstage/kit";
import type { RightsChecker, Session } from "@lanstage/kit";
import type { Db } from "./db.js";
import { CONTENT_TYPES, FILE_NAME, extOf } from "./files.js";
import type { FileStore } from "./files.js";
import { needs, notFound, tenantOf } from "./http.js";
import type { ProfileSource } from "./profile.js";
import { currentTheme, revisionZero } from "./theme.js";
import { adminTokens, withScheme } from "./tokens.js";
import type { Tokens } from "./tokens.js";

export interface RouteDeps {
  db: Db;
  files: FileStore;
  profile: ProfileSource;
  rights: RightsChecker;
}

/**
 * Until the tenants membership API lands (#150), any valid session on the event's hostname counts
 * as a member, as in the agenda module. #150 replaces this one check.
 */
function isMember(session: Session): boolean {
  return session.expiresAt.getTime() > Date.now();
}

/**
 * The info-page mode: guests first, so a public event's theme never waits on admin; a session is
 * looked up only when guests are kept out.
 */
async function checkReader(request: FastifyRequest, rights: RightsChecker): Promise<void> {
  const ctx = tenantOf(request);
  try {
    checkInfoAccess(ctx, { clientIp: request.ip, viewer: "guest" });
    return;
  } catch (err) {
    if (!(err instanceof InfoPagesClosed)) throw err;
    if (sessionIdFromCookie(request.headers.cookie) === undefined) throw err;
    let member = false;
    try {
      member = isMember(await rights.session(request.headers.cookie));
    } catch (sessionErr) {
      if (!(sessionErr instanceof NotSignedIn)) throw sessionErr;
    }
    if (!member) throw err;
  }
}

const SVG_POLICY = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
const IMMUTABLE = "public, max-age=31536000, immutable";

/**
 * The one byte range a `Range` header asks for (RFC 9110, 14.2): Safari and iOS play an MP4 only
 * with ranges, and a seek or loop then reads a part, not the whole video (#1340). Undefined (the
 * whole file, which a client must accept) for several ranges or one this does not read.
 */
function byteRange(
  header: string | undefined,
  size: number,
): [number, number] | "none" | undefined {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (m === null || (m[1] === "" && m[2] === "")) return undefined;
  if (m[1] === "") {
    const last = Number(m[2]);
    return last === 0 || size === 0 ? "none" : [Math.max(0, size - last), size - 1];
  }
  const start = Number(m[1]);
  if (start >= size) return "none";
  const end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  return end < start ? undefined : [start, end];
}

export function sendFile(
  reply: FastifyReply,
  name: string,
  bytes: Buffer,
  cache: string,
): FastifyReply {
  const ext = extOf(name);
  void reply
    .header("content-type", CONTENT_TYPES[ext])
    .header("x-content-type-options", "nosniff")
    .header("cross-origin-resource-policy", "same-origin")
    .header("cache-control", cache)
    .header("accept-ranges", "bytes");
  if (ext === "svg") {
    // Even opened on its own, an SVG runs nothing and is never shown inline as a page.
    void reply
      .header("content-security-policy", SVG_POLICY)
      .header("content-disposition", "attachment");
  }
  // A video plays where it is named and never downloads as a file (plan issue-784 D19).
  if (ext === "mp4" || ext === "webm") void reply.header("content-disposition", "inline");
  const range = byteRange(reply.request.headers.range, bytes.length);
  if (range === "none") {
    // An empty body: the file's type and disposition would misname it, and a shared cache could
    // keep it for the file's address under the immutable header.
    void reply.removeHeader("content-type").removeHeader("content-disposition");
    return reply
      .status(416)
      .header("cache-control", "no-store")
      .header("content-range", `bytes */${bytes.length}`)
      .send();
  }
  if (range === undefined) return reply.send(bytes);
  const [start, end] = range;
  return reply
    .status(206)
    .header("content-range", `bytes ${start}-${end}/${bytes.length}`)
    .send(bytes.subarray(start, end + 1));
}

/**
 * Whether the draft (`draft`), else a revision, refers to the file: a saved preset's own files
 * (`p:<id>`) are served by neither, as only the organisers see them. The transaction ends before
 * the disk read, freeing its connection.
 */
export function referenced(db: Db, name: string, draft: boolean): Promise<boolean> {
  return db.tenant(async (c) => {
    const { rows } = await c.query(
      `SELECT 1 FROM theming_file_refs WHERE file = $1 AND owner ~ $2 LIMIT 1`,
      [name, draft ? "^draft$" : "^r:"],
    );
    return rows.length > 0;
  });
}

/**
 * A revision's token CSS stored before #1522 gains its scheme (withScheme); any other file is sent
 * as stored. Only a CSS file without the line costs the lookup. The added line depends on the
 * stored revision alone, so the address still always serves the same bytes.
 */
async function servedTokensCss(db: Db, name: string, bytes: Buffer): Promise<Buffer> {
  if (extOf(name) !== "css" || bytes.includes("color-scheme:")) return bytes;
  const row = await db.tenant(async (c) => {
    const { rows } = await c.query(
      `SELECT tokens, tokens_css = $1 AS own FROM theming_revisions
        WHERE tokens_css = $1 OR admin_tokens_css = $1 LIMIT 1`,
      [name],
    );
    return rows[0] as { tokens: Tokens; own: boolean } | undefined;
  });
  if (row === undefined) return bytes;
  const tokens = row.own ? row.tokens : adminTokens(row.tokens);
  return Buffer.from(withScheme(bytes.toString("utf8"), tokens));
}

export function themeRoutes(app: FastifyInstance, deps: RouteDeps): void {
  app.get("/api/theming/current", async (request, reply) => {
    await checkReader(request, deps.rights);
    const theme = await currentTheme(deps.db, deps.profile);
    // Short-lived: surfaces switch on theming.theme.published, this read only catches up.
    void reply.header("cache-control", "no-cache");
    return theme;
  });

  // Public like the pages that link it; the file name is its content's hash, so it never changes.
  app.get<{ Params: { file: string } }>("/theming/a/:file", async (request, reply) => {
    const name = request.params.file;
    if (!FILE_NAME.test(name)) throw notFound();
    const generated = revisionZero(await deps.profile(requireTenant())).files.get(name);
    if (generated !== undefined) return sendFile(reply, name, generated, IMMUTABLE);
    const bytes = (await referenced(deps.db, name, false))
      ? await deps.files.read(name)
      : undefined;
    if (bytes === undefined) throw notFound();
    return sendFile(reply, name, await servedTokensCss(deps.db, name, bytes), IMMUTABLE);
  });

  app.get<{ Params: { file: string } }>(
    "/theming/draft/:file",
    { preHandler: needs(deps.rights, "theming.theme.write") },
    async (request, reply) => {
      const name = request.params.file;
      if (!FILE_NAME.test(name)) throw notFound();
      const bytes = (await referenced(deps.db, name, true))
        ? await deps.files.read(name)
        : undefined;
      if (bytes === undefined) throw notFound();
      return sendFile(reply, name, bytes, "no-store");
    },
  );
}
