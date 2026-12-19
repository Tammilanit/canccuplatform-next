/**
 * The test run's people call the real routes as a browser would (#1041): their session cookie, the
 * event's hostname and a client address the event lets crew in from. The tournament's own routes
 * are served by this process (`inject` runs the same route code and hooks as a request through
 * Caddy); matches' are reached as the crew pages reach them, as the person (matches-client.ts).
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { TenantContext } from "@lanstage/kit";
import type { MatchesClient } from "../matches-client.js";

export interface Answer {
  status: number;
  // The routes' own JSON, read by the scenario's steps as they need.
  body: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** A non-JSON answer's bytes (a stored score screen). */
  bytes?: Buffer;
}

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface Actor {
  call(method: Method, path: string, body?: unknown, o?: { raw?: Buffer; type?: string }): Promise<Answer>; // prettier-ignore
}

export interface Stage {
  app: Pick<FastifyInstance, "inject">;
  matches: Pick<MatchesClient, "asCrew">;
  host: string;
  /** A client address inside the event's admin access (forwardedFor). */
  from: string;
}

/**
 * The event's hostname (an IP address on the IP-mode demo stack, which serves the demo event on
 * any address) and an address of its venue, else of Tailscale's (the kit's default).
 */
export function stageOf(ctx: TenantContext, app: Stage["app"], matches: Stage["matches"]): Stage {
  const cidr = ctx.venue?.addresses[0];
  return {
    app,
    matches,
    host: ctx.primary_hostname ?? "127.0.0.1",
    from: addressIn(cidr ?? "100.64.0.0/10"),
  };
}

/**
 * The first host address of a network: `10.0.0.0/24` → `10.0.0.1`, `fd00::/64` → `fd00::1`. A
 * network of one or two addresses (a /32 or /31, an IPv6 /128), as a venue on a single address is
 * kept, has no host part to add: its own address is the one.
 */
export function addressIn(cidr: string): string {
  const [net = "", bits] = cidr.split("/");
  const prefix = bits === undefined ? null : Number(bits);
  if (net.includes(":")) return net.endsWith("::") && prefix !== 128 ? `${net}1` : net;
  if (prefix !== null && prefix >= 31) return net;
  const parts = net.split(".").map(Number);
  if (parts.length !== 4) return net;
  parts[3] = Math.min(254, (parts[3] ?? 0) + 1);
  return parts.join(".");
}

const MATCHES = "/api/matches/runs/";

/** One person: `session` is the `lanstage_session` cookie's value admin's dev sign-in minted. */
export function actorFor(stage: Stage, session: string): Actor {
  const cookie = `lanstage_session=${session}`;
  return {
    async call(method, path, body, o = {}) {
      // A fresh key per write: the run's writes are never replays of an earlier run's.
      const key = method === "GET" ? undefined : randomUUID();
      if (path.startsWith(MATCHES)) {
        const a = await stage.matches.asCrew(
          { host: stage.host, cookie, forwardedFor: stage.from },
          method === "PATCH" ? "PUT" : method,
          path.slice(MATCHES.length),
          body as Record<string, unknown> | undefined,
          key,
        );
        return { status: a.status, body: a.body };
      }
      const res = await stage.app.inject({
        method,
        url: path,
        headers: {
          host: stage.host,
          cookie,
          "x-forwarded-for": stage.from,
          ...(key === undefined ? {} : { "idempotency-key": key }),
          ...(o.raw !== undefined ? { "content-type": o.type ?? "image/png" } : {}),
        },
        ...(o.raw !== undefined
          ? { payload: o.raw }
          : body === undefined
            ? {}
            : { payload: body as Record<string, unknown> }),
      });
      const type = res.headers["content-type"] ?? "";
      if (type.includes("json")) return { status: res.statusCode, body: res.json() };
      return { status: res.statusCode, body: {}, bytes: res.rawPayload };
    },
  };
}

/** A route's answer, or an error naming the route and the code it refused with. */
export function ok(a: Answer, what: string): Answer {
  if (a.status < 400) return a;
  const e = (a.body.error ?? {}) as { code?: string; message?: string };
  throw new RouteRefused(what, a.status, e.code ?? "", e.message ?? "");
}

export class RouteRefused extends Error {
  constructor(
    readonly what: string,
    readonly status: number,
    readonly code: string,
    detail: string,
  ) {
    super(`${what}: ${status} ${code} ${detail}`.trim());
  }
}
