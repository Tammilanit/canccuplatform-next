/** A fake of admin's settings API, as the Food settings page calls it as the person. */
import type { AppDeps } from "../src/http.js";

/** Admin's settings API for the Food settings page: one event's pizza settings, versioned. */
export interface AdminSettings {
  values: Record<string, unknown>;
  version: number;
  writes: { host: string; values: Record<string, unknown> }[];
  /** Admin's status for a read instead of the settings, e.g. 404 or 503. */
  readStatus?: number;
  /** The event's alert webhook, as admin's `GET /api/admin/alerts/webhook` answers it (#1303). */
  alertWebhook?: { set: boolean; last4: string | null };
}

/** Admin's server rule (#746, contracts/admin.md, Settings), written out here and not taken from
 * the kit: the Food tab draws its form by the kit's rule, so a kit that drifted from admin's check
 * must fail these tests, not move with them (#1538). */
function adminAllows(method: string, rights: string[]): boolean {
  const write = rights.includes("admin.settings.write") || rights.includes("pizza.settings.write");
  if (method !== "GET") return write;
  return (
    write || rights.includes("admin.settings.read") || rights.some((r) => r.startsWith("pizza."))
  );
}

export function fakeAdminSettings(
  store: AdminSettings,
  rightsOf: (session: string) => string[],
): AppDeps["admin"] {
  return {
    request: (method, path, o = {}) => {
      const id = (o.headers?.cookie ?? "").replace("lanstage_session=", "");
      const rights = rightsOf(id);
      const status = (code: number, body: unknown) => Promise.resolve({ status: code, body });
      if (path === "/api/admin/alerts/webhook" && method === "GET")
        return !rights.includes("admin.health.read")
          ? status(403, { error: { code: "missing_right", message: "needs a right" } })
          : store.alertWebhook === undefined
            ? status(503, { error: { code: "unavailable", message: "down" } })
            : status(200, store.alertWebhook);
      if (path !== "/api/admin/settings/pizza") return status(404, {});
      if (!adminAllows(method, rights))
        return status(403, { error: { code: "missing_right", message: "needs a right" } });
      if (method === "GET" && store.readStatus !== undefined)
        return status(store.readStatus, { error: { code: "not_found", message: "no" } });
      if (method === "PUT") {
        const b = o.json as { settings_version: number; values: Record<string, unknown> };
        if (b.settings_version !== store.version)
          return status(409, { error: { code: "version_conflict", message: "stale" } });
        store.values = b.values;
        store.version += 1;
        store.writes.push({ host: o.headers?.host ?? "", values: b.values });
      }
      return status(200, {
        module: "pizza",
        values: store.values,
        settings_version: store.version,
        groups: [],
      });
    },
  };
}
