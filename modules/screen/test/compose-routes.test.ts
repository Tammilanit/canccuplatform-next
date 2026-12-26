import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DATABASE_URL, call, code, harness, pairDevice, holdMain } from "./helpers.js";
import type { Harness } from "./helpers.js";

interface Region {
  id: string;
  role: string | null;
  idle: string;
  idle_view: { widget: string; view: Record<string, unknown> } | null;
  widgets: { widget: string; view: Record<string, unknown> }[];
}
interface State {
  state_version: number;
  tenant: { id: string; name: string; status: string; language?: string };
  device: { id: string; mirror: boolean };
  zone: { key: string; epoch: string } | null;
  bundle: { version: string };
  theme: { revision: number };
  layout: { id: string } | null;
  regions: Region[];
  sound: { enabled: boolean; sounded_claims: string[]; play: unknown };
  offline: { marker_after_seconds: number };
  display: { motion: string; drift: boolean; smoothness?: string };
  ticker: { speed: number };
}

const NEXT = {
  id: "it_1",
  title: "Dinner",
  kind: "meal",
  starts_at: "2026-01-01T13:00:00Z",
  ends_at: "2026-01-01T14:00:00Z",
  delay_minutes: 0,
  location: null,
  visibility: "public",
};

describe.skipIf(!DATABASE_URL)("the composed state", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
    await holdMain(h);
  });
  afterAll(async () => {
    await h.close();
  });
  beforeEach(() => {
    h.sources.agenda = { current: [], next: [NEXT] };
    h.sources.event = { name: "Demo Event" };
    h.sources.venue = null;
    h.sources.theme = null;
  });

  const state = async (token: string) =>
    call(h, "GET", "/api/screen/device/state", {
      host: "alpha.test",
      cookies: { lanstage_device: token },
    });
  const assignMain = async (id: string) => {
    await call(h, "GET", "/api/screen/zones", { host: "alpha.test", session: "admin" });
    const res = await call(h, "PUT", `/api/screen/devices/${id}/assignment`, {
      host: "alpha.test",
      session: "admin",
      body: { zone_key: "main" },
    });
    expect(res.statusCode).toBe(200);
  };

  it("refuses a browser without a device", async () => {
    const res = await call(h, "GET", "/api/screen/device/state", { host: "alpha.test" });
    expect(res.statusCode).toBe(401);
    expect(code(res)).toBe("device_unknown");
  });

  it("gives an unassigned device the same shape with no zone", async () => {
    const { id, token } = await pairDevice(h);
    const body = (await state(token)).json<State>();
    expect(body).toMatchObject({
      state_version: 0,
      tenant: { id: "alpha", name: "Demo Event", status: "live" },
      device: { id, mirror: false },
      zone: null,
      bundle: { version: "test" },
      theme: { revision: 0 },
      layout: null,
      regions: [],
      offline: { marker_after_seconds: 10 },
    });
  });

  it("names the event's language in the state, English by default (#1606)", async () => {
    const { token } = await pairDevice(h);
    expect((await state(token)).json<State>().tenant.language).toBe("en");
    h.adminSettings.alpha = { language: "fi" };
    expect((await state(token)).json<State>().tenant.language).toBe("fi");
    h.adminSettings.alpha = {};
  });

  it("composes the main zone: pulse, and an idle hero counting down to the next item", async () => {
    const { id, token } = await pairDevice(h, "alpha.test", "Hall");
    await assignMain(id);
    const body = (await state(token)).json<State>();
    expect(body.zone?.key).toBe("main");
    expect(body.zone?.epoch).toEqual(expect.any(String));
    expect(body.layout?.id).toBe("pulse");
    const hero = body.regions.find((r) => r.id === "hero");
    expect(hero?.idle).toBe("next");
    expect(hero?.idle_view).toMatchObject({ widget: "countdown", view: { label: "Dinner" } });
    expect(body.regions.map((r) => r.id)).toContain("_full");
    expect(body.sound).toEqual({ enabled: false, sounded_claims: [], play: null });
    expect(h.sources.hosts.at(-1)).toBe("alpha.test");
    // Module reads by the event's id (theme, now and next, venue info): the info-page mode cannot
    // refuse them, as it does a guest.
    expect(h.sources.tenants.slice(-3)).toEqual(["alpha", "alpha", "alpha"]);
  });

  it("moves `state_version` only when what the screen draws changes", async () => {
    const { id, token } = await pairDevice(h, "alpha.test", "Bar");
    await assignMain(id);
    const first = (await state(token)).json<State>().state_version;
    h.clock.now += 60_000;
    expect((await state(token)).json<State>().state_version).toBe(first);
    h.sources.agenda = { current: [], next: [{ ...NEXT, title: "Dinner, moved" }] };
    expect((await state(token)).json<State>().state_version).toBe(first + 1);
  });

  it("draws the portrait built-in for a device that reports a portrait viewport", async () => {
    const { id, token } = await pairDevice(h, "alpha.test", "Door");
    await assignMain(id);
    await call(h, "POST", "/api/screen/device/heartbeat", {
      host: "alpha.test",
      cookies: { lanstage_device: token },
      body: {
        state_version: 0,
        bundle_version: "test",
        theme_revision: 0,
        viewport: { width: 1080, height: 1920 },
      },
    });
    expect((await state(token)).json<State>().layout?.id).toBe("pulse_portrait");
  });

  it("says how the screens move: lively by default, calm in quiet hours, drift from the setting", async () => {
    const { id, token } = await pairDevice(h, "alpha.test", "Stage");
    await assignMain(id);
    expect((await state(token)).json<State>().display).toMatchObject({
      motion_level: "lively",
      motion: "moderate",
      drift: false,
    });
    h.sources.theme = {
      revision: 4,
      tokens: { motion: "moderate" },
      tokens_css_url: "/theming/a/t.css",
      css_url: null,
      logo_url: null,
      layouts: [],
      templates: [],
    };
    const quiet = { ...NEXT, id: "q1", kind: "quiet_hours", starts_at: "2026-01-01T11:00:00Z" };
    h.sources.agenda = { current: [quiet], next: [NEXT] };
    h.settings.alpha = { ...h.settings.alpha, burn_in_drift: true };
    const before = (await state(token)).json<State>();
    expect(before.display).toMatchObject({ motion_level: "calm", motion: "calm", drift: true });
    // The setting alone changes nothing else, so only the fingerprint can move the version.
    h.settings.alpha = { ...h.settings.alpha, burn_in_drift: false };
    const after = (await state(token)).json<State>();
    expect(after.display).toMatchObject({ motion_level: "calm", motion: "calm", drift: false });
    expect(after.state_version).toBe(before.state_version + 1);
    h.settings.alpha = {};
  });

  it("sends the event's ticker speed, and a new speed is a new version", async () => {
    const { id, token } = await pairDevice(h, "alpha.test", "Ticker");
    await assignMain(id);
    const before = (await state(token)).json<State>();
    expect(before.ticker.speed).toBe(120);
    h.settings.alpha = { ...h.settings.alpha, ticker_speed: "fast" };
    const after = (await state(token)).json<State>();
    expect(after.ticker.speed).toBe(180);
    expect(after.state_version).toBe(before.state_version + 1);
    h.settings.alpha = {};
  });

  it("keeps a screen drawing when every source is down", async () => {
    const { id, token } = await pairDevice(h, "alpha.test", "Lobby");
    await assignMain(id);
    h.sources.agenda = null;
    h.sources.event = null;
    const body = (await state(token)).json<State>();
    const rail = body.regions.find((r) => r.id === "rail");
    // The agenda's widgets say they are stale; the milestone card (#919) has nothing to cheer.
    // The rail is a pool box (#923): its entries are found by type, not by place.
    const agenda = rail?.widgets.filter((w) => ["agenda_now", "countdown"].includes(w.widget));
    const card = rail?.widgets.find((w) => w.widget === "milestone");
    // Its own picks of before (agenda_now, countdown and tonight's highlight) are all in its pool.
    expect(agenda).toHaveLength(3);
    expect(agenda?.every((w) => w.view.empty === true && w.view.stale === true)).toBe(true);
    expect(card).toMatchObject({ widget: "milestone", view: { empty: true } });
    expect(body.regions.find((r) => r.id === "hero")?.idle_view).toBeNull();
  });

  describe("the hub's view", () => {
    it("shows the hub only the listed widget types", async () => {
      h.sources.venue = {
        wifi: [{ ssid: "Guests", password: "welcome", note: null, visibility: "public" }],
        floor_plan: null,
      };
      const res = await call(h, "GET", "/api/screen/now?zone=main", { host: "alpha.test" });
      expect(res.statusCode).toBe(200);
      const body = res.json<{ zone: { key: string }; regions: Region[] }>();
      expect(body.zone.key).toBe("main");
      const types = body.regions.flatMap((r) => r.widgets.map((w) => w.widget));
      expect(types).toContain("agenda_now");
      expect(types).toContain("clock");
      for (const hidden of ["venue_info", "playlist", "photo", "checkin_qr", "qr", "embed"]) {
        expect(types).not.toContain(hidden);
      }
    });

    // #1557 (D5 A): Now without a place reads the event's first zone, by key.
    it("reads the event's first zone without a key", async () => {
      const res = await call(h, "GET", "/api/screen/now", { host: "alpha.test" });
      expect(res.statusCode).toBe(200);
      expect(res.json<{ zone: { key: string } }>().zone.key).toBe("main");
    });

    it("answers 400 for a bad key and 404 for a zone the event does not have", async () => {
      expect(
        (await call(h, "GET", "/api/screen/now?zone=Bad!", { host: "alpha.test" })).statusCode,
      ).toBe(400);
      const missing = await call(h, "GET", "/api/screen/now?zone=nowhere", { host: "alpha.test" });
      expect(missing.statusCode).toBe(404);
    });
  });
});

describe.skipIf(!DATABASE_URL)("the composed state after review", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
    await holdMain(h);
    h.sources.agenda = { current: [], next: [NEXT] };
    h.sources.event = { name: "Demo Event" };
  });
  afterAll(async () => {
    await h.close();
  });

  const host = "alpha.test";
  const version = async (token: string) =>
    (
      await call(h, "GET", "/api/screen/device/state", {
        host,
        cookies: { lanstage_device: token },
      })
    ).json<State>().state_version;
  const placeIn = async (id: string) => {
    await call(h, "GET", "/api/screen/zones", { host, session: "admin" });
    await call(h, "PUT", `/api/screen/devices/${id}/assignment`, {
      host,
      session: "admin",
      body: { zone_key: "main" },
    });
  };

  it("keeps one version for a landscape and a portrait screen of one zone", async () => {
    const wide = await pairDevice(h, host, "Wide");
    const tall = await pairDevice(h, host, "Tall");
    await placeIn(wide.id);
    await placeIn(tall.id);
    await call(h, "POST", "/api/screen/device/heartbeat", {
      host,
      cookies: { lanstage_device: tall.token },
      body: {
        state_version: 0,
        bundle_version: "test",
        theme_revision: 0,
        viewport: { width: 1080, height: 1920 },
      },
    });
    const first = await version(wide.token);
    expect(await version(tall.token)).toBe(first);
    expect(await version(wide.token)).toBe(first);
    expect(await version(tall.token)).toBe(first);
  });

  it("moves the version when the zone's sound device changes", async () => {
    const screen = await pairDevice(h, host, "Sound");
    await placeIn(screen.id);
    const before = await version(screen.token);
    const zone = (await call(h, "GET", "/api/screen/zones/main", { host, session: "admin" })).json<{
      name: string;
      layout_id: string | null;
      regions: Record<string, unknown>;
      revision: number;
    }>();
    const saved = await call(h, "PUT", "/api/screen/zones/main", {
      host,
      session: "admin",
      body: {
        key: "main",
        name: zone.name,
        layout_id: zone.layout_id,
        regions: zone.regions,
        sound: { enabled: true, device_id: screen.id },
        revision: zone.revision,
      },
    });
    expect(saved.statusCode).toBe(200);
    expect(await version(screen.token)).toBe(before + 1);
  });

  it("sends the zone's ticker pace and smoothness, and moves the version with each (#922)", async () => {
    const screen = await pairDevice(h, host, "Smooth");
    await placeIn(screen.id);
    const read = async () =>
      (
        await call(h, "GET", "/api/screen/device/state", {
          host,
          cookies: { lanstage_device: screen.token },
        })
      ).json<State>();
    const before = await read();
    expect(before.ticker.speed).toBe(120);
    expect(before.display.smoothness).toBe("smooth");
    const zone = (await call(h, "GET", "/api/screen/zones/main", { host, session: "admin" })).json<
      Record<string, unknown>
    >();
    const saved = await call(h, "PUT", "/api/screen/zones/main", {
      host,
      session: "admin",
      body: { ...zone, ticker_speed: "slow", smoothness: "very_smooth" },
    });
    expect(saved.statusCode).toBe(200);
    const after = await read();
    expect(after.ticker.speed).toBe(80);
    expect(after.display.smoothness).toBe("very_smooth");
    expect(after.state_version).toBe(before.state_version + 1);
    const back = (await call(h, "GET", "/api/screen/zones/main", { host, session: "admin" })).json<
      Record<string, unknown>
    >();
    await call(h, "PUT", "/api/screen/zones/main", {
      host,
      session: "admin",
      body: { ...back, ticker_speed: null, smoothness: "smooth" },
    });
  });

  it("draws `header` and `hub_qr` as the zone sets them, and moves the version with each", async () => {
    const screen = await pairDevice(h, host, "Options");
    await placeIn(screen.id);
    const read = async () =>
      (
        await call(h, "GET", "/api/screen/device/state", {
          host,
          cookies: { lanstage_device: screen.token },
        })
      ).json<State>();
    const ids = (s: State) => s.regions.map((r) => r.id);
    // The event's own main zone takes turns (#787 D14): the fixed card is a zone's `always`.
    const rotates = await read();
    expect(ids(rotates)).not.toContain("venue_rail-2");
    expect(rotates.layout).toMatchObject({ id: "pulse" });
    const save = async (options: Record<string, string>) => {
      const zone = (
        await call(h, "GET", "/api/screen/zones/main", { host, session: "admin" })
      ).json<Record<string, unknown>>();
      const res = await call(h, "PUT", "/api/screen/zones/main", {
        host,
        session: "admin",
        body: { ...zone, ...options },
      });
      expect(res.statusCode).toBe(200);
    };
    await save({ hub_qr: "always" });
    const first = await read();
    expect(ids(first)).toEqual(expect.arrayContaining(["header-2", "venue_rail-2"]));
    await save({ header: "shared" });
    const shared = await read();
    expect(shared.state_version).toBe(first.state_version + 1);
    expect(ids(shared)).not.toContain("header-2");
    expect(ids(shared)).toContain("venue_rail-2");
    await save({ header: "shared", hub_qr: "rotate" });
    const rotating = await read();
    expect(rotating.state_version).toBe(first.state_version + 2);
    expect(ids(rotating)).not.toContain("venue_rail-2");
    expect(
      rotating.regions.find((r) => r.id === "venue_rail")?.widgets.map((w) => w.widget),
    ).toEqual(["qr", "venue_info", "food_status"]);
  });

  it("serves a public event's hub when admin is down for a signed-in viewer", async () => {
    const res = await call(h, "GET", "/api/screen/now?zone=main", { host, session: "admin-down" });
    expect(res.statusCode).toBe(200);
  });
});
