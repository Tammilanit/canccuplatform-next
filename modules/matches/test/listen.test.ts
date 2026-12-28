/**
 * Matches' readers (#1675): a blocking XREAD holds its Valkey connection until it returns, so a
 * read waits behind every other read on the same connection. The bot's answers to the runs'
 * requests must reach Matches at once, not after another stream's block runs out.
 */
import { Bus, type Event, type StreamStore } from "@lanstage/kit";
import { MemoryStreamStore } from "@lanstage/kit/testing";
import { afterEach, describe, expect, it } from "vitest";
import { listen } from "../src/listen.js";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One connection to the shared streams, as Valkey's: its commands run one after another, and a
 * blocking read returns early only for its own streams (the memory store wakes on any write).
 */
class Connection implements StreamStore {
  private last: Promise<unknown> = Promise.resolve();
  private closed = false;
  constructor(private readonly streams: MemoryStreamStore) {}
  private run<T>(command: () => Promise<T>): Promise<T> {
    const next = this.last.then(command, command);
    this.last = next.catch(() => undefined);
    return next;
  }
  xadd(...a: Parameters<StreamStore["xadd"]>) {
    return this.run(() => this.streams.xadd(...a));
  }
  xread(streams: Record<string, string>, o: { blockMs: number; count: number }) {
    return this.run(async () => {
      const from: Record<string, string> = {};
      for (const [s, id] of Object.entries(streams))
        from[s] = id === "$" ? await this.streams.lastEntryId(s) : id;
      const end = Date.now() + o.blockMs;
      for (;;) {
        const found = await this.streams.xread(from, { ...o, blockMs: 0 });
        if (found.length > 0 || this.closed || Date.now() >= end) return found;
        await sleep(20);
      }
    });
  }
  lastEntryId(stream: string) {
    return this.run(() => this.streams.lastEntryId(stream));
  }
  scan(pattern: string) {
    return this.run(() => this.streams.scan(pattern));
  }
  ping() {
    return this.run(() => this.streams.ping());
  }
  close() {
    this.closed = true;
    return Promise.resolve();
  }
}

describe("Matches' readers", () => {
  let stop: () => Promise<void> = () => Promise.resolve();
  afterEach(async () => {
    await stop();
  });

  it("a bot event reaches Matches without waiting for another read's block", async () => {
    const streams = new MemoryStreamStore();
    const send = (module: string, type: string) =>
      new Bus(streams, module).publish(type, {}, { version: 1, tenant: "demo" });
    // The event's streams exist, so the readers find them at their first scan.
    await send("bot", "bot.voice_roster.captured");
    await send("admin", "admin.settings.changed");
    const got: { type: string; at: number }[] = [];
    const seen = (event: Event) => {
      got.push({ type: event.type, at: Date.now() });
    };
    const readers = listen(() => new Connection(streams), {
      platform: seen,
      bot: seen,
      admin: seen,
    });
    stop = readers.close;
    // Every reader is in its blocking read (5 s) by now.
    await sleep(300);
    const sent = Date.now();
    await send("bot", "bot.voice_roster.captured");
    await expect
      .poll(() => got.map((g) => g.type), { timeout: 2000 })
      .toContain("bot.voice_roster.captured");
    expect(
      (got.find((g) => g.type === "bot.voice_roster.captured")?.at ?? Infinity) - sent,
    ).toBeLessThan(1000);
    // The event's admin settings still come in.
    await send("admin", "admin.settings.changed");
    await expect
      .poll(() => got.map((g) => g.type), { timeout: 2000 })
      .toContain("admin.settings.changed");
  });
});
