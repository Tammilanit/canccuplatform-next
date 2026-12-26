/** What the routes share: the app's dependencies, who the caller is, and the write wrapper. */
import { createHash } from "node:crypto";
import { KitError, NotSignedIn, checkAdminAccess, MissingRight } from "@lanstage/kit";
import type {
  ErrorBody,
  Health,
  Logger,
  Outbox,
  RightsChecker,
  SecretBox,
  ServiceIdentity,
  Session,
  SqlClient,
  EventFiles,
  StorageQuota,
  TenantContext,
  TenantResolver,
} from "@lanstage/kit";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Audit } from "./audit.js";
import type { Db } from "./db.js";
import type { DevReader } from "./dev-reader.js";
import type { Codec } from "./footage-codec.js";
import type { FetchLink } from "./footage-links.js";
import { keyOf, once, stored } from "./idempotency.js";
import type { Answer } from "./idempotency.js";
import type { Games } from "./games.js";
import type { MatchesClient } from "./matches-client.js";
import type { ReaderFor } from "./reader.js";
import type { Actor } from "./types.js";

export const SETTINGS = "tournament.settings.write";
export const CREW = "tournament.crew.manage";
/** matches' rights the presets join (contracts/tournament.md, Rights). */
export const RUN_READ = "matches.run.read";
export const RUN_MANAGE = "matches.run.manage";

/** Where a page sends someone to sign in (admin's sign-in page on the event's hostname). */
export const SIGN_IN = "/admin/sign-in";

/** A person's Discord id for the Person shape (contracts/events.md, People in events). */
export type People = (userId: string) => Promise<{ discord_user_id: string | null }>;
/** Whether a signed-in user is a member of the event (U12 B). */
export type Members = (tenant: string, userId: string) => Promise<boolean>;

/** `GET /api/tenants/current/series` with the caller's cookie: the series' events. */
export type Series = (
  host: string,
  cookie: string,
) => Promise<{ id: string; name: string; caller_is_admin: boolean }[]>;

export interface AppDeps {
  db: Db;
  outbox: Outbox;
  rights: RightsChecker;
  tenants: TenantResolver;
  service: ServiceIdentity;
  health: Health;
  log: Logger;
  now: () => Date;
  matches: MatchesClient;
  games: Games;
  people: People;
  members: Members;
  /** The shared files volume's root (`/files`); the champions' photos go under `<tenant>/tournament/`. */
  filesDir: string;
  /** The event's files that may move to its own bucket (photos and score screens, #949). */
  files: EventFiles;
  /** The event's storage quota, which the champions' photos count against. */
  storage: StorageQuota;
  /** The events of the request's event's series, as the caller sees them (the clone's check). */
  series: Series;
  /** Seals the reader's provider key; null without `LANSTAGE_SECRETS_KEY` (no key can be kept). */
  secrets: SecretBox | null;
  readerFor: ReaderFor;
  /**
   * The dev reader (`LANSTAGE_TOURNAMENT_READER=fake`, dev only, dev-reader.ts): it reads the test
   * run's drawn screenshots without a key, and the hub offers a sample shot. Unset everywhere else.
   */
  devReader?: DevReader;
  /** The tenants module's audit log: the reader key's set, replace and revoke. */
  audit: Audit;
  /** ffmpeg for the clips (D30 C), a stand-in in tests. */
  codec: Codec;
  /** Saves a copy of a footage link from the hosts the event allows. */
  fetchLink: FetchLink;
  /** The event's language: admin's own `language` setting (#1604), for the visitors' pages. */
  language: (tenant: string) => Promise<string>;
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

export const actorOf = (s: Session): Actor => ({ user_id: s.userId, name: s.userName });

/** Anyone signed in, with their rights. */
export async function signedIn(deps: AppDeps, request: FastifyRequest): Promise<Session> {
  return deps.rights.fromHeaders((name) => header(request, name));
}

/** The caller when signed in, else null (public reads that add the caller's own part). */
export async function maybeSignedIn(
  deps: AppDeps,
  request: FastifyRequest,
): Promise<Session | null> {
  try {
    return await signedIn(deps, request);
  } catch (err) {
    if (err instanceof NotSignedIn) return null;
    throw err;
  }
}

/** The crew or the lead: one of `rights`, from where admin may be reached. */
export async function crew(
  deps: AppDeps,
  request: FastifyRequest,
  rights: readonly string[],
): Promise<Session> {
  const session = await signedIn(deps, request);
  if (!rights.some((r) => session.rights.has(r))) throw new MissingRight(`needs ${rights[0]}`);
  checkAdminAccess(tenantOf(request), request.ip);
  return session;
}

/** A refusal that carries the sign-in link, so a page shows the link, not a place (U12 B). */
export class SignInFirst extends KitError {
  constructor(
    message: string,
    o: { status: number; code: string },
    readonly signInUrl: string,
  ) {
    super(message, o);
  }
  override toBody(): ErrorBody {
    const body = super.toBody();
    return { error: { ...body.error, sign_in_url: this.signInUrl } as ErrorBody["error"] };
  }
}

export const signInUrl = (next: string) => `${SIGN_IN}?next=${encodeURIComponent(next)}`;

/** A member of the event, signed in on its hostname: only members play (U12 B). */
export async function member(
  deps: AppDeps,
  request: FastifyRequest,
  next = "/tournament/",
): Promise<Session> {
  const session = await maybeSignedIn(deps, request);
  if (session === null)
    throw new SignInFirst(
      "Sign in with Discord to play.",
      { status: 401, code: "not_signed_in" },
      signInUrl(next),
    );
  if (!(await deps.members(tenantOf(request).tenant_id, session.userId)))
    throw new SignInFirst(
      "Only members of the event's Discord server play. Sign in with the account that is.",
      { status: 403, code: "not_a_member" },
      signInUrl(next),
    );
  return session;
}

export const eventArchived = (): KitError =>
  new KitError("The event is archived: its tournament is read-only.", {
    status: 409,
    code: "event_archived",
  });

/** A write on an event's hostname: the event must not be archived. */
export function checkWritable(request: FastifyRequest): void {
  if (tenantOf(request).status === "archived") throw eventArchived();
}

/**
 * One idempotent write in one tenant transaction (E2); its events go out once it has committed
 * (E12). `caller` keys the idempotency: the person, or a module.
 */
export async function idempotent(
  deps: AppDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  caller: string,
  fn: (c: SqlClient) => Promise<Answer>,
): Promise<FastifyReply> {
  return send(reply, await idempotentAnswer(deps, request, caller, fn));
}

/** `idempotent`'s answer, not yet sent: for a write with a step after its commit. */
export async function idempotentAnswer(
  deps: AppDeps,
  request: FastifyRequest,
  caller: string,
  fn: (c: SqlClient) => Promise<Answer>,
): Promise<Answer> {
  const key = keyOf(request.headers["idempotency-key"]);
  const answer = await deps.db.tenant((c) => once(c, caller, key, deps.now(), () => fn(c)));
  await deps.outbox.flush();
  return answer;
}

/** The stored answer of a finished write with this request's key, or null. */
export async function storedAnswer(
  deps: AppDeps,
  request: FastifyRequest,
  caller: string,
): Promise<Answer | null> {
  const key = keyOf(request.headers["idempotency-key"]);
  return deps.db.tenant((c) => stored(c, caller, key));
}

/**
 * Sends the stored answer of a finished write with this request's key; false when there is none.
 * A write that reads ahead of `idempotent` asks this first: what it reads (the session, the
 * catalogue, art links) may be what the first request changed, so a retry must not read it again.
 */
export async function replayed(
  deps: AppDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  caller: string,
): Promise<boolean> {
  const answer = await storedAnswer(deps, request, caller);
  if (answer !== null) send(reply, answer);
  return answer !== null;
}

export const send = (reply: FastifyReply, answer: Answer): FastifyReply =>
  answer.status === 204 ? reply.status(204).send() : reply.status(answer.status).send(answer.body);

/**
 * The key a write sends on to matches for one of its calls: the same request sends the same key,
 * so a retried write never makes a second run or presses a step twice.
 */
export const keyFor = (request: FastifyRequest, part: string): string =>
  createHash("sha256")
    .update(`${keyOf(request.headers["idempotency-key"])}:${part}`)
    .digest("base64url")
    .slice(0, 43);

/**
 * An id for something one write makes, derived from the idempotency key: a retry makes the same
 * id, so the owner matches stored for the run is the id this write stores.
 */
export const idFor = (request: FastifyRequest, prefix: string, part: string): string => {
  const h = createHash("sha256")
    .update(`${keyOf(request.headers["idempotency-key"])}:id:${part}`)
    .digest("hex");
  const hex = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
  return `${prefix}_${hex}`;
};
