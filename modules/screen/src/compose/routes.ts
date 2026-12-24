/** `GET /api/screen/device/state` and `GET /api/screen/now` (contracts/screen.md, Composed state). */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { InfoPagesClosed, NotSignedIn, checkInfoAccess, sessionIdFromCookie } from "@lanstage/kit";
import type { RightsChecker } from "@lanstage/kit";
import { requireDevice } from "../device-access.js";
import { notFound, tenantOf } from "../http.js";
import { zoneKey } from "../zone-input.js";
import { placeDevice } from "../push/device-state.js";
import { nowView } from "./now-view.js";
import type { ComposeDeps } from "./state.js";

export interface ComposeRouteDeps extends ComposeDeps {
  rights: RightsChecker;
}

// The other modules resolve the event from the same hostname the screen or phone used.
const hostOf = (request: FastifyRequest): string => request.headers.host ?? "";

/**
 * The info-page mode, guests first, as theming reads it: a public event's hub never waits on
 * admin. Any valid session counts as a member until the tenants membership lookup lands (#150).
 */
async function hubReader(request: FastifyRequest, rights: RightsChecker): Promise<boolean> {
  const ctx = tenantOf(request);
  const hasCookie = sessionIdFromCookie(request.headers.cookie) !== undefined;
  const signedIn = async (): Promise<boolean> => {
    try {
      const session = await rights.session(request.headers.cookie);
      return session.expiresAt.getTime() > Date.now();
    } catch (err) {
      if (err instanceof NotSignedIn) return false;
      throw err;
    }
  };
  try {
    checkInfoAccess(ctx, { clientIp: request.ip, viewer: "guest" });
  } catch (err) {
    // Guests are kept out: only a signed-in member reads on, and the closed answer stands for
    // everyone else.
    if (!(err instanceof InfoPagesClosed) || !hasCookie || !(await signedIn())) throw err;
    checkInfoAccess(ctx, { clientIp: request.ip, viewer: "member" });
    return true;
  }
  // Membership only decides `now_playing` names here, so a lookup that fails (admin down) reads
  // as "not a member" and the public hub never waits on admin.
  return hasCookie ? await signedIn().catch(() => false) : false;
}

export function composeRoutes(app: FastifyInstance, deps: ComposeRouteDeps): void {
  app.get(
    "/api/screen/device/state",
    { preHandler: requireDevice(deps.db, { now: () => new Date((deps.now ?? Date.now)()) }) },
    async (request) => {
      // requireDevice sets it or answers 401; null here would be a wiring bug.
      if (request.device === null) throw notFound();
      return (await placeDevice(deps, tenantOf(request), hostOf(request), request.device)).state;
    },
  );

  app.get<{ Querystring: { zone?: string } }>("/api/screen/now", async (request) => {
    const member = await hubReader(request, deps.rights);
    // Without a place, the event's first zone by key (#1557, D5 A: Now's place otherwise).
    const key =
      request.query.zone === undefined
        ? await deps.db.tenant(async (c) => {
            const { rows } = await c.query(`SELECT key FROM screen_zones ORDER BY key LIMIT 1`);
            return (rows[0] as { key: string } | undefined)?.key;
          })
        : zoneKey(request.query.zone, "zone");
    if (key === undefined) throw notFound();
    const view = await nowView(deps, tenantOf(request), hostOf(request), key, member);
    if (view === null) throw notFound();
    return view;
  });
}
