/**
 * The Devices page's words for an outage and its "Shows" choice (#539): an outage from another day
 * names that day, and a screen that mirrors one without a zone keeps that mirror as its choice. A
 * device's flag chips sit in a live part apart from its time-counting lines (#1327).
 */
import { describe, expect, it } from "vitest";
import { devicesView } from "../src/studio/devices-view.js";
import type { SeenDevice } from "../src/studio/help.js";
import { translator } from "../src/studio/messages.js";
import type { ViewContext } from "../src/studio/views.js";

// Sun 15 Nov 2026, 12:00 in Helsinki (UTC+2).
const NOW = Date.parse("2026-11-15T10:00:00Z");
const c: ViewContext = {
  t: translator("en"),
  rights: new Set(["screen.devices.read", "screen.devices.write"]),
  nowMs: NOW,
  timeZone: "Europe/Helsinki",
  startUrl: null,
};
const zones = [{ key: "main", name: "Main", layout_id: null }];

const offline = (id: string, lastSeen: string): SeenDevice => ({
  id,
  name: id,
  zone_key: "main",
  mirror_of: null,
  health: { online: false, last_seen_at: lastSeen },
});
const draw = (devices: SeenDevice[]) => devicesView(c, zones, devices, new Map()).toString();

describe("an offline screen", () => {
  it("says only the time for an outage that began today", () => {
    const page = draw([offline("d_a", "2026-11-15T07:05:00Z")]);
    expect(page).toContain("offline since 09:05");
  });

  it("names the day of an outage that began on another day", () => {
    const page = draw([offline("d_a", "2026-11-14T21:40:00Z")]);
    expect(page).toContain("offline since Sat 14 Nov 23:40");
    expect(page).toContain("is offline since Sat 14 Nov 23:40");
  });

  it("names no time when it was paired before health's memory and never seen there", () => {
    const old: SeenDevice = {
      ...offline("Lobby", "2026-11-15T07:05:00Z"),
      health: { online: false, last_seen_at: null },
      paired_at: "2026-11-07T10:00:00Z",
    };
    const page = draw([old]);
    expect(page).toContain("Lobby is offline; it has not been seen for over a week.");
    expect(page).not.toContain("offline since");
  });
});

describe("the Shows choice", () => {
  it("keeps the screen a device mirrors when that screen has no zone", () => {
    const target: SeenDevice = {
      id: "d_t",
      name: "Lobby",
      zone_key: null,
      mirror_of: { zone_key: "main" },
    };
    const mirror: SeenDevice = {
      id: "d_m",
      name: "Bar",
      zone_key: null,
      mirror_of: { device_id: "d_t" },
    };
    const page = draw([target, mirror]);
    const select = /id="lanstage-studio-d_m-shows"[^>]*>(.*?)<\/select>/s.exec(page)?.[1] ?? "";
    expect(select).toMatch(/<option value="device:d_t" selected>[^<]*Lobby[^<]*<\/option>/);
  });
});

describe("a device's live parts", () => {
  it("keep the flag chips in a part the clock does not change, so a refresh leaves them in place", () => {
    const flagged: SeenDevice = {
      ...offline("d_a", "2026-11-15T07:05:00Z"),
      health: { online: true, last_seen_at: "2026-11-15T09:59:50Z", flags: ["clock_drift", "shared_token"] }, // prettier-ignore
    };
    const part = (page: string, key: string) =>
      new RegExp(`data-live="${key}"[^>]*>(.*?)</div>`, "s").exec(page)?.[1] ?? "";
    // The next refresh, 10 s on: "seen 10 s ago" becomes "seen 20 s ago".
    const first = devicesView(c, zones, [flagged], new Map()).toString();
    const later = devicesView(
      { ...c, nowMs: NOW + 10_000 },
      zones,
      [flagged],
      new Map(),
    ).toString();
    expect(part(first, "device-d_a")).toContain("aria-describedby");
    expect(part(later, "device-d_a")).toBe(part(first, "device-d_a"));
    expect(part(later, "device-d_a-state")).not.toBe(part(first, "device-d_a-state"));
  });
});
