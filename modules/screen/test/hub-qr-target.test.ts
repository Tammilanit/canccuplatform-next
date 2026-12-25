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

  it("leaves every other QR as its path says", () => {
    const view = viewOf("qr", { url: "/games/", label: "Games" }, facts("hall-b"));
    expect(view.url).toBe("https://demo.example/games/");
    expect(view.hub).toBeUndefined();
  });
});
