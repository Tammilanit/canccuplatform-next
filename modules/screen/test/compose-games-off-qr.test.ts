/**
 * A games page's QR while Games is off (#1587; contracts/screen.md, QR handoff): Playing now's
 * opened the games page, which says "Games are not at this event". With `games.enabled` off no
 * handoff leads there, from any box; Playing now still draws the bot's games, which do not come
 * from the games module.
 */
import { withTenant } from "@lanstage/kit";
import type { TenantContext } from "@lanstage/kit";
import { describe, expect, it } from "vitest";
import { contentFacts } from "../src/compose/content.js";
import type { Props } from "../src/compose/layouts.js";
import type { ContentDeps } from "../src/compose/content.js";
import { noSources } from "../src/compose/sources.js";
import type { BotPlaying } from "../src/compose/sources.js";
import { viewOf } from "../src/compose/widgets.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { MemoryKv } from "../src/kv.js";

const T0 = Date.parse("2026-12-11T21:00:00Z");
const playing: BotPlaying = {
  available: true,
  as_of: new Date(T0).toISOString(),
  games: [{ game_id: null, name: "Starfall Rally", player_count: 5, application_id: "1" }],
};
const base: ZoneFacts = {
  now: new Date(T0),
  timeZone: "UTC",
  origin: "https://demo.example",
  eventName: "Demo Event",
  logoUrl: null,
  agenda: { current: [], next: [] },
  venue: {
    wifi: [{ ssid: "Demo-Guest", password: "pizza-time", note: null, visibility: "public" }],
    floor_plan: null,
  },
  ticker: { text: null, until: null, source: null },
};

/** A widget as a zone that draws only it composes it, with the event's flags. */
async function composed(type: string, flags: Record<string, unknown>, props: Props) {
  const ctx = { tenant_id: "alpha", flags, time_zone: "UTC" } as unknown as TenantContext;
  const deps = {
    kv: new MemoryKv(() => T0),
    sources: { ...noSources, botPlaying: () => Promise.resolve(playing) },
  } as unknown as ContentDeps;
  const used = new Set([type]);
  const { facts } = await withTenant("alpha", () => contentFacts(deps, ctx, "main", used, [], T0, true)); // prettier-ignore
  return viewOf(type, props, { ...base, ...facts });
}

const nowPlaying = (flags: Record<string, unknown>, props: Props) =>
  composed("now_playing", flags, props);

describe("Playing now's QR", () => {
  it("opens the games page while Games is on", async () => {
    const view = await nowPlaying({}, { qr: "auto" });
    expect(view.empty).toBe(false);
    expect(view.qr).toMatchObject({ url: "https://demo.example/games/", label: "Now playing" });
  });

  it("is dropped while Games is off, the box still drawn", async () => {
    const view = await nowPlaying({ "games.enabled": false }, { qr: "auto" });
    expect(view.empty).toBe(false);
    expect(view.qr).toBeNull();
  });

  it("is dropped also where the crew set a games page as its path", async () => {
    expect((await nowPlaying({ "games.enabled": false }, { qr: "/games/top" })).qr).toBeNull();
    // Another page is not the games module's, and stays.
    const other = await nowPlaying({ "games.enabled": false }, { qr: "/notify/schedule", qr_label: "Schedule" }); // prettier-ignore
    expect(other.qr).toMatchObject({ url: "https://demo.example/notify/schedule" });
  });
});

describe("another widget's QR to a games page", () => {
  it("is dropped while Games is off, in a zone without Playing now", async () => {
    const props = { qr: "/games/", qr_label: "Games" };
    const on = await composed("venue_info", {}, props);
    expect(on.qr).toMatchObject({ url: "https://demo.example/games/" });
    const off = await composed("venue_info", { "games.enabled": false }, props);
    expect(off.empty).toBe(false);
    expect(off.qr).toBeNull();
  });
});
