/**
 * Screen's own settings and admin's (the event's language, contracts/admin.md, #394) as the
 * screens follow them: `admin.settings.changed` composes the zones again at once, with the values
 * just read (contracts/screen.md), not at the next zone refresh (#1606, #1643).
 */
import { SettingsClient, requireTenant } from "@lanstage/kit";
import type {
  AdminClient,
  Bus,
  Event,
  Logger,
  ServiceIdentity,
  TenantSubscription,
} from "@lanstage/kit";

export interface FollowedSettings {
  settings: SettingsClient;
  adminSettings: SettingsClient;
  subscription: TenantSubscription;
}

export interface FollowDeps {
  admin: AdminClient;
  service: ServiceIdentity;
  module: string;
  /** A bus on a connection of its own: a subscription blocks in XREAD. */
  bus: Bus;
  log: Pick<Logger, "warn">;
  /** Compose the event's zones again; runs in the changed event's tenant scope. */
  redraw: (tenant: string) => void;
}

export function followSettings(deps: FollowDeps): FollowedSettings {
  const { admin, service, log, redraw } = deps;
  const settings = new SettingsClient(admin, deps.module, {
    service,
    onChange: () => {
      redraw(requireTenant());
    },
  });
  // The one other module's settings Screen reads: Studio's pages follow its language, and so do
  // the screens, whose zones are composed again in the new language at once.
  const adminSettings = new SettingsClient(admin, "admin", {
    service,
    onChange: (keys) => {
      if (keys.length === 0 || keys.includes("language")) redraw(requireTenant());
    },
  });
  // Admin publishes every settings change on the event's own stream (service.py), never on its
  // platform stream: both clients are fed from here.
  const subscription = deps.bus.subscribeTenants(["admin"], async (event: Event) => {
    await settings.handleEvent(event).catch((err: unknown) => {
      log.warn({ err }, "re-reading the screen settings failed");
    });
    await adminSettings.handleEvent(event).catch((err: unknown) => {
      log.warn({ err }, "re-reading the event's language failed");
    });
  });
  return { settings, adminSettings, subscription };
}
