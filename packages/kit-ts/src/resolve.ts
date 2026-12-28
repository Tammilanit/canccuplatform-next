/**
 * Host → tenant (0013 item 2, contracts/tenants.md, Resolving the tenant). The tenant comes only
 * from the request's hostname, through the tenants API; a module never reads the registry itself.
 */
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { modulesOff, type TenantContext } from "./access.js";
import type { Event } from "./bus.js";
import { ConfigError } from "./config.js";
import { KitError } from "./errors.js";
import type { ServiceIdentity } from "./service.js";
import { isTenantId } from "./tenant.js";

/** The tenant the IP-mode demo stack serves. */
export const DEMO_TENANT = "demo";
export const RESOLVE_CACHE_MS = 30_000;
/** The Host header is the client's: without a bound, random hosts would grow the cache forever. */
export const RESOLVE_CACHE_MAX = 10_000;
/**
 * How long a call to `/internal/tenants/*` may take (#1696): a tenants module that hangs must not
 * stop a caller that sets no limit of its own, such as a module's scheduler going through its
 * events. A caller's own shorter limit still wins.
 */
export const TENANTS_ASK_TIMEOUT_MS = 5000;

/** An unknown host gets 404 with no detail, so it learns nothing about the registry. */
export class UnknownHost extends KitError {
  static override defaultStatus = 404;
  static override defaultCode = "not_found";
  constructor() {
    super("Not found.");
  }
}

export class TenantsUnavailable extends KitError {
  static override defaultStatus = 503;
  static override defaultCode = "tenants_unavailable";
}

export type Resolution =
  | { kind: "tenant"; context: TenantContext }
  /** The central sign-in host or the superadmin hostname: outside tenant resolution. */
  | { kind: "platform"; host: string };

/** Lowercase, without the port or a trailing dot; `undefined` for an empty host. */
export function normalizeHost(host: string | null | undefined): string | undefined {
  let h = (host ?? "").trim().toLowerCase();
  if (h.startsWith("[")) h = h.slice(1, h.indexOf("]") === -1 ? undefined : h.indexOf("]"));
  else if (isIP(h) !== 6) h = h.replace(/:\d*$/, "");
  h = h.replace(/\.$/, "");
  return h === "" ? undefined : h;
}

export interface IpMode {
  /** The platform version; IP mode runs only while it is `dev` (0013 item 2). */
  version: string;
  /**
   * The demo tenant's context, or null when IP mode must not serve. Without it the resolver asks
   * `GET /internal/tenants/ip-mode`, so every module runs IP mode the same way. The kit refuses
   * anything but the demo tenant whatever the answer.
   */
  load?: () => Promise<TenantContext | null>;
}

export interface TenantResolverOptions {
  /** The tenants module's internal base URL, e.g. `http://tenants:8000`. */
  tenantsUrl: string;
  /** The platform's own hostnames (sign-in, superadmin); never resolved to a tenant. */
  platformHosts?: string[];
  /** Only the CI demo stack sets this. */
  ipMode?: IpMode;
  /** Signs every call to `/internal/tenants/*` (audience `tenants`). */
  service?: ServiceIdentity;
  fetch?: typeof fetch;
  /** The limit of each call to the tenants module; `TENANTS_ASK_TIMEOUT_MS` when not set. */
  timeoutMs?: number;
  cacheMs?: number;
  maxEntries?: number;
  now?: () => number;
}

type Cached = { at: number; context: TenantContext | null };

/** What `GET /api/tenants/current` tells anyone about an event (contracts/tenants.md). */
export interface PublicEvent {
  id: string;
  name?: string;
  status: "draft" | "live" | "archived";
  time_zone?: string;
  starts_at?: string | null;
  ends_at?: string | null;
  venue?: { id: string; name: string } | null;
  short_name?: string;
  description?: string;
  /** The modules switched off for the event (#745), from the resolved context: never cached here. */
  modules_off?: string[];
}

/** GET `url` with this Host header, as JSON; the global fetch() would drop the header. */
function getJson(url: string, host: string, cookie?: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const send = url.startsWith("https:") ? httpsRequest : httpRequest;
    const headers = cookie === undefined ? { host } : { host, cookie };
    const req = send(url, { headers, timeout: 5000 }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        if (res.statusCode !== 200) {
          resolve(null);
          return;
        }
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

/** As getJson, through an injected fetch, which is handed the Host header as is. */
async function fetchJson(
  send: typeof fetch,
  url: string,
  host: string,
  cookie?: string,
): Promise<unknown> {
  const headers = cookie === undefined ? { host } : { host, cookie };
  const res = await send(url, { headers, signal: AbortSignal.timeout(5000) });
  return res.status === 200 ? res.json() : null;
}

export class TenantResolver {
  private readonly tenantsUrl: string;
  private readonly platformHosts: Set<string>;
  private readonly fetch: typeof fetch;
  private readonly cacheMs: number;
  private readonly timeoutMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;
  private readonly cache = new Map<string, Cached>();
  private readonly events = new Map<string, { at: number; event: PublicEvent | null }>();

  constructor(private readonly options: TenantResolverOptions) {
    if (options.ipMode !== undefined && options.ipMode.version !== "dev") {
      throw new ConfigError("IP mode runs only while the platform version is dev");
    }
    this.tenantsUrl = options.tenantsUrl.replace(/\/+$/, "");
    this.platformHosts = new Set(
      (options.platformHosts ?? []).map(normalizeHost).filter((h): h is string => h !== undefined),
    );
    this.fetch = options.fetch ?? globalThis.fetch;
    this.cacheMs = options.cacheMs ?? RESOLVE_CACHE_MS;
    this.timeoutMs = options.timeoutMs ?? TENANTS_ASK_TIMEOUT_MS;
    this.maxEntries = options.maxEntries ?? RESOLVE_CACHE_MAX;
    this.now = options.now ?? Date.now;
  }

  async resolve(rawHost: string | null | undefined): Promise<Resolution> {
    const host = normalizeHost(rawHost);
    if (host === undefined) throw new UnknownHost();
    if (this.platformHosts.has(host)) return { kind: "platform", host };
    const hit = this.cache.get(host);
    let context: TenantContext | null;
    if (hit !== undefined && this.now() - hit.at < this.cacheMs) {
      context = hit.context;
    } else {
      this.cache.delete(host);
      context = isIP(host) === 0 ? await this.lookup(host) : await this.ipModeContext();
      this.remember(host, context);
    }
    if (context === null) throw new UnknownHost();
    return { kind: "tenant", context };
  }

  /**
   * The event on this host as `GET /api/tenants/current` tells anyone (its name, dates, state and
   * venue), for the organiser shell's header. Null when the tenants module does not answer: a page
   * then shows a plain header rather than failing.
   *
   * Tenants names a draft event only to its members (contracts/tenants.md, Lifecycle), so for a
   * draft the request's own `cookie` is asked again. That answer is the session's, so it is never
   * cached; an open event keeps the one shared answer whoever asks.
   */
  async event(rawHost: string | null | undefined, cookie?: string): Promise<PublicEvent | null> {
    const host = normalizeHost(rawHost);
    if (host === undefined) return null;
    const hit = this.events.get(host);
    let event: PublicEvent | null;
    if (hit !== undefined && this.now() - hit.at < this.cacheMs) {
      event = hit.event;
    } else {
      event = await this.current(host);
      this.events.delete(host);
      this.events.set(host, { at: this.now(), event });
      while (this.events.size > this.maxEntries) {
        const oldest = this.events.keys().next().value;
        if (oldest === undefined) break;
        this.events.delete(oldest);
      }
    }
    if (event?.status === "draft" && cookie) event = (await this.current(host, cookie)) ?? event;
    return event === null ? null : { ...event, modules_off: await this.off(host) };
  }

  /**
   * The modules switched off on this host's event, from its resolved context (whose cache follows
   * `tenants.flags.changed`); none while that does not answer, as with no flag saved.
   */
  private async off(host: string): Promise<string[]> {
    const found = await this.resolve(host).catch(() => null);
    return found?.kind === "tenant" ? modulesOff(found.context.flags) : [];
  }

  private async current(host: string, cookie?: string): Promise<PublicEvent | null> {
    const url = `${this.tenantsUrl}/api/tenants/current`;
    // An injected fetch is a test app's fake tenants: node:http would reach the real host (#701).
    const injected = this.options.fetch;
    const body = await (
      injected === undefined ? getJson(url, host, cookie) : fetchJson(injected, url, host, cookie)
    ).catch(() => null);
    return typeof body === "object" && body !== null ? (body as PublicEvent) : null;
  }

  get cacheSize(): number {
    return this.cache.size;
  }

  /** A Map iterates in insertion order, so the first key is the oldest entry. */
  private remember(host: string, context: TenantContext | null): void {
    this.cache.delete(host);
    this.cache.set(host, { at: this.now(), context });
    while (this.cache.size > this.maxEntries) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
  }

  private async ipModeContext(): Promise<TenantContext | null> {
    const ipMode = this.options.ipMode;
    if (ipMode === undefined) return null;
    const context = ipMode.load
      ? await ipMode.load()
      : await this.ask("/internal/tenants/ip-mode", [404]);
    return context?.tenant_id === DEMO_TENANT ? context : null;
  }

  private lookup(host: string): Promise<TenantContext | null> {
    // 400 too: a host the tenants module cannot even parse is unknown, not an outage.
    return this.ask(`/internal/tenants/resolve?host=${encodeURIComponent(host)}`, [404, 400]);
  }

  /**
   * Another event's context by its id, in every status; null for an unknown id. Only for actions
   * that span events (contracts/tenants.md, Another event by its id): a request's own tenant
   * still comes from its hostname. Not cached, so an action sees the event as it is.
   */
  async byId(tenantId: string): Promise<TenantContext | null> {
    if (!isTenantId(tenantId)) return null; // never let an id reshape the path
    const context = await this.ask(`/internal/tenants/tenants/${tenantId}`, [404]);
    if (context !== null && context.tenant_id !== tenantId) {
      throw new TenantsUnavailable("tenants module answered another tenant");
    }
    return context;
  }

  /**
   * The context the tenants module answers on `path`, or null on one of `none` statuses. Past the
   * limit it is unavailable, as an unreachable module is: the call is aborted, and the timer also
   * settles it for a fetch that ignores the abort.
   */
  private async ask(path: string, none: number[]): Promise<TenantContext | null> {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        abort.abort();
        reject(new TenantsUnavailable(`tenants module gave no answer within ${this.timeoutMs} ms`));
      }, this.timeoutMs);
    });
    try {
      return await Promise.race([this.answer(path, none, abort.signal), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async answer(
    path: string,
    none: number[],
    signal: AbortSignal,
  ): Promise<TenantContext | null> {
    let response: Response;
    try {
      response = await this.fetch(`${this.tenantsUrl}${path}`, {
        headers: this.options.service?.headers("tenants") ?? {},
        signal,
      });
    } catch (err) {
      throw new TenantsUnavailable(`tenants module unreachable: ${String(err)}`);
    }
    if (none.includes(response.status)) return null;
    if (!response.ok) throw new TenantsUnavailable(`tenants module answered ${response.status}`);
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new TenantsUnavailable("tenants module answered with something that is not JSON");
    }
    // The id goes into keys, streams and paths: never trust it unchecked.
    const id = (body as { tenant_id?: unknown } | null)?.tenant_id;
    if (typeof id !== "string" || !isTenantId(id)) {
      throw new TenantsUnavailable("tenants module answered without a valid tenant id");
    }
    return body as TenantContext;
  }

  /**
   * Feed every tenants event here: a tenant event drops that tenant, a platform event all. Any
   * tenants event also drops unknown hosts, so a hostname just added resolves at once.
   */
  handleEvent(event: Event): void {
    if (event.source !== "tenants") return;
    if (event.tenant === undefined) {
      this.cache.clear();
      this.events.clear();
      return;
    }
    for (const [host, cached] of this.events) {
      if (cached.event === null || cached.event.id === event.tenant) this.events.delete(host);
    }
    for (const [host, cached] of this.cache) {
      if (cached.context === null || cached.context.tenant_id === event.tenant) {
        this.cache.delete(host);
      }
    }
  }
}
