/// <reference lib="dom" />
/**
 * Revoke the key on Food's Integrations asks on the page first (#1671): a revoked key is gone, so
 * there is nothing an Undo could keep. The shell's undo.js (served by admin, here from
 * packages/ui) draws the question; kept, the key stays; done, it is revoked. A Finnish event's
 * page asks in Finnish.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type pg from "pg";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { HOSTS, serve, signedIn } from "./browser.js";
import type { Served } from "./browser.js";
import { launch } from "./chromium.js";
import { DATABASE_URL, freshDatabase, json, world } from "./helpers.js";
import type { World } from "./helpers.js";

const browser: Browser | undefined = DATABASE_URL === undefined ? undefined : await launch(HOSTS);
const undo = readFileSync(createRequire(import.meta.url).resolve("@lanstage/ui/undo.js"), "utf8");

describe.skipIf(browser === undefined)("revoking the reader's key asks first", () => {
  let pool: pg.Pool;
  let w: World;
  let s: Served;

  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await browser?.close();
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE pizza_reader_keys, pizza_idempotency, pizza_tenants");
    w = await world(pool);
    await w.call("integrator", "PUT", "/api/pizza/reader/key", {
      api_key: "sk-ant-demo-key-0000wxyz",
    });
    s = await serve(w);
    return () => s.close();
  });

  const keySet = async () =>
    (json(await w.call("integrator", "GET", "/api/pizza/reader/key")) as { set: boolean }).set;

  async function integrations(lang?: string): Promise<Page> {
    if (browser === undefined) throw new Error("the suite runs only with a browser");
    // Organiser pages speak the event's language, never the person's own.
    if (lang !== undefined) w.languages.set("demo", lang);
    const context = await signedIn(browser, s, "integrator", 1280);
    await context.route("**/admin/static/undo.js", (route) =>
      route.fulfill({ contentType: "text/javascript", body: undo }),
    );
    const page = await context.newPage();
    await page.goto(`${s.origin}/pizza/integrations`);
    return page;
  }

  it("keeps the key when kept", async () => {
    const page = await integrations();
    await page.getByRole("button", { name: "Revoke the key" }).click();
    await page.getByRole("button", { name: "Keep the key" }).click();
    await page.waitForTimeout(300);
    expect(await keySet()).toBe(true);
    await page.context().close();
  });

  it("revokes it once asked", async () => {
    const page = await integrations();
    await page.getByRole("button", { name: "Revoke the key" }).click();
    await expect
      .poll(() => page.locator(".lanstage-ask").getByText("Revoke the key?").count())
      .toBe(1);
    await page.locator(".lanstage-ask").getByRole("button", { name: "Revoke the key" }).click();
    await expect.poll(keySet).toBe(false);
    await page.context().close();
  });

  it("asks in Finnish on the Finnish page", async () => {
    const page = await integrations("fi");
    await page.getByRole("button", { name: "Poista avain" }).click();
    await expect
      .poll(() => page.locator(".lanstage-ask").getByText("Poistetaanko avain?").count())
      .toBe(1);
    await page.locator(".lanstage-ask").getByRole("button", { name: "Pidä avain" }).click();
    expect(await keySet()).toBe(true);
    await page.context().close();
  });
});
