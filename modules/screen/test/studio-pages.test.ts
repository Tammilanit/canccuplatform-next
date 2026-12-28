/**
 * The Screen studio's pages (#189): sign-in and rights per page and per action, the home by the
 * event's state, the pair dialog, the zone editor, the ticker and the page's headers.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { menuFor } from "@lanstage/ui";
import {
  DATABASE_URL,
  SESSIONS,
  TENANTS,
  call,
  context,
  harness,
  pairDevice,
  holdMain,
} from "./helpers.js";
import type { Harness } from "./helpers.js";

describe.skipIf(!DATABASE_URL)("studio pages", () => {
  let h: Harness;
  beforeAll(async () => {
    SESSIONS.zoner = ["screen.zones.write"];
    SESSIONS.viewer = ["screen.devices.read"];
    h = await harness();
    await holdMain(h);
  });
  afterAll(async () => {
    Reflect.deleteProperty(SESSIONS, "zoner");
    Reflect.deleteProperty(SESSIONS, "viewer");
    await h.close();
  });

  const page = (url: string, session?: string, host = "alpha.test") =>
    call(h, "GET", url, { host, ...(session ? { session } : {}) });

  it("sends a signed-out browser to sign in, back to the page it asked for", async () => {
    const res = await page("/admin/screen/zones");
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe("/admin/sign-in?next=%2Fadmin%2Fscreen%2Fzones");
  });

  it("sends a signed-out Devices to sign in from the browser, which keeps a scanned code", async () => {
    // The kiosk's QR carries the code in the fragment, which never reaches a server: the page's
    // script keeps it for after sign-in (static/studio-signin.js).
    const res = await page("/admin/screen/devices?x=1");
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(res.body).toContain('<script src="/admin/screen/static/studio-signin.js"></script>');
    const next = "/admin/sign-in?next=%2Fadmin%2Fscreen%2Fdevices%3Fx%3D1";
    expect(res.body).toContain(`href="${next}" data-sign-in`);
    expect(res.body).toContain(`<noscript><meta http-equiv="refresh" content="0;url=${next}"`);
    const js = await page("/admin/screen/static/studio-signin.js");
    expect(js.statusCode).toBe(200);
  });

  it("refuses a page without its right in words, without the right's id", async () => {
    const res = await page("/admin/screen/zones", "crew");
    expect(res.statusCode).toBe(403);
    expect(res.body).toContain("the Screen studio");
    expect(res.body).not.toContain("screen.zones.write");
  });

  it("sends someone without any role to admin's No role yet, not No access", async () => {
    for (const path of ["/admin/screen/", "/admin/screen/zones"]) {
      const res = await page(path, "nobody");
      expect(res.statusCode, path).toBe(303);
      expect(res.headers.location, path).toBe("/admin/sign-in");
    }
  });

  it("opens on Live while the event runs and on Zones before it, or the first tab one has", async () => {
    expect((await page("/admin/screen/", "admin")).headers.location).toBe("/admin/screen/live");
    expect((await page("/admin/screen/", "admin", "eta.test")).headers.location).toBe(
      "/admin/screen/zones",
    );
    expect((await page("/admin/screen/", "ticker")).headers.location).toBe("/admin/screen/ticker");
    expect((await page("/admin/screen/", "crew", "eta.test")).headers.location).toBe(
      "/admin/screen/live",
    );
  });

  // #611: the shared menu's Screen studio item must never lead to "no access".
  it("opens a tab for every right that shows Screen studio in the menu", async () => {
    const item = menuFor(new Set(["screen.devices.read"]))
      .flatMap((g) => g.items)
      .find((i) => i.id === "screen");
    expect(item?.rights.length).toBeGreaterThan(0);
    for (const right of item?.rights ?? []) {
      // A session of its own per right: the rights checker caches a session's answer.
      const session = `only-${right}`;
      SESSIONS[session] = [right];
      const home = await page("/admin/screen/", session);
      expect(home.statusCode, right).toBe(303);
      const tab = await page(home.headers.location as string, session);
      expect(tab.statusCode, `${right} → ${String(home.headers.location)}`).toBe(200);
      Reflect.deleteProperty(SESSIONS, session);
    }
  });

  it("shows each tab only to holders of its right", async () => {
    const tabs = (body: string) =>
      [...body.matchAll(/<nav class="lanstage-tabs"[^>]*>(.*?)<\/nav>/g)][0]?.[1] ?? "";
    const all = tabs((await page("/admin/screen/live", "admin")).body);
    expect(all).toContain(">Zones and layouts<");
    expect(all).toContain(">Ticker<");
    const crew = tabs((await page("/admin/screen/live", "crew")).body);
    expect(crew).toContain(">Devices<");
    expect(crew).not.toContain(">Zones and layouts<");
    expect(crew).not.toContain(">Ticker<");
    expect(crew).not.toContain(">Moments<");
    const moments = tabs((await page("/admin/screen/live", "moments")).body);
    expect(moments).toContain('href="/moments/">Moments<');
    // Scenes is Moments' page too, in the Screen studio's own place for it (sheet 12).
    expect(moments).toContain('href="/moments/scenes">Scenes<');
    expect(crew).not.toContain(">Scenes<");
  });

  it("draws Live with every zone as a live view that opens full size", async () => {
    const res = await page("/admin/screen/live", "admin");
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('data-src="/screen/zones/main"');
    expect(res.body).toContain('href="/screen/zones/main"');
    // Pairing looks as it does on Devices, where it is the main action.
    expect(res.body).toContain(
      '<a class="lanstage-button lanstage-button--primary" href="/admin/screen/devices#pair=">',
    );
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(res.headers["content-security-policy"]).toContain("frame-src 'self'");
  });

  it("lists devices with health and actions only for those who may act", async () => {
    const { id } = await pairDevice(h, "alpha.test", "Hall left");
    const admin = (await page("/admin/screen/devices", "admin")).body;
    expect(admin).toContain("Hall left");
    expect(admin).toContain(`/api/screen/devices/${id}/commands`);
    expect(admin).toContain('id="lanstage-studio-pair"');
    expect(admin).toContain("Clear open codes");
    // Never seen by a heartbeat: not online, and no live view of nothing.
    expect(admin).toContain("Not seen yet");
    expect(admin).toMatch(/\b1 screen · 0 online · 1 offline/);
    expect(admin).toContain(">Assign");
    expect(admin).toContain(">Recent<");
    expect(admin).toContain("Hall left paired");
    const viewer = (await page("/admin/screen/devices", "viewer")).body;
    expect(viewer).toContain("Hall left");
    expect(viewer).not.toContain("/commands");
    expect(viewer).not.toContain('id="lanstage-studio-pair"');
  });

  it("draws a screen's card in its own orientation, with its zone, sound and what it shows now", async () => {
    const { id, token } = await pairDevice(h, "alpha.test", "Café TV");
    const device = { host: "alpha.test", cookies: { lanstage_device: token } };
    const assigned = await call(h, "PUT", `/api/screen/devices/${id}/assignment`, {
      host: "alpha.test",
      session: "admin",
      body: { zone_key: "main" },
    });
    expect(assigned.statusCode).toBe(200);
    await call(h, "POST", "/api/screen/device/heartbeat", {
      ...device,
      body: { state_version: 0, bundle_version: "b1", theme_revision: 0, viewport: { width: 1080, height: 1920 } },
    }); // prettier-ignore
    // The state read composes the zone's record, which the card reads for its Now line.
    expect((await call(h, "GET", "/api/screen/device/state", device)).statusCode).toBe(200);
    const body = (await page("/admin/screen/devices", "admin")).body;
    const card = body.slice(body.indexOf(`id="device-${id}"`));
    expect(card).toMatch(/· sound off · portrait 1080×1920</);
    expect(card).toMatch(/<p class="lanstage-small">Now: [^<]+<\/p>/);
    expect(card).toContain("lanstage-studio-thumb--portrait");
    expect(card).toContain('data-src="/screen/zones/main?orientation=portrait"');
    // The zone's row is its link, its layout and screens muted under its name: the layout named
    // as the zone's page names it, and the key not at all (#1699, #1706).
    const zones = (await page("/admin/screen/zones", "zoner")).body;
    expect(zones).toMatch(/<a class="lanstage-list__row" href="\/admin\/screen\/zones\/main">/);
    expect(zones).toMatch(
      /<span class="lanstage-list__meta">(Living: )?One big · \d+ screens?<\/span>/,
    );
    expect(zones).not.toMatch(/>main ·|Layout pulse|Theme's layout/);
  });

  it("names the event's own start address in the offline steps, never the request's host", async () => {
    // An alias of alpha, and an event that has no hostname yet.
    TENANTS["alias.alpha.test"] = context("alpha");
    TENANTS["bare.test"] = context("bare", { primary_hostname: null });
    try {
      const offline = async (host: string, name: string) => {
        const { token } = await pairDevice(h, host, name);
        await call(h, "POST", "/api/screen/device/heartbeat", {
          host,
          cookies: { lanstage_device: token },
          body: { state_version: 3, bundle_version: "b1", theme_revision: 2 },
        });
        h.clock.now += 120_000;
      };
      await offline("alpha.test", "Stage right");
      const alias = (await page("/admin/screen/devices", "admin", "alias.alpha.test")).body;
      expect(alias).toContain("Stage right is offline since");
      expect(alias).toContain("Open the start address again: https://alpha.test/screen/");
      expect(alias).not.toContain("alias.alpha.test/screen/");

      await offline("bare.test", "Bar");
      const bare = (await page("/admin/screen/devices", "admin", "bare.test")).body;
      expect(bare).toContain("Bar is offline since");
      expect(bare).toContain("Open the screen&#39;s start address again.");
      expect(bare).not.toContain("bare.test/screen/");
    } finally {
      Reflect.deleteProperty(TENANTS, "alias.alpha.test");
      Reflect.deleteProperty(TENANTS, "bare.test");
    }
  });

  it("names the player versions in the count line only when the screens differ (#1672)", async () => {
    // An event of its own, so the other tests' screens do not join the count.
    TENANTS["versions.test"] = context("versions");
    try {
      const seen = async (name: string, version: string) => {
        const { token } = await pairDevice(h, "versions.test", name);
        await call(h, "POST", "/api/screen/device/heartbeat", {
          host: "versions.test",
          cookies: { lanstage_device: token },
          body: { state_version: 0, bundle_version: version, theme_revision: 0 },
        });
      };
      const line = async () => {
        const body = (await page("/admin/screen/devices", "admin", "versions.test")).body;
        const from = body.slice(body.indexOf("lanstage-studio-summary"));
        return from.slice(from.indexOf(">") + 1, from.indexOf("</p>"));
      };
      await seen("Hall left", "0.4.0");
      await seen("Hall right", "0.4.0");
      expect(await line()).toBe(
        "2 screens · 2 online · 0 offline · all on the same player version",
      );
      await seen("Bar", "0.3.9");
      expect(await line()).toBe("3 screens · 3 online · 0 offline · player versions 0.3.9, 0.4.0");
    } finally {
      Reflect.deleteProperty(TENANTS, "versions.test");
    }
  });

  it("draws the zone editor with the zone read, its layout's regions and a true preview", async () => {
    const res = await page("/admin/screen/zones/main", "zoner");
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('data-region="hero"');
    expect(res.body).toContain('data-region="ticker"');
    expect(res.body).toContain('data-zone="{&quot;key&quot;:&quot;main&quot;');
    expect(res.body).toContain('src="/screen/zones/main"');
    // Regions and widgets in words (mockup 08), the hero open first, the layout's seconds shown.
    expect(res.body).toContain("Venue card");
    // A box that takes the pool says its way (#923, sheet 01); the venue card keeps its list.
    expect(res.body).toMatch(
      /data-pick="rail"[^>]*>\s*<span[^>]*>Side rail<\/span\s*><span[^>]*data-shows>Automatic</,
    );
    expect(res.body).toContain("QR code → Venue info");
    // The summary line under the zone's name: its screens and its shape, held here (holdMain).
    expect(res.body).toContain("Held on One big by the crew");
    expect(res.body).toContain('<option value="agenda_now">Now and next</option>');
    expect(res.body).not.toMatch(/>\s*(venue_rail|agenda_now|hot_game)\s*</);
    expect(res.body).toMatch(/data-pick="hero"[^>]*aria-pressed="true"/);
    expect(res.body).toContain('placeholder="15"');
    expect(res.body).toContain("studio-zone.js");
    expect((await page("/admin/screen/zones/nope", "zoner")).statusCode).toBe(404);
    const list = (await page("/admin/screen/zones", "zoner")).body;
    expect(list).toContain('href="/admin/screen/zones/main"');
  });

  // #1491: the layout's own turns are the event's saved ones, as its screens play them; while
  // admin's settings cannot be read, the defaults.
  it("names the event's saved hero and box turns as the layout's own", async () => {
    const region = (body: string, id: string) =>
      new RegExp(`<section[^>]*data-region="${id}"[\\s\\S]*?</section>`).exec(body)?.[0] ?? "";
    h.settings.alpha = { hero_turn_seconds: 90, box_turn_seconds: 20 };
    try {
      const body = (await page("/admin/screen/zones/main", "zoner")).body;
      expect(region(body, "hero")).toContain('data-layout-dwell="90"');
      expect(region(body, "hero")).toMatch(/data-dwell-chip="90"[^>]*aria-pressed="true"/);
      expect(region(body, "ticker")).toContain('data-layout-dwell="20"');
      h.settingsDown.value = true;
      const down = await page("/admin/screen/zones/main", "zoner");
      expect(down.statusCode).toBe(200);
      expect(region(down.body, "hero")).toContain('data-layout-dwell="45"');
    } finally {
      h.settings.alpha = {};
      h.settingsDown.value = false;
    }
  });

  it("offers a preview time and Preview on a screen… with the zone's own screens (#444)", async () => {
    const own = await pairDevice(h);
    await call(h, "PUT", `/api/screen/devices/${own.id}/assignment`, {
      session: "admin",
      body: { zone_key: "main" },
    });
    const body = (await page("/admin/screen/zones/main", "zoner")).body;
    const at = /<select[^>]*data-preview-at[\s\S]*?<\/select>/.exec(body)?.[0] ?? "";
    expect(at).toContain('<option value="">Now</option>');
    // Each whole hour of the next day, in the event's time zone (UTC here): 13:00 first.
    expect(at).toContain('value="2026-01-01T13:00:00.000Z"');
    expect(at.match(/<option/g)).toHaveLength(25);
    expect(body).toContain("Preview on a screen…");
    const dialog = /<dialog[^>]*data-screen-preview-dialog[\s\S]*?<\/dialog>/.exec(body)?.[0] ?? "";
    expect(dialog).toContain("Preview this zone on a screen");
    expect(dialog).toContain(`value="${own.id}"`);
    expect(dialog).toContain("Until I end it");
    expect(body).toMatch(/data-screen-preview-notice[^>]*hidden/);
    const script = await page("/admin/screen/static/studio-screen-preview.js", "zoner");
    expect(script.statusCode).toBe(200);
  });

  it("draws Zones and layouts: zone tabs, the gallery, the boxes and Dashboard's hero", async () => {
    const zone = (await call(h, "GET", "/api/screen/zones/main", { session: "admin" })).json<{
      revision: number;
    }>();
    const area = { column: 9, row: 2, columns: 4, rows: 10 };
    const regions = { venue_rail: { hidden: true }, rail: { area } };
    const put = await call(h, "PUT", "/api/screen/zones/main", {
      session: "admin",
      body: { key: "main", name: "Main", layout_id: "pulse", regions, revision: zone.revision },
    });
    expect(put.statusCode, put.body).toBe(200);
    const body = (await page("/admin/screen/zones/main", "zoner")).body;
    expect(body).toMatch(
      /lanstage-studio-zonetabs[\s\S]*href="\/admin\/screen\/zones\/main"\s*aria-current="page"/,
    );
    for (const id of ["pulse", "dashboard", "hero", "split", "ambient", "pulse_portrait"]) {
      expect(body).toContain(`data-layout-pick="${id}"`);
    }
    expect(body).toMatch(/data-layout-pick="pulse"[^>]*aria-current="true"/);
    // The rail at its own size, the venue card hidden and offered back; size and hide in words.
    expect(body).toContain(
      'data-pick="rail" aria-pressed="false" data-area="2 / 9 / span 10 / span 4"',
    );
    expect(body).toMatch(/data-pick="venue_rail"[^>]*\shidden[\s>=]/);
    expect(body).toContain("Show Venue card");
    for (const word of ["Narrower", "Wider", "Shorter", "Taller", "Hide this box"]) {
      expect(body).toContain(word);
    }
    expect(body).toContain("Reset to the built-in layout…");
    expect(body).not.toContain("Which box is the main spot?");
    // Sheet 16: the screen name with the header box, the wall's settings with a box of photos.
    const headerPart = /<section[^>]*data-region="header"[\s\S]*?<\/section>/.exec(body)?.[0] ?? "";
    expect(headerPart).toContain('name="screen_name"');
    expect(headerPart).toContain("Automatic (hidden with one screen)");
    expect(body.match(/name="screen_name"/g)).toHaveLength(1);
    const heroPart = /<section[^>]*data-region="hero"[\s\S]*?<\/section>/.exec(body)?.[0] ?? "";
    expect(heroPart).toMatch(/<fieldset[^>]*data-photo-wall(?![^>]*hidden)/);
    for (const word of ["Seconds per photo", "Newest first", "New photo pops in large"]) {
      expect(heroPart).toContain(word);
    }
    expect(body).toMatch(/data-region="rail"[\s\S]*?<fieldset[^>]*data-photo-wall[^>]*hidden/);
    // A layout picked in the gallery is drawn unsaved, without the Pulse's sizes and hidden boxes.
    const dash = (await page("/admin/screen/zones/main?layout=dashboard", "zoner")).body;
    expect(dash).toContain('data-layout="dashboard"');
    expect(dash).toMatch(/data-layout-pick="dashboard"[^>]*aria-current="true"/);
    expect(dash).toContain("Which box is the main spot?");
    expect(dash).toMatch(/data-hero="hero"[^>]*aria-pressed="true"/);
    expect(dash).toContain('name="grow_for_showcase"');
    // The gallery says where its statistics come from (#416), the bot's counts (#851).
    expect(dash).toMatch(
      /data-layout-pick="dashboard"(?:(?!<\/a)[\s\S])*Statistics come from the Discord bot/,
    );
    expect(dash).toContain("data-statistics-note");
    expect(body).not.toContain("data-statistics-note");
    expect(dash).not.toMatch(/data-pick="[a-z_]+"[^>]*\shidden[\s>=]/);
    // The main zone is held on Pulse here (holdMain): its own layout, asked or unknown.
    for (const asked of ["pulse", "nope"]) {
      expect((await page(`/admin/screen/zones/main?layout=${asked}`, "zoner")).body).toContain(
        'data-layout="pulse"',
      );
    }
    await call(h, "PUT", "/api/screen/zones/main", {
      session: "admin",
      body: { key: "main", name: "Main", regions: {}, revision: zone.revision + 1 },
    });
  });

  it("shows the ticker line with its source and end, and offers Clear only for a person's line", async () => {
    expect((await page("/admin/screen/ticker", "ticker")).body).toContain("Nothing shows now.");
    await call(h, "PUT", "/api/screen/ticker", {
      session: "ticker",
      body: { text: "Pizza orders close at 20", until: null },
    });
    const body = (await page("/admin/screen/ticker", "ticker")).body;
    expect(body).toContain("Showing: Pizza orders close at 20");
    expect(body).toContain("Set by ticker · no end");
    expect(body).toContain('data-url="/api/screen/ticker"');
    // Its end is read on the event's clock by the page's own script (#539).
    expect(body).toContain('data-ticker data-time-zone="UTC"');
    expect(body).toContain('<script type="module" src="/admin/screen/static/studio-ends.js">');
  });

  it("draws only the collection, board and editor pages wide (amendment 3); the rest keep 64rem", async () => {
    const wide = async (path: string) => {
      const res = await page(path, "admin");
      expect(res.statusCode, path).toBe(200);
      return res.body.includes("lanstage-main--wide");
    };
    for (const tab of ["live", "devices", "zones", "zones/main", "schedule", "content"]) {
      expect(await wide(`/admin/screen/${tab}`), tab).toBe(true);
    }
    for (const tab of ["ticker", "pins"])
      expect(await wide(`/admin/screen/${tab}`), tab).toBe(false);
  });

  it("stays in English when admin cannot say the event's language", async () => {
    h.adminSettings.alpha = { language: "fi" };
    const res = await page("/admin/screen/live", "admin");
    expect(res.body).toContain("What every zone shows now.");
    expect(res.body).toContain('id="lanstage-studio-text"');
  });

  it("serves its script and stylesheet, and nothing else under static", async () => {
    const js = await page("/admin/screen/static/studio.js");
    expect(js.statusCode).toBe(200);
    expect(js.headers["content-type"]).toContain("text/javascript");
    expect((await page("/admin/screen/static/ui.css")).statusCode).toBe(200);
    expect((await page("/admin/screen/static/constructor")).statusCode).toBe(404);
  });
});
