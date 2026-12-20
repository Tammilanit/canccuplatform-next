/**
 * The footage API (#951; contracts/tournament.md, Footage): a member sends a clip, a photo or a
 * link; the crew works the queue; the organiser exports everything; the bot hands in what it
 * picked up in Discord. Only an approved item's file is open to anyone at the event (the screens
 * play it); any other stays the crew's and its sender's.
 */
import { randomUUID } from "node:crypto";
import multipart from "@fastify/multipart";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  AdminAccessRestricted,
  MissingRight,
  checkAdminAccess,
  holdCount,
  releaseHeld,
  withTenant,
} from "@lanstage/kit";
import { installServiceIdentity } from "@lanstage/kit/fastify";
import { invalid, notFound } from "./errors.js";
import { addFootage, discordSender, incomingOf, maxBytes } from "./footage-add.js";
import { exportRows, exportStream } from "./footage-export.js";
import { receive, removeFile, serve } from "./footage-files.js";
import {
  STATES,
  decide,
  deleteRow,
  mineOf,
  putSettings,
  queueOf,
  rowOf,
  settingsOf,
} from "./footage.js";
import type { State } from "./footage.js";
import {
  CREW,
  SETTINGS,
  checkWritable,
  crew,
  idempotent,
  maybeSignedIn,
  member,
  tenantOf,
} from "./http.js";
import type { AppDeps } from "./http.js";
import { body } from "./validate.js";

type P = {
  Params: { id: string };
  Querystring: { state?: string; original?: string; tenant_id?: string };
};
const BASE = "/api/tournament/footage";

/**
 * A crew right counts only where admin may be reached (contracts/tournament.md); the sender is a
 * hub user and needs no such place. A refusal is the same 404 an outsider gets, so the item's
 * existence does not leak.
 */
function adminReachable(request: FastifyRequest): boolean {
  try {
    checkAdminAccess(tenantOf(request), request.ip);
    return true;
  } catch (err) {
    if (err instanceof AdminAccessRestricted) return false;
    throw err;
  }
}

/** The form's limit: read first, so a too large file stops streaming at the limit. */
const limitOf = (deps: AppDeps) => deps.db.tenant((c) => settingsOf(c)).then(maxBytes);

export function footageRoutes(app: FastifyInstance, deps: AppDeps): void {
  void app.register(async (scope) => {
    await scope.register(multipart);

    scope.post(BASE, async (request, reply) => {
      checkWritable(request);
      const me = await member(deps, request, "/tournament/footage");
      const received = await receive(request, deps.filesDir, await limitOf(deps));
      const inc = incomingOf(received, {
        user_id: me.userId,
        discord_user_id: null,
        name: me.userName,
      });
      const a = await addFootage(deps, request, `user:${me.userId}`, {
        ...inc,
        source: "hub",
        source_ref: null,
      });
      return reply.status(a.status).send(a.body);
    });
  });

  app.get(`${BASE}/settings`, async (request) => {
    await crew(deps, request, [CREW, SETTINGS]);
    return deps.db.tenant((c) => settingsOf(c));
  });

  app.put(`${BASE}/settings`, async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [SETTINGS]);
    const b = body(request);
    return idempotent(deps, request, reply, `user:${session.userId}`, async (c) => ({
      status: 200,
      body: await putSettings(c, b, deps.now()),
    }));
  });

  app.get<P>(BASE, async (request) => {
    await crew(deps, request, [CREW, SETTINGS]);
    const state = (request.query.state ?? "pending") as State;
    if (!STATES.includes(state)) throw invalid("state", "must be pending, approved or rejected");
    return deps.db.tenant((c) => queueOf(c, state));
  });

  app.get("/api/tournament/me/footage", async (request) => {
    const me = await member(deps, request, "/tournament/footage");
    return { footage: await deps.db.tenant((c) => mineOf(c, me.userId)) };
  });

  app.put<P>(`${BASE}/:id`, async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [CREW, SETTINGS]);
    const b = body(request);
    return idempotent(deps, request, reply, `user:${session.userId}`, async (c) => ({
      status: 200,
      body: { footage: await decide(c, request.params.id, b, session.userId, deps.now()) },
    }));
  });

  app.delete<P>(`${BASE}/:id`, async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [CREW, SETTINGS]);
    let gone: { files: string[]; bytes: number } | undefined;
    const answered = await idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
      await holdCount(c, deps.storage);
      gone = await deleteRow(c, request.params.id);
      return { status: 204, body: null };
    });
    // Files and bytes go only once the row is gone for good: a rollback keeps both.
    if (gone !== undefined) {
      for (const f of gone.files) await removeFile(deps, f);
      await releaseHeld(deps.storage, gone.bytes, deps.log);
    }
    return answered;
  });

  app.get<P>(`${BASE}/:id/file`, async (request, reply) => {
    const row = await deps.db.tenant((c) => rowOf(c, request.params.id));
    if (row.state !== "approved" || request.query.original !== undefined) {
      const who = await maybeSignedIn(deps, request);
      const crewOrSender =
        who !== null &&
        (who.userId === row.user_id ||
          ((who.rights.has(CREW) || who.rights.has(SETTINGS)) && adminReachable(request)));
      if (!crewOrSender) throw notFound("footage");
    }
    const file = request.query.original !== undefined ? row.original_file : row.file;
    if (file === null) throw notFound("file");
    const served = await serve(deps, file, request.headers.range);
    if (served === null) throw notFound("file");
    const type =
      request.query.original !== undefined
        ? "application/octet-stream"
        : (row.type ?? "application/octet-stream");
    reply
      .type(type)
      .header("accept-ranges", "bytes")
      .header(
        "cache-control",
        row.state === "approved" ? "public, max-age=300" : "private, no-store",
      )
      .header("x-content-type-options", "nosniff");
    if (served.range === null)
      return reply.header("content-length", served.size).send(served.stream);
    const { start, end } = served.range;
    return reply
      .status(206)
      .header("content-range", `bytes ${String(start)}-${String(end)}/${String(served.size)}`)
      .header("content-length", end - start + 1)
      .send(served.stream);
  });

  app.get(`${BASE}/export`, async (request, reply) => {
    await crew(deps, request, [SETTINGS]);
    const rows = await deps.db.tenant((c) => exportRows(c));
    return reply
      .type("application/x-tar")
      .header("content-disposition", 'attachment; filename="footage.tar"')
      .send(exportStream(deps.files, rows, deps.now()));
  });
}

const SOURCES = ["discord", "photos"] as const;

/**
 * The bot's way in, by the service name with the event in `tenant_id` (contracts/bot.md): a
 * #tournaments post's picture or clip into the queue, or a #photos picture a crew member reacted
 * to, approved (D32 A). The message id keeps the same message from coming in twice.
 */
export function footageBotRoutes(app: FastifyInstance, deps: AppDeps): void {
  void app.register(async (scope) => {
    installServiceIdentity(scope, deps.service, { prefix: "/internal/tournament/footage" });
    await scope.register(multipart);
    scope.post<P>("/internal/tournament/footage", async (request: FastifyRequest<P>, reply) => {
      if (request.service !== "bot") throw new MissingRight("only the bot hands in footage");
      const ctx = await deps.tenants.byId(request.query.tenant_id ?? "");
      if (ctx === null) throw notFound("event");
      // No person's key: each call is its own, and the message id stops a repeat (409).
      request.headers["idempotency-key"] ??= randomUUID();
      return withTenant(ctx.tenant_id, async () => {
        const received = await receive(request, deps.filesDir, await limitOf(deps));
        const field = (n: string) => received.fields[n]?.[0] ?? "";
        const source = field("source") as (typeof SOURCES)[number];
        const ref = field("source_ref");
        const discordId = field("discord_user_id");
        if (!SOURCES.includes(source) || !/^\d{1,20}$/.test(ref) || !/^\d{1,20}$/.test(discordId))
          throw invalid("source", "needs source, source_ref and discord_user_id");
        const sender = await deps.db.tenant((c) => discordSender(c, discordId));
        const inc = incomingOf(
          { fields: { ...received.fields, link: [] }, file: received.file },
          sender,
          field("session_id") || undefined,
        );
        const a = await addFootage(deps, request, "service:bot", {
          ...inc,
          source,
          source_ref: ref,
        });
        return reply.status(a.status).send(a.body);
      });
    });
  });
}
