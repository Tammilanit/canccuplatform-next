/**
 * The Moments pages while Moments is off for the event (contracts/moments.md, Feature flags; #745):
 * every page says it is not at this event, but the emergency page and its two actions stay open, so
 * an emergency still reaches the screens. Its look loads either way.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { emptyState, html, notice } from "@lanstage/ui";
import { EMERGENCY, tenantOf } from "./http.js";
import type { AppDeps } from "./http.js";
import { PREFIX, page, pageNeeds } from "./page-kit.js";
import { runningMoments, titleOf } from "./store.js";
import { momentsOn } from "./switch.js";
import { loadTimes } from "./times.js";
import { emergencyBox } from "./views.js";

/** The paths that stay open while Moments is off: the emergency's page and its two actions. */
const OPEN = new Set(["/emergency", "/emergency/end"]);

/** Where an emergency action leads back to: On air, or the emergency page while Moments is off. */
export const emergencyHome = (request: FastifyRequest): string =>
  momentsOn(tenantOf(request)) ? "on-air" : "emergency";

export function switchPages(pages: FastifyInstance, deps: AppDeps): void {
  pages.addHook("onRequest", async (request, reply) => {
    const path = request.url.split("?")[0] ?? "";
    if (momentsOn(tenantOf(request)) || OPEN.has(path) || path.startsWith("/static/")) return;
    // Signed out or not, the answer is the same; who may start an emergency is shown the way to it.
    const session = await deps.rights.session(request.headers.cookie).catch(() => null);
    if (session !== null) request.session = session;
    const action = session?.rights.has(EMERGENCY)
      ? html`<a class="lanstage-button lanstage-button--danger" href="${PREFIX}emergency"
          >Emergency page</a
        >`
      : undefined;
    return page(request, reply, deps, {
      title: "Moments is not at this event",
      description: "The organisers have switched Moments off for this event.",
      status: 404,
      body: emptyState({
        icon: "megaphone",
        title: "Moments is not at this event",
        text: "Its rules, announcements and stories are kept for when it is on again. An emergency still reaches the screens.",
        ...(action === undefined ? {} : { action }),
      }),
    });
  });

  pages.get<{ Querystring: { done?: string; error?: string } }>(
    "/emergency",
    { preHandler: pageNeeds(deps, EMERGENCY) },
    async (request, reply) => {
      const [running, allClearSeconds] = await deps.db.tenant(
        async (c) =>
          [
            (await runningMoments(c, "class = 'emergency'"))[0],
            (await loadTimes(c)).all_clear_seconds,
          ] as const,
      );
      const { done, error } = request.query;
      return page(request, reply, deps, {
        title: "Emergency",
        description: "Every zone, full screen, until you end it. It works while Moments is off.",
        body: html`${
          error
            ? notice({ kind: "down", title: "Not done", text: error })
            : done
              ? notice({ kind: "ok", title: done })
              : ""
        }${emergencyBox(
          running === undefined ? undefined : { title: titleOf(running) },
          allClearSeconds,
        )}`,
      });
    },
  );
}
