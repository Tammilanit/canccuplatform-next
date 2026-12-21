/**
 * The container's exit (#1339 follow-up): the event loops stop before the stores they read from,
 * so a read that fails as its connection quits logs nothing, and a dependency that never answers
 * cannot hold the exit past the grace.
 */
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { shutdown } from "../src/shutdown.js";
import { xadd } from "../ci/bus.mjs";

describe("shutdown", () => {
  it("closes the server, then the loops, before any store", async () => {
    const order: string[] = [];
    const closer = (name: string) => () => {
      order.push(name);
      return Promise.resolve();
    };
    await shutdown({
      timers: [],
      app: { close: closer("app") },
      loops: [closer("platform loop"), closer("tenant loop")],
      rest: [closer("store"), closer("pool")],
      graceMs: 1000,
    });
    expect(order).toEqual(["app", "platform loop", "tenant loop", "store", "pool"]);
  });

  it("stops waiting for a store that never answers after the grace", async () => {
    const started = Date.now();
    await shutdown({
      timers: [],
      app: { close: () => Promise.resolve() },
      loops: [],
      rest: [() => new Promise<void>(() => undefined)],
      graceMs: 100,
    });
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe("the stack checks' XADD", () => {
  it("fails on a Valkey that takes the connection and never answers", async () => {
    const silent = createServer(() => undefined);
    await new Promise<void>((r) => silent.listen(0, "127.0.0.1", r));
    const { port } = silent.address() as AddressInfo;
    try {
      await expect(
        xadd("demo", "pizza", "pizza.order.ready", {}, { host: "127.0.0.1", port, timeoutMs: 200 }),
      ).rejects.toThrow("XADD timed out");
    } finally {
      silent.close();
    }
  });
});
