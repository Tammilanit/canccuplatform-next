// Pizza's API for the shots that need an order (the Food pages' group, scripts/demo-screenshots-
// pizza.mjs, and Now's seed, scripts/demo-screenshots-now-seed.mjs): calls as the CI session,
// ordering on, and opening an order.
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import {
  DEMO_HOST,
  SCREEN,
  SESSION,
  expect,
} from "../modules/screen/test/stack/client.mjs";

// The platform's hostname and its superadmin (deploy/compose.ci.yml), who may read a part's log.
const SUPERADMIN = { host: "superadmin.localhost", cookie: "lanstage_session=demo-superadmin" };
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

/** Pizza's last log lines, through admin's platform API (contracts/admin.md, ops's logs). */
async function pizzaLog() {
  const r = await api("GET", "/api/admin/platform/parts/pizza/logs", undefined, SUPERADMIN.cookie, SUPERADMIN.host); // prettier-ignore
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  return r.body.lines;
}

/**
 * Waits until Pizza holds ordering on. Pizza learns it from admin's settings.changed event: an
 * order opened before then is refused, and the Now shots failed whole when it came late (#1642).
 * When it does not come, Pizza's log goes into the run's output to say why.
 */
export async function waitForOrdering({
  seconds = 30,
  holds = async () => startOffered(await api("GET", "/pizza/")),
  lines = pizzaLog,
  pause = sleep,
  print = console.log,
} = {}) {
  for (let i = 0; i < seconds; i++) {
    if (await holds()) return;
    await pause(1000);
  }
  try {
    const log = await lines();
    print("Pizza's last log lines:");
    for (const { at, text } of log) print(`  ${at} ${text}`);
  } catch (err) {
    print(`Pizza's log could not be read: ${err.message}`);
  }
  throw new Error(`Pizza did not take ordering on within ${seconds} s (its log is above)`);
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
