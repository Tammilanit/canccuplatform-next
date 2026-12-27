/**
 * Screen follows `admin.settings.changed` on the event's own stream, where admin publishes it
 * (#1606, #1643): a change of Screen's own settings or of the event's language composes the
 * zones again at once, with the values just read; another admin setting does not.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminClient, Bus, ServiceIdentity, withTenant } from "@lanstage/kit";
import { MemoryStreamStore } from "@lanstage/kit/testing";
import { followSettings } from "../src/settings-follow.js";
import type { FollowedSettings } from "../src/settings-follow.js";

const KEY = "k".repeat(32);

class World {
  store = new MemoryStreamStore();
  versions: Record<string, number> = { screen: 1, admin: 1 };
  values: Record<string, Record<string, unknown>> = {
    screen: { heartbeat_seconds: 15 },
    admin: { language: "en" },
  };
  redrawn: string[] = [];
  followed!: FollowedSettings;
  private readonly adminBus = new Bus(this.store, "admin");

  /** Follow, the event's stream already there (as for any event admin has written to). */
  async start(): Promise<void> {
    await withTenant("demo", () =>
      this.adminBus.publish("admin.profile.loaded", {}, { version: 1 }),
    );
    const fetch = (url: string | URL | Request): Promise<Response> => {
      const href = url instanceof Request ? url.url : url.toString();
      const module = new URL(href).pathname.split("/").pop() ?? "";
      return Promise.resolve(
        Response.json({ settings_version: this.versions[module], values: this.values[module] }),
      );
    };
    this.followed = followSettings({
      admin: new AdminClient("http://admin", { fetch }),
      service: new ServiceIdentity({ module: "screen", key: KEY }),
      module: "screen",
      bus: new Bus(this.store, "screen"),
      log: { warn: () => undefined } as never,
      redraw: (tenant) => this.redrawn.push(tenant),
    });
  }

  /** Admin saves a module's settings for the event, as service.py does: on the event's stream. */
  async save(module: string, values: Record<string, unknown>): Promise<void> {
    const keys = Object.keys(values).filter((k) => this.values[module]?.[k] !== values[k]);
    this.values[module] = { ...this.values[module], ...values };
    this.versions[module] = (this.versions[module] ?? 0) + 1;
    await withTenant("demo", () =>
      this.adminBus.publish(
        "admin.settings.changed",
        { module, keys, settings_version: this.versions[module], actor_user_id: "u_x" },
        { version: 1 },
      ),
    );
  }
}

let w: World | undefined;
afterEach(async () => {
  await w?.followed.subscription.close();
  w = undefined;
});

/** A world whose event's settings are held, as after the event's first zone compose. */
async function held(): Promise<World> {
  const world = new World();
  await world.start();
  await withTenant("demo", async () => {
    await world.followed.settings.ensure();
    await world.followed.adminSettings.ensure();
  });
  return world;
}

describe("followSettings", () => {
  it("composes the zones again when Screen's own settings change, with the new values", async () => {
    w = await held();
    await w.save("screen", { heartbeat_seconds: 30 });
    await vi.waitFor(
      () => {
        expect(w?.redrawn).toEqual(["demo"]);
      },
      { timeout: 3000 },
    );
    const now = withTenant("demo", () => w?.followed.settings.get("heartbeat_seconds", 0));
    expect(now).toBe(30);
  });

  it("composes the zones again when the event's language changes, not on another admin key", async () => {
    w = await held();
    await w.save("admin", { timezone: "Europe/Helsinki" });
    await w.save("admin", { language: "fi" });
    await vi.waitFor(
      () => {
        expect(w?.redrawn).toEqual(["demo"]);
      },
      { timeout: 3000 },
    );
    expect(withTenant("demo", () => w?.followed.adminSettings.get("language", "en"))).toBe("fi");
  });
});
