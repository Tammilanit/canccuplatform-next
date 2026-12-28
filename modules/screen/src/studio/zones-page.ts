/**
 * Zones and layouts' read (#1706): the zones and their screens, the event's layouts and which the
 * theme gives, each living zone's shape now, and the Movement card's settings.
 */
import type { Html } from "@lanstage/ui";
import { html } from "@lanstage/ui";
import type { FastifyBaseLogger } from "fastify";
import { readShapes } from "../compose/shape-store.js";
import { heldSettings, readMotion } from "../motion-routes.js";
import { readZones } from "../zones.js";
import { eventLayouts } from "./event-layouts.js";
import type { SeenDevice } from "./help.js";
import { motionCard } from "./motion-view.js";
import type { StudioDeps } from "./routes.js";
import type { ViewContext } from "./views.js";
import { zonesView } from "./zones-list.js";

export async function zonesPage(
  deps: StudioDeps,
  ctx: Parameters<typeof readZones>[1],
  c: ViewContext,
  devices: readonly SeenDevice[],
  log: FastifyBaseLogger,
): Promise<Html> {
  const zones = await readZones(deps, ctx);
  // Admin down with nothing held fails only the card's values: it draws the defaults, and a
  // save from it meets admin's version check.
  const held = await heldSettings(deps.settings).catch((err: unknown) => {
    log.warn({ err }, "reading the screen settings for the Movement card failed");
    return { settings_version: 0, values: {} };
  });
  const motion = await readMotion(deps, ctx.tenant_id, held);
  const { layouts, theme } = await eventLayouts(deps.sources, ctx.tenant_id);
  const shapes = await deps.db.tenant((t) => readShapes(t));
  const list = zonesView(c, { zones, devices, layouts, themeLayouts: theme, shapes });
  return html`${list}${motionCard(c, motion)}`;
}
