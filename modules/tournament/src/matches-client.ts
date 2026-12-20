/**
 * The session's run in matches (contracts/matches.md): the owner's internal API with the kit's
 * service identity, and the crew's API as the person pressing a crew page button. Every write
 * carries an idempotency key, so a retried write never makes a second run or a second press.
 */
import { request as httpRequest } from "node:http";
import { KitError } from "@lanstage/kit";
import type { ServiceIdentity } from "@lanstage/kit";
import { matchesUnavailable } from "./errors.js";
import type { Person, RunView } from "./types.js";

/** The person behind a crew page's press: matches checks their rights from their cookie. */
export interface AsPerson {
  host: string;
  cookie: string;
  /** The browser's address as Caddy gave it, so matches applies the event's admin access. */
  forwardedFor: string | undefined;
}

export interface CrewAnswer {
  status: number;
  body: Record<string, unknown>;
}

export interface MatchesClient {
  create(tenant: string, body: Record<string, unknown>, key: string): Promise<RunView>;
  change(tenant: string, run: string, body: Record<string, unknown>, key: string): Promise<RunView>;
  entrants(tenant: string, run: string, people: Person[], key: string): Promise<RunView>;
  lobby(tenant: string, run: string, key: string): Promise<RunView>;
  cancel(tenant: string, run: string, reason: string | null, key: string): Promise<RunView>;
  run(tenant: string, run: string): Promise<RunView>;
  preview(tenant: string, run: string, teamSizes: number[]): Promise<Record<string, unknown>>;
  /** A crew button: `path` under `/api/matches/runs/`, sent as the person. */
  asCrew(
    who: AsPerson,
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body: Record<string, unknown> | undefined,
    key: string | undefined,
  ): Promise<CrewAnswer>;
}

/** A crew call's answer, or matches' refusal in its own words and code for the page to show. */
export function crewOk(a: CrewAnswer): CrewAnswer {
  if (a.status < 400) return a;
  const e = (a.body.error ?? {}) as { code?: string; message?: string };
  throw new KitError(e.message ?? "matches refused it.", {
    status: a.status >= 500 ? 502 : a.status,
    code: e.code ?? "matches_unavailable",
  });
}

const TIMEOUT_MS = 5000;

export function httpMatches(
  baseUrl: string,
  service: ServiceIdentity,
  fetchFn: typeof fetch = fetch,
): MatchesClient {
  const base = baseUrl.replace(/\/+$/, "");
  const owner = async (
    tenant: string,
    method: string,
    path: string,
    body?: unknown,
    key?: string,
  ): Promise<Record<string, unknown>> => {
    const sep = path.includes("?") ? "&" : "?";
    let res: Response;
    try {
      res = await fetchFn(
        `${base}/internal/matches/runs${path}${sep}tenant_id=${encodeURIComponent(tenant)}`,
        {
          method,
          headers: {
            ...service.headers("matches"),
            ...(body === undefined ? {} : { "content-type": "application/json" }),
            ...(key === undefined ? {} : { "idempotency-key": key }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
    } catch (err) {
      throw matchesUnavailable(err instanceof Error ? err.message : "no answer");
    }
    const answer = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok) return answer;
    const e = (answer.error ?? {}) as { code?: string; message?: string };
    // A rule of the run (locked, cancelled) is the caller's to see; anything else is ours.
    if (res.status === 409 && typeof e.code === "string")
      throw new KitError(e.message ?? e.code, { status: 409, code: e.code });
    throw matchesUnavailable(`${res.status} ${e.code ?? ""}`.trim());
  };
  const runOf = (a: Record<string, unknown>) => a.run as RunView;
  return {
    create: async (tenant, body, key) => runOf(await owner(tenant, "POST", "", body, key)),
    change: async (tenant, run, body, key) =>
      runOf(await owner(tenant, "PATCH", `/${encodeURIComponent(run)}`, body, key)),
    entrants: async (tenant, run, people, key) =>
      runOf(
        await owner(
          tenant,
          "PUT",
          `/${encodeURIComponent(run)}/entrants`,
          { entrants: people },
          key,
        ),
      ),
    lobby: async (tenant, run, key) =>
      runOf(await owner(tenant, "POST", `/${encodeURIComponent(run)}/lobby`, {}, key)),
    cancel: async (tenant, run, reason, key) =>
      runOf(await owner(tenant, "POST", `/${encodeURIComponent(run)}/cancel`, { reason }, key)),
    run: async (tenant, run) => runOf(await owner(tenant, "GET", `/${encodeURIComponent(run)}`)),
    preview: (tenant, run, sizes) =>
      owner(tenant, "GET", `/${encodeURIComponent(run)}/preview?team_sizes=${sizes.join(",")}`),
    asCrew: (who, method, path, body, key) =>
      sendAs(
        `${base}/api/matches/runs/${path}`,
        method,
        {
          host: who.host,
          cookie: who.cookie,
          ...(who.forwardedFor === undefined ? {} : { "x-forwarded-for": who.forwardedFor }),
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...(key === undefined ? {} : { "idempotency-key": key }),
        },
        body === undefined ? undefined : JSON.stringify(body),
      ),
  };
}

/**
 * A request on an event's hostname: fetch drops a Host header, so node:http sends it (as the
 * kit's TenantResolver does for `GET /api/tenants/current`).
 */
function sendAs(
  url: string,
  method: string,
  headers: Record<string, string>,
  payload: string | undefined,
): Promise<CrewAnswer> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, { method, headers, timeout: TIMEOUT_MS }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        let body: Record<string, unknown>;
        try {
          body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
        } catch {
          body = {};
        }
        resolve({ status: res.statusCode ?? 502, body });
      });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (err) => {
      reject(matchesUnavailable(err.message));
    });
    req.end(payload);
  });
}
