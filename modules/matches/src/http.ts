/** What the routes share: the app's dependencies, who the caller is, and the write wrapper. */
import { KitError, NotSignedIn, checkAdminAccess, isTenantId, withTenant } from "@lanstage/kit";
import type {
  Health,
  Logger,
  Outbox,
  RightsChecker,
  ServiceIdentity,
  Session,
  SqlClient,
  TenantContext,
  TenantResolver,
} from "@lanstage/kit";
import type { FastifyReply, FastifyRequest } from "fastify";
import { onRun } from "./act.js";
import type { Work } from "./act.js";
import type { Db } from "./db.js";
import { invalid, notFound } from "./errors.js";
import { keyOf, once } from "./idempotency.js";
import type { Answer } from "./idempotency.js";
import type { Actor } from "./types.js";
import { runView } from "./view.js";

export const READ = "matches.run.read";
export const MANAGE = "matches.run.manage";

/** The modules that own runs, by purpose (contracts/matches.md, Purposes). */
export const OWNERS: Record<string, string> = { tournament_session: "tournament" };

export interface AppDeps {
  db: Db;
  outbox: Outbox;
  rights: RightsChecker;
  tenants: TenantResolver;
  /** Verifies the modules that call /internal/matches/. */
  service: ServiceIdentity;
  health: Health;
  log: Logger;
  now: () => Date;
  /** A dev server's tools (`LANSTAGE_VERSION=dev`): the test-run cleanup's paths (routes-dev.ts). */
  devTools?: boolean;
  /** The current event's language: admin's own `language` setting, for the lobby's name (#1666). */
  language?: () => Promise<unknown>;
}

export const tenantOf = (request: FastifyRequest): TenantContext => {
  const t = request.tenant;
  if (t === null) throw new KitError("no event", { status: 404, code: "not_found" });
  return t;
};

const header = (request: FastifyRequest, name: string): string | undefined => {
  const value = request.headers[name];
  return typeof value === "string" ? value : undefined;
};

export const actorOf = (s: Session): Actor => ({
  user_id: s.userId,
  name: s.userName,
  service: null,
});

/** A crew member with `right`, from where admin may be reached (the event's admin access). */
export async function crew(deps: AppDeps, request: FastifyRequest, right: string): Promise<Actor> {
  const session = await deps.rights.checkHeaders((name) => header(request, name), right);
  checkAdminAccess(tenantOf(request), request.ip);
  return actorOf(session);
}

/** Crew as `crew()` knows it: the manage right, from where admin may be reached. */
export function crewOf(session: Session, request: FastifyRequest): boolean {
  if (!session.rights.has(MANAGE)) return false;
  try {
    checkAdminAccess(tenantOf(request), request.ip);
    return true;
  } catch {
    return false;
  }
}

/** Anyone signed in, with their rights. */
export async function signedIn(deps: AppDeps, request: FastifyRequest): Promise<Session> {
  return deps.rights.fromHeaders((name) => header(request, name));
}

export const eventArchived = (): KitError =>
  new KitError("The event is archived: its runs are read-only.", {
    status: 409,
    code: "event_archived",
  });

/**
 * One idempotent write in one tenant transaction (E2); its events go out once it has committed
 * (E12). The answer is the run after the write, with the fields `fn` returns beside it.
 */
export async function writeRun(
  deps: AppDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  actor: Actor,
  run: string,
  fn: (w: Work) => Promise<unknown>,
  status = 200,
): Promise<FastifyReply> {
  return idempotent(deps, request, reply, actor, async (c) => {
    const done = await onRun(deps, c, run, actor, fn);
    const extra = typeof done.value === "object" && done.value !== null ? done.value : {};
    return { status, body: { run: runView(done.run), ...extra } };
  });
}

/** An idempotent write that is not one run's (creating a run, a person's privacy delete). */
export async function idempotent(
  deps: AppDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  actor: Actor,
  fn: (c: SqlClient) => Promise<Answer>,
): Promise<FastifyReply> {
  const key = keyOf(request.headers["idempotency-key"]);
  const caller =
    actor.service === null ? `user:${actor.user_id ?? ""}` : `service:${actor.service}`;
  const answer = await deps.db.tenant((c) => once(c, caller, key, deps.now(), () => fn(c)));
  await deps.outbox.flush();
  if (answer.status === 204) return reply.status(204).send();
  return reply.status(answer.status).send(answer.body);
}

/** A person's write on an event's hostname: the event must not be archived. */
export function checkWritable(request: FastifyRequest): void {
  if (tenantOf(request).status === "archived") throw eventArchived();
}

/** An internal call names its event in `tenant_id`; the work then runs inside that tenant. */
export async function inTenant<T>(
  deps: AppDeps,
  request: FastifyRequest<{ Querystring: { tenant_id?: string } }>,
  fn: (ctx: TenantContext) => Promise<T>,
): Promise<T> {
  const tenant = request.query.tenant_id;
  if (tenant === undefined || !isTenantId(tenant)) throw invalid("tenant_id", "is required");
  const ctx = await deps.tenants.byId(tenant);
  if (ctx === null) throw notFound("event");
  return withTenant(tenant, () => fn(ctx));
}

/** The calling module, which must own the purpose it names. */
export function owner(request: FastifyRequest): Actor {
  const service = request.service;
  if (service === null) throw new NotSignedIn("a module's call only");
  return { user_id: null, name: service, service };
}
