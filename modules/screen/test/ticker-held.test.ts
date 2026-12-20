/**
 * The ticker's answer tells where a claim holds the ticker's place (#899; contracts/screen.md,
 * Ticker): the bot and Studio say the person's line shows after it, never "on every screen" while
 * an announcement's line or an urgent card stands in its place.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { newId, withTenant } from "@lanstage/kit";
import { applyOverrideEvent } from "../src/compose/overrides.js";
import { MemoryZoneStore } from "../src/push/store.js";
import { DATABASE_URL, call, harness, pairDevice } from "./helpers.js";
import type { Harness } from "./helpers.js";

const SENT = "2026-01-01T12:00:00.000Z";
const ENDS = "2026-01-01T12:05:00.000Z";
const LINE = { session: "ticker", host: "alpha.test" };

function override(id: string, over: Record<string, unknown>): Record<string, unknown> {
  return {
    id,
    kind: "block",
    zones: [],
    rank: 70,
    source: { module: "moments", event_id: null, ref: "an_1" },
    sound: null,
    steps: null,
    on_end: "resume",
    starts_at: SENT,
    ends_at: null,
    expires_at: ENDS,
    ...over,
  };
}

const line = override("ov_line", {
  template: "ticker",
  regions: ["ticker"],
  content: { text: "Doors close", until: ENDS, source: "moments", urgent: false, updated: false },
});

const card = (level: string, over: Record<string, unknown> = {}) =>
  override("ov_card", {
    template: "announcement",
    starts_at: "2026-01-01T12:00:00.001Z",
    content: { title: "Doors close", body: "", level, starts_at: SENT },
    ...over,
  });

describe.skipIf(!DATABASE_URL)("what holds the ticker", () => {
  let h: Harness;
  let token = "";

  beforeAll(async () => {
    h = await harness();
    h.sources.event = { name: "Demo Event" };
    h.sources.agenda = { current: [], next: [] };
    const device = await pairDevice(h);
    token = device.token;
    await call(h, "GET", "/api/screen/zones", { session: "admin" });
    await call(h, "PUT", `/api/screen/devices/${device.id}/assignment`, {
      session: "admin",
      body: { zone_key: "main" },
    });
  });
  afterAll(async () => {
    await h.close();
  });
  beforeEach(async () => {
    h.clock.now = Date.parse("2026-01-01T12:01:00Z");
    await withTenant("alpha", () => h.db.tenant((c) => c.query("DELETE FROM screen_claims")));
  });

  const start = (o: Record<string, unknown>) =>
    withTenant("alpha", () =>
      applyOverrideEvent(h.db, {
        id: newId(),
        type: "moments.override.started",
        version: 1,
        time: new Date(h.clock.now).toISOString(),
        source: "moments",
        tenant: "alpha",
        data: { actor_user_id: null, override: o },
      }),
    );
  /** The zone's screens compose it, as a device's read does. */
  const composed = () =>
    call(h, "GET", "/api/screen/device/state", { cookies: { lanstage_device: token } });
  const ticker = async () =>
    (await call(h, "GET", "/api/screen/ticker", LINE)).json<{ held: unknown[] }>();

  it("is nothing while an Important card holds the hero and its line yields", async () => {
    await start(line);
    await start(
      card("important", {
        regions: ["hero", "full", "rail", "ticker"],
        hero_min_share: 0.35,
        keep_ticker: true,
      }),
    );
    await composed();
    expect(await ticker()).toMatchObject({ held: [], zone_count: 1 });
  });

  it("names the announcement whose line runs in the ticker, with its level and end", async () => {
    await start(line);
    await start(card("important", { regions: ["rail", "ticker"] }));
    await composed();
    expect(await ticker()).toMatchObject({
      held: [
        {
          zone_key: "main",
          zone_name: "Main",
          template: "ticker",
          level: "important",
          until: ENDS,
        },
      ],
      zone_count: 1,
    });
    const put = await call(h, "PUT", "/api/screen/ticker", {
      ...LINE,
      body: { text: "Crew line", until: null },
    });
    expect(put.json()).toMatchObject({ text: "Crew line", held: [{ level: "important" }] });
  });

  it("tells Studio's ticker page that the line shows after the announcement", async () => {
    await start(line);
    await start(card("important", { regions: ["rail", "ticker"] }));
    await composed();
    await call(h, "PUT", "/api/screen/ticker", {
      ...LINE,
      body: { text: "Crew line", until: null },
    });
    const body = (await call(h, "GET", "/admin/screen/ticker", LINE)).body;
    expect(body).toContain("Showing: Crew line");
    expect(body).toContain(
      "An important announcement holds the ticker until 12:05; this line shows after it.",
    );
  });

  it("names the zones in Studio when the announcement holds only some", async () => {
    await call(h, "POST", "/api/screen/zones", {
      session: "admin",
      body: { key: "cafe", name: "Café" },
    });
    await start({ ...line, zones: ["main"] });
    await composed();
    const body = (await call(h, "GET", "/admin/screen/ticker", LINE)).body;
    expect(body).toContain(
      "An announcement holds the ticker on Main until 12:05; this line shows there after it.",
    );
  });

  it("tells Studio's ticker page that a line ending before the announcement does not show", async () => {
    await start(line);
    await start(card("important", { regions: ["rail", "ticker"] }));
    await composed();
    await call(h, "PUT", "/api/screen/ticker", {
      ...LINE,
      body: { text: "Crew line", until: "2026-01-01T12:03:00.000Z" },
    });
    const body = (await call(h, "GET", "/admin/screen/ticker", LINE)).body;
    expect(body).toContain(
      "An important announcement holds the ticker on Main until 12:05, past the end of this line, so it does not show there.",
    );
    expect(body).not.toContain("this line shows after it");
  });

  it("names an urgent card that covers the ticker with its band", async () => {
    await start(card("urgent", { kind: "takeover", regions: ["full"], keep_ticker: false }));
    await composed();
    expect((await ticker()).held).toEqual([
      {
        zone_key: "main",
        zone_name: "Main",
        template: "announcement",
        level: "urgent",
        until: ENDS,
      },
    ]);
  });

  it("forgets a claim that has ended, though the zone has not been composed since", async () => {
    await start(line);
    await composed();
    h.clock.now = Date.parse(ENDS);
    expect((await ticker()).held).toEqual([]);
  });

  // #1328: the line was saved and announced, then the answer's `held` read failed and the PUT
  // answered 500, so the bot told the person the set had failed.
  it("answers the saved line without `held` when the zones' states cannot be read", async () => {
    const read = vi.spyOn(MemoryZoneStore.prototype, "read").mockRejectedValue(new Error("down"));
    try {
      const put = await call(h, "PUT", "/api/screen/ticker", {
        ...LINE,
        body: { text: "Crew line", until: null },
      });
      expect(put.statusCode).toBe(200);
      expect(put.json()).toMatchObject({ text: "Crew line" });
      expect(put.json()).not.toHaveProperty("held");
      const got = await call(h, "GET", "/api/screen/ticker", LINE);
      expect(got.statusCode).toBe(200);
      expect(got.json()).not.toHaveProperty("zone_count");
    } finally {
      read.mockRestore();
    }
  });
});
