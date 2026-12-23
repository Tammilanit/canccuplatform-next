/** The Games pages' reads as the person (src/person.ts) against a real HTTP server: Notify and the
 * bot know the event only by the Host header, and the person by their cookie. */
import { createServer } from "node:http";
import type { IncomingHttpHeaders, Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLogger } from "@lanstage/kit";
import { httpPerson } from "../src/person.js";

const seen: { method: string; url: string; headers: IncomingHttpHeaders }[] = [];
let server: Server;
let base = "";

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers });
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/notify/me/follows")
      res.end(
        JSON.stringify({
          follows: [
            { topic: "game", entity_id: "g_100000000000000002" },
            { topic: "food", entity_id: "x" },
          ],
        }),
      );
    else if (req.url?.startsWith("/api/bot/presence/playing"))
      res.end(
        JSON.stringify({
          available: true,
          games: [
            {
              game_id: "g_100000000000000002",
              player_count: 5,
              // #1494: everyone playing by their nick on the event's Discord, signed in or not.
              players: [],
              names: ["Juno", "nightowl"],
            },
          ],
        }),
      );
    else {
      res.statusCode = 201;
      res.end("{}");
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(() => {
  server.close();
});

const person = () => httpPerson({ botUrl: base, notifyUrl: base, log: createLogger("games") });
const asker = { host: "demo.example.org", cookie: "lanstage_session=abc" };

describe("the person's reads", () => {
  it("reads the follows on the event's hostname with the person's cookie", async () => {
    expect(await person().follows(asker)).toEqual(new Set(["g_100000000000000002"]));
    expect(seen.at(-1)?.headers.host).toBe("demo.example.org");
    expect(seen.at(-1)?.headers.cookie).toBe("lanstage_session=abc");
  });

  it("follows and unfollows through Notify", async () => {
    expect(await person().follow(asker, "g_100000000000000007", true)).toBe(true);
    expect(seen.at(-1)).toMatchObject({
      method: "PUT",
      url: "/api/notify/me/follows/game/g_100000000000000007",
    });
    await person().follow(asker, "g_100000000000000007", false);
    expect(seen.at(-1)?.method).toBe("DELETE");
    expect(seen.at(-1)?.headers.host).toBe("demo.example.org");
  });

  it("reads who plays a game from the bot", async () => {
    expect(await person().players(asker, "g_100000000000000002")).toEqual({
      names: ["Juno", "nightowl"],
      count: 5,
    });
    expect(seen.at(-1)?.headers.host).toBe("demo.example.org");
  });

  it("a module that does not answer is null", async () => {
    const down = httpPerson({
      botUrl: "http://127.0.0.1:1",
      notifyUrl: "http://127.0.0.1:1",
      log: createLogger("games"),
    });
    expect(await down.follows(asker)).toBeNull();
    expect(await down.players(asker, "g_1")).toBeNull();
    expect(await down.follow(asker, "g_1", true)).toBe(false);
  });

  it("a module that closes the connection after its headers is null, never a hang", async () => {
    // Headers and half a body, then the socket goes: no 'end' ever comes.
    const cut = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.write('{"follows": [');
      setTimeout(() => res.socket?.destroy(), 20);
    });
    await new Promise<void>((r) => cut.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${String((cut.address() as AddressInfo).port)}`;
    const p = httpPerson({ botUrl: url, notifyUrl: url, log: createLogger("games") });
    try {
      expect(await p.follows(asker)).toBeNull();
      expect(await p.hearing(asker)).toBeNull();
    } finally {
      cut.close();
    }
  }, 2000);
});
