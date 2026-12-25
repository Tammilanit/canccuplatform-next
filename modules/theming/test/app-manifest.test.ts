/**
 * `GET /theming/manifest.webmanifest` (contracts/theming.md, The phone hub; #1559, D3 A, L5 A of
 * the App track's plan): the event's app as a phone installs it, with the event's name under its
 * icon, its colours and icons from the current theme, and the whole hostname as its scope.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TenantResolver, withTenant } from "@lanstage/kit";
import { shortName } from "../src/app-manifest.js";
import { DATABASE_URL, get, harness, seedRevision } from "./helpers.js";
import type { Harness } from "./helpers.js";

const EVENT = { name: "Demo Event", status: "live" } as const;
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

describe("the name under the icon", () => {
  it("is the event's name while it fits, else its first words, else cut", () => {
    expect(shortName("Demo Event")).toBe("Demo Event");
    expect(shortName("Demo Event Winter Cup")).toBe("Demo Event");
    expect(shortName("Supercalifragilistic LAN")).toBe("Supercalifr…");
    expect(shortName("  ")).toBe("");
    // A joined emoji is one character, never cut in two.
    const family = "👩‍👩‍👧";
    expect(shortName(family.repeat(13))).toBe(`${family.repeat(11)}…`);
  });
});

describe.skipIf(!DATABASE_URL)("the event's app manifest", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => {
    await h.close();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("names the event, covers the whole hostname and opens on Now", async () => {
    vi.spyOn(TenantResolver.prototype, "event").mockResolvedValue({
      ...EVENT,
      name: "Demo Event Winter Cup",
    } as never);
    const res = await get(h, "/theming/manifest.webmanifest", { host: "beta.test" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("application/manifest+json; charset=utf-8");
    expect(res.headers["cache-control"]).toBe("no-cache");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body).toMatchObject({
      id: "/",
      name: "Demo Event Winter Cup",
      short_name: "Demo Event",
      start_url: "/",
      scope: "/",
      display: "standalone",
      // The platform defaults at revision 0: the manifest's colours are the theme's tokens.
      theme_color: "#1e293b",
      background_color: "#0f172a",
    });
    // Without a set of icons, the event's initials at any size, which an install accepts.
    expect(body.icons).toEqual([{ src: "/theming/logo", sizes: "any", type: "image/svg+xml" }]);
  });

  it("takes the published theme's colours and its three icons", async () => {
    vi.spyOn(TenantResolver.prototype, "event").mockResolvedValue(EVENT as never);
    await seedRevision(h, "alpha", 1, { colors: { surface: "#221144", background: "#110022" } });
    const names = await withTenant("alpha", () =>
      h.db.tenant(async (c) => {
        const files = [];
        for (const n of [1, 2, 3]) files.push(await h.files.put(c, Buffer.concat([PNG, Buffer.from([n])]), "png")); // prettier-ignore
        await c.query(
          "UPDATE theming_revisions SET icon_192 = $1, icon_512 = $2, icon_maskable_512 = $3 WHERE revision = 1",
          files,
        );
        return files;
      }),
    );
    const res = await get(h, "/theming/manifest.webmanifest", { host: "alpha.test" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.theme_color).toBe("#221144");
    expect(body.background_color).toBe("#110022");
    expect(body.icons).toEqual([
      { src: `/theming/a/${names[0]}`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `/theming/a/${names[1]}`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `/theming/a/${names[2]}`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ]);
  });

  it("names nothing when the tenants module does not answer", async () => {
    vi.spyOn(TenantResolver.prototype, "event").mockResolvedValue(null);
    const res = await get(h, "/theming/manifest.webmanifest", { host: "beta.test" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.name).toBe("Event");
    expect(body.short_name).toBe("Event");
  });

  it("hides a draft event from whoever tenants does not name it to", async () => {
    const event = vi.spyOn(TenantResolver.prototype, "event");
    const guest = await get(h, "/theming/manifest.webmanifest", { host: "draft.test" });
    expect(guest.statusCode).toBe(404);
    expect(event).not.toHaveBeenCalled();
    event.mockResolvedValue({ id: "draft", status: "draft" } as never);
    const other = await get(h, "/theming/manifest.webmanifest", { host: "draft.test", session: "x" }); // prettier-ignore
    expect(other.statusCode).toBe(404);
    event.mockResolvedValue({ id: "draft", name: "Demo Event", status: "draft" } as never);
    const member = await get(h, "/theming/manifest.webmanifest", { host: "draft.test", session: "admin" }); // prettier-ignore
    expect(member.statusCode).toBe(200);
    expect(JSON.parse(member.body)).toMatchObject({ name: "Demo Event" });
    expect(member.headers["cache-control"]).toBe("private, no-cache");
  });

  it("is 404 on a hostname that is no event", async () => {
    const res = await get(h, "/theming/manifest.webmanifest", { host: "nope.test" });
    expect(res.statusCode).toBe(404);
  });
});
