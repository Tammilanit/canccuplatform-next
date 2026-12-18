/**
 * The sessions' game links and notes for one person (#1267): each catalogue game once, read with
 * the person's own cookie, and only for a signed-in member of the event; a guest or anyone else
 * gets none, so not even a request on their behalf reaches the games module.
 */
import type { FastifyRequest } from "fastify";
import type { GameLinks } from "../games.js";
import { tenantOf } from "../http.js";
import type { AppDeps } from "../http.js";

export async function gameLinksOf(
  deps: AppDeps,
  request: FastifyRequest,
  userId: string | null,
  gameIds: (string | null)[],
): Promise<Map<string, GameLinks>> {
  const out = new Map<string, GameLinks>();
  if (userId === null || !(await deps.members(tenantOf(request).tenant_id, userId))) return out;
  const ids = [...new Set(gameIds.filter((id): id is string => id !== null))];
  const host = request.headers.host ?? "";
  const cookie = request.headers.cookie ?? "";
  const found = await Promise.all(ids.map((id) => deps.games.links(host, cookie, id)));
  ids.forEach((id, i) => {
    const l = found[i];
    if (l !== null && l !== undefined) out.set(id, l);
  });
  return out;
}
