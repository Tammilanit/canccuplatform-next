/**
 * Each feed's lag in Screen's /health (#1493, O4; contracts/screen.md, Health): by feed, how many
 * events a build found it late at and by how long the longest, never which events.
 */
import { describe, expect, it } from "vitest";
import { FeedLag, lateSince } from "../src/compose/feed-lag.js";
import { tourneyRead } from "../src/compose/sources-tourney.js";
import { screenHealth } from "../src/app.js";
import { MemoryKv } from "../src/kv.js";
import { MemoryStreamStore } from "@lanstage/kit/testing";

const T0 = Date.parse("2026-03-14T18:00:00Z");
const MIN = 60_000;

describe("a feed's lag", () => {
  it("tells one event's lag, for Studio's Live data (#1498)", () => {
    const lag = new FeedLag(() => T0);
    expect(lag.since("tournament", "alpha")).toBeNull();
    lag.note("tournament", "alpha", T0 - 2 * MIN);
    expect(lag.since("tournament", "alpha")).toBe(T0 - 2 * MIN);
    expect(lag.since("tournament", "beta")).toBeNull();
    expect(lag.since("bot", "alpha")).toBeNull();
    lag.note("tournament", "alpha", null);
    expect(lag.since("tournament", "alpha")).toBeNull();
  });

  it("is ok with no word while no build found it late", () => {
    const lag = new FeedLag(() => T0);
    expect(lag.check("bot")).toEqual({ status: "ok" });
    lag.note("bot", "alpha", null);
    expect(lag.check("bot")).toEqual({ status: "ok" });
  });

  it("says how many events it is late at and the longest, by feed, naming none", () => {
    const clock = { now: T0 };
    const lag = new FeedLag(() => clock.now);
    lag.note("bot", "alpha", T0 - 7 * MIN);
    lag.note("bot", "beta", T0 - 3 * MIN);
    lag.note("tournament", "alpha", T0 - 2 * MIN);
    expect(lag.check("bot")).toEqual({ status: "ok", detail: "late at 2 events, the longest by 7 min" }); // prettier-ignore
    expect(lag.check("tournament")).toEqual({ status: "ok", detail: "late at 1 event by 2 min" });
    expect(lag.check("games")).toEqual({ status: "ok" });
    expect(JSON.stringify(lag.check("bot"))).not.toMatch(/alpha|beta/);
    // A build that finds it on time again clears it; one not built for an hour is forgotten.
    lag.note("bot", "beta", null);
    expect(lag.check("bot").detail).toBe("late at 1 event by 7 min");
    clock.now = T0 + 61 * MIN;
    expect(lag.check("bot")).toEqual({ status: "ok" });
  });

  it("is a kept read's since its last answer, while its last read went unanswered", () => {
    expect(lateSince(null)).toBeNull();
    expect(lateSince({ answer: 1, read_at: T0, answered_at: T0 })).toBeNull();
    expect(lateSince({ answer: 1, read_at: T0, answered_at: T0 - 5 * MIN })).toBe(T0 - 5 * MIN);
    expect(lateSince({ answer: null, read_at: T0, answered_at: 0 })).toBe(T0);
  });

  it("notes the tournament's read late from its last good answer", async () => {
    const clock = { now: T0 };
    const lag = new FeedLag(() => clock.now);
    let up = true;
    const read = tourneyRead(() => Promise.resolve(up ? { phase: null } : null), lag, () => clock.now); // prettier-ignore
    await read("alpha");
    expect(lag.check("tournament")).toEqual({ status: "ok" });
    up = false;
    clock.now = T0 + 4 * MIN;
    await read("alpha");
    expect(lag.check("tournament").detail).toBe("late at 1 event by 4 min");
    up = true;
    await read("alpha");
    expect(lag.check("tournament")).toEqual({ status: "ok" });
  });

  it("is in Screen's /health as one check per feed, never down", async () => {
    const lag = new FeedLag(() => T0);
    lag.note("games", "alpha", T0 - 3 * MIN);
    const health = screenHealth({
      module: "screen",
      version: "test",
      store: new MemoryStreamStore(),
      kv: new MemoryKv(() => T0),
      query: () => Promise.resolve(),
      renderQueue: { oldestWaiting: () => Promise.resolve(null) } as never,
      feedLag: lag,
    });
    const { body } = await health.run();
    expect(body.checks.feed_games).toEqual({ status: "ok", detail: "late at 1 event by 3 min" });
    expect(body.checks.feed_bot).toEqual({ status: "ok" });
    expect(body.checks.feed_tournament).toEqual({ status: "ok" });
  });
});
