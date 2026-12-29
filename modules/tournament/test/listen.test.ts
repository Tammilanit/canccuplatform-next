/**
 * The tournament's readers (#1694): a blocking XREAD holds its Valkey connection until it returns,
 * so a read waits behind every other read on the same connection. A match result and the bot's
 * answers must reach the tournament at once, not after another stream's block runs out.
 */
import { Bus, type Event, type StreamStore } from "@lanstage/kit";
import { MemoryStreamStore } from "@lanstage/kit/testing";
import { afterEach, describe, expect, it } from "vitest";
import { SEEN_KEEP_MS } from "../src/derive.js";
import { listen, replayFrom, type Readers } from "../src/listen.js";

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

const send = (streams: MemoryStreamStore, module: string, type: string, platform = false) =>
  new Bus(streams, module).publish(type, {}, platform ? { version: 1, platform } : { version: 1, tenant: "demo" }); // prettier-ignore

/** Every reader notes the events it got, with the reader's name and the time. */
function recorder() {
  const got: { reader: string; type: string; id: string; at: number }[] = [];
  const note =
    (reader: string) =>
    (event: Event): void => {
      got.push({ reader, type: event.type, id: event.id, at: Date.now() });
    };
  const readers: Readers = {
    platform: note("platform"),
    matches: note("matches"),
    bot: note("bot"),
    admin: note("admin"),
  };
  return { got, readers };
}

describe("the tournament's readers", () => {
  let stops: (() => Promise<void>)[] = [];
  afterEach(async () => {
    await Promise.all(stops.map((s) => s()));
    stops = [];
  });
  /**
   * The memory store's ids count from 1 instead of holding the time: this clock puts the replay
   * start a day back at "0-0", the first id, as a real one puts it a day back in a stream's times.
   */
  const clock = () => new Date(SEEN_KEEP_MS / 2);
  const start = (streams: MemoryStreamStore, readers: Readers) => {
    const r = listen(() => new Connection(streams), readers, { now: clock });
    stops.push(r.close);
    return r;
  };

  it("a match result and a bot answer arrive within 1 s while the other reads block", async () => {
    const streams = new MemoryStreamStore();
    // The event's streams exist, so the readers find them at their first scan.
    for (const m of ["matches", "bot", "admin"]) await send(streams, m, `${m}.stream.opened`);
    const { got, readers } = recorder();
    start(streams, readers);
    // Every reader is in its blocking read (5 s) by now.
    await sleep(300);
    for (const [module, type] of [
      ["matches", "matches.match.scored"],
      ["bot", "bot.voice_members.moved"],
    ] as const) {
      const sent = Date.now();
      await send(streams, module, type);
      await expect.poll(() => got.map((g) => g.type), { timeout: 2000 }).toContain(type);
      expect((got.find((g) => g.type === type)?.at ?? Infinity) - sent).toBeLessThan(1000);
    }
  });

  it("each stream reaches its own handler", async () => {
    const streams = new MemoryStreamStore();
    for (const m of ["matches", "bot", "admin"]) await send(streams, m, `${m}.stream.opened`);
    const { got, readers } = recorder();
    start(streams, readers);
    await sleep(300);
    await send(streams, "matches", "matches.run.locked");
    await send(streams, "bot", "bot.voice_members.moved");
    await send(streams, "admin", "admin.settings.changed");
    await send(streams, "admin", "admin.role.granted", true);
    await send(streams, "tenants", "tenants.tenant.updated", true);
    await expect
      .poll(
        () =>
          got
            .filter((g) => !g.type.endsWith(".stream.opened"))
            .map((g) => `${g.reader} ${g.type}`)
            .sort(),
        { timeout: 8000 },
      )
      .toEqual([
        "admin admin.settings.changed",
        "bot bot.voice_members.moved",
        "matches matches.run.locked",
        "platform admin.role.granted",
        "platform tenants.tenant.updated",
      ]);
  }, 10_000);

  it("a restart reads what came while the readers were down", async () => {
    const streams = new MemoryStreamStore();
    const before = recorder();
    const first = start(streams, before.readers);
    await send(streams, "matches", "matches.run.locked");
    await expect.poll(() => before.got.map((g) => g.type)).toContain("matches.run.locked");
    await first.close();
    await send(streams, "matches", "matches.match.scored");
    await send(streams, "bot", "bot.voice_members.moved");
    const after = recorder();
    // The readers pick where to start from the clock alone (main.ts gives none), so they read
    // what came while they were down instead of only what comes next.
    start(streams, after.readers);
    // What was handled before comes again: its handler drops a seen event id (tournament_seen).
    await expect
      .poll(() => after.got.map((g) => g.type).sort(), { timeout: 3000 })
      .toEqual(["bot.voice_members.moved", "matches.match.scored", "matches.run.locked"]);
  });

  it("a restart reads back no further than the handlers remember seen events", () => {
    const now = new Date("2026-12-28T12:00:00Z");
    const [ms, seq] = replayFrom(now).split("-").map(Number);
    expect(seq).toBe(0);
    expect(now.getTime() - (ms ?? 0)).toBeGreaterThan(0);
    // A replayed event was handled after its stream time, so its seen row is still kept.
    expect(now.getTime() - (ms ?? 0)).toBeLessThan(SEEN_KEEP_MS);
  });
});
