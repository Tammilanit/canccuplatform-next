/** Tournament's games reads (src/games.ts) against a real HTTP server that misbehaves. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { ServiceIdentity } from "@lanstage/kit";
import { httpGames } from "../src/games.js";
import { SERVICE_KEY } from "./helpers.js";

const service = new ServiceIdentity({ module: "tournament", key: SERVICE_KEY });

/** Headers and half a body, then the socket goes: no 'end' ever comes. */
async function cutAfterHeaders(): Promise<{ url: string; close: () => void }> {
  const cut = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.write('{"games": [');
    setTimeout(() => res.socket?.destroy(), 20);
  });
  await new Promise<void>((r) => cut.listen(0, "127.0.0.1", r));
  const port = String((cut.address() as AddressInfo).port);
  return { url: `http://127.0.0.1:${port}`, close: () => cut.close() };
}

describe("the games reads", () => {
  // The links read is the one on the person's cookie and the event's Host (getJson), which
  // node:http makes: its timeout goes with the socket, so a cut connection must answer itself.
  it("a game's links from a games that closes after its headers is null, never a hang", async () => {
    const cut = await cutAfterHeaders();
    try {
      const games = httpGames(cut.url, service);
      expect(await games.links("demo.example.org", "lanstage_session=s", "g_1")).toBeNull();
    } finally {
      cut.close();
    }
  }, 2000);

  it("the catalogue from a games that closes after its headers is null, never a hang", async () => {
    const cut = await cutAfterHeaders();
    try {
      expect(await httpGames(cut.url, service).catalogue("demo")).toBeNull();
    } finally {
      cut.close();
    }
  }, 2000);
});
