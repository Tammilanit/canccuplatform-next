/** Tournament's games reads (src/games.ts) against a real HTTP server that misbehaves. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { httpGames } from "../src/games.js";

describe("the games reads", () => {
  it("a games that closes the connection after its headers is null, never a hang", async () => {
    // Headers and half a body, then the socket goes: no 'end' ever comes.
    const cut = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.write('{"games": [');
      setTimeout(() => res.socket?.destroy(), 20);
    });
    await new Promise<void>((r) => cut.listen(0, "127.0.0.1", r));
    const games = httpGames(`http://127.0.0.1:${String((cut.address() as AddressInfo).port)}`);
    try {
      expect(await games.catalogue("demo.example.org")).toBeNull();
    } finally {
      cut.close();
    }
  }, 2000);
});
