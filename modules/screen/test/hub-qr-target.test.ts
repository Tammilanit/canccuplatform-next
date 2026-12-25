/**
 * The hub QR opens Now at this screen's own place and says so (#1557; D5 A, L11 B of the App
 * track's plan; contracts/screen.md, Header and hub QR), whatever label an older zone stored.
 */
import { describe, expect, it } from "vitest";
import { viewOf } from "../src/compose/widgets.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const facts = (zoneKey?: string): ZoneFacts => ({
  now: new Date("2026-01-01T12:00:07Z"),
  timeZone: "Europe/Helsinki",
  origin: "https://demo.example",
  eventName: "Demo Event",
  logoUrl: null,
  agenda: { current: [], next: [] },
  venue: null,
  ticker: { text: null, until: null, source: null },
  ...(zoneKey === undefined ? {} : { zoneKey }),
});
const HUB = { url: "/notify/", label: "The event hub" };

describe("the hub QR", () => {
  it("opens Now at the zone's place, as What's on now", () => {
    const view = viewOf("qr", HUB, facts("hall-b"));
    expect(view).toMatchObject({
      url: "https://demo.example/?zone=hall-b",
      label: "What's on now",
      hub: true,
      empty: false,
    });
    expect(view.image_url).toMatch(/^data:image\/svg\+xml;base64,/);
  });

  it("opens Now at the event's first zone where the screen names none", () => {
    expect(viewOf("qr", HUB, facts()).url).toBe("https://demo.example/");
  });

  it("leaves the hub's mark off the QR handoffs, which open the hub's own pages (#1582)", () => {
    const filled: ZoneFacts = {
      ...facts("hall-b"),
      venue: { wifi: [{ ssid: "Guests", password: null, note: null, visibility: "public" }], floor_plan: null }, // prettier-ignore
      agenda: {
        current: [{ id: "a", title: "Doors", kind: "other", starts_at: "2026-01-01T11:00:00Z", ends_at: null, delay_minutes: 0, location: null, visibility: "public" }], // prettier-ignore
        next: [],
      },
      playing: { available: true, as_of: "", games: [] },
    };
    const cases: [string, string][] = [
      ["agenda_now", "https://demo.example/notify/schedule"],
      ["venue_info", "https://demo.example/"],
      ["now_playing", "https://demo.example/games/"],
    ];
    for (const [type, url] of cases) {
      const qr = viewOf(type, { qr: "auto" }, filled).qr as unknown as Record<string, unknown>; // prettier-ignore
      expect(qr, type).toMatchObject({ url });
      expect(qr.hub, type).toBeUndefined();
    }
  });

  it("leaves every other QR as its path says", () => {
    const view = viewOf("qr", { url: "/games/", label: "Games" }, facts("hall-b"));
    expect(view.url).toBe("https://demo.example/games/");
    expect(view.hub).toBeUndefined();
  });
});
