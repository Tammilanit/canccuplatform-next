// Pizza's API for the shots that need an order (the Food pages' group, scripts/demo-screenshots-
// pizza.mjs, and Now's seed, scripts/demo-screenshots-now-seed.mjs): calls as the CI session,
// ordering on, and opening an order.
import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { request } from "node:http";
import {
  DEMO_HOST,
  SCREEN,
  SESSION,
  expect,
} from "../modules/screen/test/stack/client.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * A pizza API call as the CI session (or `cookie`'s person) through Caddy (SCREEN is Caddy's
 * address here), each write with a fresh `Idempotency-Key`; a string body is the menu CSV, a
 * Buffer a PNG photo. A page answers its HTML as the body.
 */
export function api(method, path, body, cookie = SESSION, host = DEMO_HOST) {
  return new Promise((resolve, reject) => {
    const csv = typeof body === "string";
    const png = Buffer.isBuffer(body);
    const payload =
      body === undefined ? undefined : csv || png ? body : JSON.stringify(body);
    const req = request(
      {
        ...SCREEN,
        method,
        path,
        timeout: 10_000,
        headers: {
          host,
          cookie,
          ...(method === "GET"
            ? {}
            : { "idempotency-key": randomBytes(12).toString("base64url") }),
          ...(payload === undefined
            ? {}
            : { "content-type": png ? "image/png" : csv ? "text/csv" : "application/json" }),
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (text += c));
        res.on("end", () => {
          const html = /^text\/html/.test(res.headers["content-type"] ?? "");
          resolve({
            status: res.statusCode,
            body: text ? (html ? text : JSON.parse(text)) : null,
          });
        });
      },
    );
    req.on("timeout", () =>
      req.destroy(new Error(`${method} ${path} timed out`)),
    );
    req.on("error", reject);
    req.end(payload);
  });
}

/** Whether Pizza holds ordering on: its Food page offers the CI session, a member, a new order. */
export const startOffered = (page) =>
  page.status === 200 && typeof page.body === "string" && page.body.includes('href="/pizza/start"');

/**
 * Tells scripts/demo-screenshots that Pizza never took ordering on: it then prints Pizza's log
 * (docker compose logs) after the pass. The wrapper, not this script, reads it, because the main
 * pass runs before any superadmin session exists on a fresh stack (#1647). Without the wrapper's
 * file (a script run by hand) nothing is flagged.
 */
export async function flagLate(file = process.env.LANSTAGE_PIZZA_LATE) {
  if (file) await writeFile(file, "pizza\n");
}

/**
 * Waits until Pizza holds ordering on. Pizza learns it from admin's settings.changed event: an
 * order opened before then is refused, and the Now shots failed whole when it came late (#1642).
 */
export async function waitForOrdering({
  seconds = 30,
  holds = async () => startOffered(await api("GET", "/pizza/")),
  pause = sleep,
  flag = flagLate,
} = {}) {
  for (let i = 0; i < seconds; i++) {
    if (await holds()) return;
    await pause(1000);
  }
  await flag();
  throw new Error(`Pizza did not take ordering on within ${seconds} s (its log follows the pass)`);
}

/** Ordering on in admin (the demo profile has it off, events/demo/profile.yaml), and in Pizza. */
export async function orderingOpen() {
  const now = expect(
    await api("GET", "/api/admin/settings/pizza"),
    200,
    "the pizza settings",
  ).body;
  if (now.values.ordering_open !== true) {
    expect(
      await api("PUT", "/api/admin/settings/pizza", {
        settings_version: now.settings_version,
        values: { ...now.values, ordering_open: true },
      }),
      200,
      "turning ordering on",
    );
  }
  await waitForOrdering();
}

export async function openOrder(body) {
  for (let tries = 1; ; tries++) {
    const res = await api("POST", "/api/pizza/orders", body);
    const closed = res.status === 403 && res.body?.error?.code === "ordering_closed";
    if (!closed || tries === 20) return res;
    await sleep(500);
  }
}
