/** What the routes share: the app's dependencies, who the caller is, and the event's state. */
import {
  KitError,
  MissingRight,
  NotSignedIn,
  checkAdminAccess,
  checkInfoAccess,
  isTenantId,
  mayReadSettings,
  mayWriteSettings,
  withTenant,
} from "@lanstage/kit";
import type {
  AdminClient,
  Health,
  Logger,
  Outbox,
  Resolve,
  StorageQuota,
  RightsChecker,
  ServiceIdentity,
  Session,
  TenantContext,
  TenantResolver,
} from "@lanstage/kit";
import type { FastifyRequest } from "fastify";
import type { Pictures } from "@lanstage/kit/art";
import type { Audit } from "./audit.js";
import type { PersonReads } from "./person.js";
import type { Cache } from "./cache.js";
import type { Db } from "./db.js";
import { invalid, notFound } from "./errors.js";
import type { Reads } from "./reads.js";
import type { SurgeRule } from "./surge-rule.js";

export const MODERATE = "games.catalogue.moderate";
export const IGNORE = "games.ignore.write";
/** Game notes and each game's wiki choice (#1264): event admins and the crew presets. */
export const NOTES = "games.notes.write";
/** The module's settings rights (contracts/admin.md, Settings): the wiki setting is one. */
export const SETTINGS_READ = "admin.settings.read";
export const SETTINGS_WRITE = "admin.settings.write";
export const GAMES_FLAG = "games.enabled";

export interface AppDeps {
  db: Db;
  outbox: Outbox;
  /** Admin's API as the person: the Games page reads and saves the hot games settings there. */
  admin: AdminClient;
  rights: RightsChecker;
  tenants: TenantResolver;
  /** Verifies the modules that call /internal/games/. */
  service: ServiceIdentity;
  audit: Audit;
  /** The order's reads from the bot and Notify; each answers null while its module does not. */
  reads: Reads;
  cache: Cache;
  /** The event's files and its quota: art copies live in `<dir>/<tenant>/games/art/`. */
  files: { dir: string; storage: StorageQuota };
  /** Reading art from the art order's links, and cleaning it with the module's own sharp. */
  art: { fetch: (url: string) => Promise<Buffer | null>; pictures: Pictures };
  /** The wiki check's outbound side: the guard's lookups, a page's status, the rate limit. */
  outbound: {
    resolve: Resolve;
    status: (url: URL, address: string, o: { timeoutMs: number }) => Promise<number | null>;
    /** The platform's own hostnames: never a wiki. */
    refusedHosts: string[];
    sleep: (ms: number) => Promise<void>;
  };
  /**
   * The CI stack's knob (`LANSTAGE_GAMES_SHOT_STATES`): `/games/?state=down` draws Games down for its
   * screenshot, `refused` the refusal page and `unread` (with `followed=`) a follow whose hearing
   * Notify can't say, which no shot can cause on a running stack. Never set in production.
   */
  shotStates?: boolean;
  /** The Games pages' reads as the person who opened them: follows, who plays. */
  person: PersonReads;
  /** Whether the signed-in caller is a member of the event (contracts/tenants.md, Members). */
  members: (tenant: string, session: Session) => Promise<boolean>;
  /** The event's surge rule from admin's settings; rejects while they cannot be read. */
  surgeRule: (tenant: string) => Promise<SurgeRule>;
  /** The event's language, admin's own `language` setting; rejects while it cannot be read. */
  language: (tenant: string) => Promise<string>;
  health: Health;
  log: Logger;
  now: () => Date;
}

/**
 * Until the tenants module serves membership (#150), every signed-in session on the event's
 * hostname counts as a member: sessions are bound to one event (Tournament, Pizza and Notify do the
 * same). This is the one place to change when the membership read answers.
 */
export const everySessionIsMember = (): Promise<boolean> => Promise.resolve(true);

/** A signed-in member of the event; a guest is 401 `not_signed_in`, anyone else 403 `not_a_member`. */
export async function member(deps: AppDeps, request: FastifyRequest): Promise<Session> {
  const session = await deps.rights.fromHeaders((name) => header(request, name));
  if (!(await deps.members(tenantOf(request).tenant_id, session))) {
    throw new KitError("Only the event's members read this.", {
      status: 403,
      code: "not_a_member",
    });
  }
  return session;
}

export const tenantOf = (request: FastifyRequest): TenantContext => {
  const t = request.tenant;
  if (t === null) throw new KitError("no event", { status: 404, code: "not_found" });
  return t;
};

/** Games at this event (#745): a flag never set is on. Off, its API answers "not at this event". */
export const gamesOn = (ctx: TenantContext): boolean => ctx.flags[GAMES_FLAG] !== false;

export function checkOn(request: FastifyRequest): TenantContext {
  const ctx = tenantOf(request);
  if (!gamesOn(ctx))
    throw new KitError("Games are not at this event.", { status: 404, code: "not_found" });
  return ctx;
}

const header = (request: FastifyRequest, name: string): string | undefined => {
  const value = request.headers[name];
  return typeof value === "string" ? value : undefined;
};

/** The caller, if signed in; null for a guest. */
export async function caller(deps: AppDeps, request: FastifyRequest): Promise<Session | null> {
  try {
    return await deps.rights.fromHeaders((name) => header(request, name));
  } catch (err) {
    if (err instanceof NotSignedIn) return null;
    throw err;
  }
}

/** Whether the caller is a signed-in member of the event: only they read a note or a wiki link. */
export async function isMember(
  deps: AppDeps,
  request: FastifyRequest,
  session: Session | null,
): Promise<boolean> {
  return session !== null && (await deps.members(tenantOf(request).tenant_id, session));
}

/** A read by a guest follows the event's info-page mode (tenants.md, Info-page mode). */
export function guestRead(request: FastifyRequest, session: Session | null): void {
  if (session !== null) return;
  checkInfoAccess(tenantOf(request), { clientIp: request.ip, viewer: "guest" });
}

/** True when the signed-in caller holds `right` from where admin may be reached. */
export function holds(session: Session | null, request: FastifyRequest, right: string): boolean {
  if (session === null || !session.rights.has(right)) return false;
  try {
    checkAdminAccess(tenantOf(request), request.ip);
    return true;
  } catch {
    return false;
  }
}

/** A crew member with one of `rights`, from where admin may be reached. */
export async function crew(
  deps: AppDeps,
  request: FastifyRequest,
  ...rights: [string, ...string[]]
): Promise<Session> {
  const session = await deps.rights.fromHeaders((name) => header(request, name));
  const held = rights.find((r) => session.rights.has(r));
  // The kit's check answers the one right's 403 `missing_right`.
  if (held === undefined)
    await deps.rights.checkHeaders((name) => header(request, name), rights[0]);
  checkAdminAccess(tenantOf(request), request.ip);
  return session;
}

/**
 * Whoever may see (or, with `write`, change) the games' settings, from where admin may be reached:
 * the kit's rule, as admin's settings API checks it (#746): organisers and the games lead write,
 * the games' other crew read.
 */
export async function settingsCrew(
  deps: AppDeps,
  request: FastifyRequest,
  write: boolean,
): Promise<Session> {
  const session = await deps.rights.fromHeaders((name) => header(request, name));
  const may = write ? mayWriteSettings : mayReadSettings;
  if (!may(session.rights, "games"))
    throw new MissingRight(`needs right ${write ? SETTINGS_WRITE : SETTINGS_READ} or games'`);
  checkAdminAccess(tenantOf(request), request.ip);
  return session;
}

/** A person's write on an event's hostname: the event must not be archived (E9). */
export function checkWritable(request: FastifyRequest): void {
  if (tenantOf(request).status === "archived") {
    throw new KitError("The event is archived: its catalogue is read-only.", {
      status: 409,
      code: "event_archived",
    });
  }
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

/** The calling module, which must be one of `allowed`. */
export function serviceOf(request: FastifyRequest, ...allowed: string[]): string {
  const service = request.service;
  if (service === null) throw new NotSignedIn("a module's call only");
  if (!allowed.includes(service)) {
    throw new KitError(`module ${service} may not read this`, {
      status: 403,
      code: "missing_right",
    });
  }
  return service;
}
