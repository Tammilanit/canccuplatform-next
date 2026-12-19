/**
 * Who a user is to the bus: the Person shape's Discord id comes from the tenants module at emit
 * time (contracts/events.md, People in events), whether they are a member of the event, and the
 * event's series for a clone. As pizza's (modules/pizza/src/people.ts).
 */
import { request as httpRequest } from "node:http";
import type { ServiceIdentity } from "@lanstage/kit";
import type { Members, People, Series } from "./http.js";

const TTL_MS = 5 * 60_000;
const MAX = 5000;

/**
 * `GET /internal/tenants/users/{user_id}`, cached a few minutes. A Discord id the emitter does not
 * know is `null` (E13), so a tenants module that does not answer never stops an order.
 */
export function tenantsPeople(
  tenantsUrl: string,
  service: ServiceIdentity,
  fetchFn: typeof fetch = fetch,
): People {
  const cache = new Map<string, { until: number; id: string | null }>();
  const base = tenantsUrl.replace(/\/+$/, "");
  return async (userId) => {
    const hit = cache.get(userId);
    if (hit !== undefined && hit.until > Date.now()) return { discord_user_id: hit.id };
    let id: string | null = null;
    try {
      const r = await fetchFn(`${base}/internal/tenants/users/${encodeURIComponent(userId)}`, {
        headers: service.headers("tenants"),
        signal: AbortSignal.timeout(2000),
      });
      if (r.ok) {
        const body = (await r.json()) as { discord_user_id?: unknown };
        id = typeof body.discord_user_id === "string" ? body.discord_user_id : null;
      }
    } catch {
      id = null;
    }
    if (cache.size >= MAX) cache.clear();
    cache.set(userId, { until: Date.now() + TTL_MS, id });
    return { discord_user_id: id };
  };
}

/**
 * Until the tenants module serves membership (#150), every signed-in session on the event's
 * hostname counts as a member: sessions are bound to one event (agenda and notify do the same).
 * This is the one place to change when `GET /internal/tenants/tenants/{id}/users/{user}` answers.
 */
export const everySessionIsMember: Members = () => Promise.resolve(true);

/**
 * `GET /api/tenants/current/series` on the event's hostname with the caller's cookie: the series'
 * events and whether the caller runs each. Fetch drops a Host header, so node:http sends it. An
 * answer other than 200 is an empty series: the clone is then refused, never let through.
 */
export function tenantsSeries(tenantsUrl: string): Series {
  const url = `${tenantsUrl.replace(/\/+$/, "")}/api/tenants/current/series`;
  return (host, cookie) =>
    new Promise((resolve) => {
      const req = httpRequest(url, { headers: { host, cookie }, timeout: 5000 }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
              events?: { id?: unknown; name?: unknown; caller_is_admin?: unknown }[];
            };
            if (res.statusCode !== 200) {
              resolve([]);
              return;
            }
            resolve(
              (body.events ?? [])
                .filter((e) => typeof e.id === "string")
                .map((e) => ({
                  id: e.id as string,
                  name: typeof e.name === "string" ? e.name : (e.id as string),
                  caller_is_admin: e.caller_is_admin === true,
                })),
            );
          } catch {
            resolve([]);
          }
        });
      });
      req.on("timeout", () => req.destroy(new Error("timeout")));
      req.on("error", () => {
        resolve([]);
      });
      req.end();
    });
}
