/**
 * A player's Remove on a session's page waits 10 s with Undo (#1675, as #1603 elsewhere), in
 * Chromium with the shell's undo.js on the module's own page: nothing goes before the time is up,
 * nothing on Undo, and the player is out once it is. The page and its form go through the app.
 */
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import type pg from "pg";
import type { Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { launch } from "./chromium.js";
import { DATABASE_URL, TRUNCATE, createSession, freshDatabase, signUp, world } from "./helpers.js";
import type { World } from "./helpers.js";

const browser = DATABASE_URL === undefined ? undefined : await launch();
const undo = readFileSync(createRequire(import.meta.url).resolve("@lanstage/ui/undo.js"), "utf8");

let pool: pg.Pool;
let w: World;
let server: Server;
let session = "";

/** The lead's browser on the app: the page's `/tournament/` prefix goes, as Caddy strips it. */
function serve(): Promise<string> {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      void (async () => {
        if (req.url === "/admin/static/undo.js") {
          res.writeHead(200, { "content-type": "text/javascript" });
          return void res.end(undo);
        }
        const r = await w.app.inject({
          method: req.method as "GET" | "POST",
          url: (req.url ?? "/").replace(/^\/tournament/, ""),
          headers: {
            host: "demo.test",
            cookie: "lanstage_session=lead",
            ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}),
          },
          payload: Buffer.concat(chunks),
        });
        const location = r.headers.location;
        res.writeHead(r.statusCode, {
          "content-type": r.headers["content-type"] ?? "text/plain",
          ...(location === undefined ? {} : { location }),
        });
        res.end(r.rawPayload);
      })();
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`);
    });
  });
}

const signedUp = async () =>
  (await w.call("lead", "GET", `/api/tournament/sessions/${session}`)).json<{
    session: { registered_count: number };
  }>().session.registered_count;

const suite = "a player's Remove waits 10 s with Undo (#1675)";
describe.skipIf(browser === undefined)(suite, { timeout: 30_000 }, () => {
  let origin = "";
  beforeAll(async () => {
    pool = await freshDatabase();
    origin = await serve();
  });
  afterAll(async () => {
    server.close();
    await browser?.close();
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    session = (await createSession(w)).id;
    await signUp(w, session, "p1");
  });

  async function tapRemove(): Promise<Page> {
    if (browser === undefined) throw new Error("the suite runs only with a browser");
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.clock.install();
    await page.goto(`${origin}/tournament/crew/sessions/${session}`);
    await page.locator('label[for="trn-side-people"]').click();
    await page.locator(".trn-person").getByRole("button", { name: "Remove" }).click();
    return page;
  }

  it("removes the player once the time is up, and not before", async () => {
    expect(await signedUp()).toBe(1);
    const page = await tapRemove();
    await page.clock.runFor(9000);
    expect(await signedUp()).toBe(1);
    await page.clock.runFor(1500);
    await page.waitForURL(/done=/);
    expect(await signedUp()).toBe(0);
    await page.close();
  });

  it("removes nobody on Undo", async () => {
    const page = await tapRemove();
    await page.locator(".lanstage-undo__button").click();
    await page.clock.runFor(30000);
    expect(await signedUp()).toBe(1);
    await page.close();
  });
});
