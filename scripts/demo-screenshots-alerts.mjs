// Alerts (group `notify`; #1558, the App track's drawings ask-390, bell-390 and bell-1280) for
// scripts/demo-screenshots.mjs. First the whole way, on the stack's `localhost` hostname, which
// browsers count as secure: a guest turns alerts on from Now's card and our question, the crew
// delays an item and announces it, and within 10 s the alert is in the guest's news, the
// hostname's worker shows it from its details, and it opens the item's page. Only the push
// service is a stand-in: the browser's would need the internet, so the page's subscription names
// one that does not answer, and the push itself is handed to the worker as the browser would.
// Then the bell page, Now's card and the question, at phone and desk width, in the default look
// and in Synthwave, the drawings' theme, and the bell's count on Games, Food and Play (#1578).
import { SESSION, expect } from "../modules/screen/test/stack/client.mjs";
import { LOOKS, scheduleListed, scheduleShots, wear } from "./demo-screenshots-schedule.mjs";
import { DESK, PHONE, firstLine } from "./demo-screenshots-shot.mjs";

/** The acceptance criterion's time: the crew's delay to the alert in the news. */
export const ALERT_WITHIN_MS = 10_000;
/** Opens the question; waits for the bell's count (#1578: on every page with the menu). */
const ASK = "ask";
const COUNT = "count";
/** [name, path, viewport, cookie, the words the page must show, ASK, COUNT or nothing]. */
const LISTED = [
  ["news-phone", "/notify/news", PHONE, SESSION, ["What we tell you about", "Your own things"], null], // prettier-ignore
  ["news-guest-phone", "/notify/news", PHONE, null, ["/admin/sign-in?next=%2Fnotify%2Fnews"], null], // prettier-ignore
  ["news", "/notify/news", DESK, SESSION, ["What we tell you about", "Your own things"], null],
  ["alerts-ask-phone", "/", PHONE, null, ["Get alerts from"], ASK],
  // The card alone: Turn on beside its words, as ask-390 draws it (#1578).
  ["alerts-card-phone", "/", PHONE, null, ["Know when plans change"], null],
  ["alerts-card", "/", DESK, null, ["Know when plans change"], null],
  ...[["games", "/games/"], ["food", "/pizza/"], ["play", "/notify/play"]].flatMap(([page, path]) => [
    [`bell-${page}-phone`, path, PHONE, SESSION, [], COUNT],
    [`bell-${page}`, path, DESK, SESSION, [], COUNT],
  ]),
];
export const SHOTS = LOOKS.flatMap(([look, preset]) =>
  LISTED.map(([name, ...rest]) => [name.replace(/^(news|alerts|bell)/, `$1${look}`), ...rest, preset]), // prettier-ignore
);

/** The notify group's hub pages, Schedule's and then the alerts', as the run lists and takes them. */
export const notifyListed = (at) => [...scheduleListed(at), ...alertsListed(at)];

export async function notifyShots(run) {
  await scheduleShots(run);
  await alertsShots(run);
}

export function alertsListed(at) {
  const lines = SHOTS.map(
    ([name, path, { width, height }]) => `  ${name}.png  ${at(path)}  (${width}×${height})`,
  );
  lines.push(`  (no PNG)  ${at("/")}  a guest turns alerts on; a delay reaches the news within ${ALERT_WITHIN_MS / 1000} s`); // prettier-ignore
  return lines;
}

const time = (m) => new Date(Date.now() + m * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");

/** The browser's push service, which would need the internet: a subscription of its shape. */
function standInPush() {
  let made = null;
  const b64 = (bytes) =>
    btoa(String.fromCharCode(...new Uint8Array(bytes)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  PushManager.prototype.getSubscription = async function () {
    return made;
  };
  PushManager.prototype.subscribe = async function () {
    const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]); // prettier-ignore
    const keys = {
      p256dh: b64(await crypto.subtle.exportKey("raw", pair.publicKey)),
      auth: b64(crypto.getRandomValues(new Uint8Array(16))),
    };
    const endpoint = `https://push.invalid.example/${crypto.randomUUID()}`;
    made = {
      endpoint,
      toJSON: () => ({ endpoint, expirationTime: null, keys }),
      unsubscribe: async () => ((made = null), true),
    };
    return made;
  };
}

/** The worker's registration id, which the browser's own push hand-over names; null until seen. */
function registrationOf(cdp, scope) {
  const seen = { id: null };
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    const found = registrations.find((r) => r.scopeURL === scope && !r.isDeleted);
    if (found) seen.id = found.registrationId;
  });
  return seen;
}

async function theWholeWay({ demo, at }) {
  const origin = new URL(at("/")).origin;
  // Chromium's headless shell, which takes the shots, refuses notifications to every page: the
  // whole way needs the full browser, headless.
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    return await theWholeWayIn(browser, origin, at, demo);
  } finally {
    await browser.close();
  }
}

async function theWholeWayIn(browser, origin, at, demo) {
  const context = await browser.newContext({ viewport: PHONE });
  let item;
  let page;
  try {
    await context.grantPermissions(["notifications"], { origin });
    await context.addInitScript(standInPush);
    page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const registered = registrationOf(cdp, `${origin}/`);
    await cdp.send("ServiceWorker.enable");
    await page.goto(at("/"));
    await page.getByRole("button", { name: "Turn on", exact: true }).click();
    await page.getByRole("button", { name: "Turn on alerts" }).click();
    await page.waitForFunction(() => localStorage.getItem("lanstage-alerts") !== null, null, { timeout: 10_000 }); // prettier-ignore
    const { token } = JSON.parse(await page.evaluate(() => localStorage.getItem("lanstage-alerts"))); // prettier-ignore
    for (let i = 0; registered.id === null && i < 40; i++) await page.waitForTimeout(250);
    if (registered.id === null) throw new Error("the hostname's worker was never registered");
    const registrationId = registered.id;

    const body = { title: "Alerts check", kind: "activity", starts_at: time(30), ends_at: time(60), visibility: "public" }; // prettier-ignore
    item = expect(await demo.call("POST", "/api/agenda/items", { body }), 201, "the item").body;
    const delay = { revision: item.revision, minutes: 10, following: false, announce: true };
    const delayed = await demo.call("POST", `/api/agenda/items/${item.id}/delay`, { body: delay });
    item.revision = expect(delayed, 200, "delaying the item").body.items[0].revision;
    const since = Date.now();
    let alert;
    while (alert === undefined && Date.now() - since < ALERT_WITHIN_MS) {
      const news = await page.evaluate(async (t) => {
        const r = await fetch("/api/notify/inbox", { headers: { authorization: `Bearer ${t}` } });
        return r.ok ? (await r.json()).notifications : [];
      }, token);
      // By the item's page: an earlier run's alert of the same words may still be in the news.
      alert = news.find((n) => n.url === `/notify/schedule/${item.id}`);
      if (alert === undefined) await page.waitForTimeout(250);
    }
    if (alert === undefined) throw new Error(`no alert in the news within ${ALERT_WITHIN_MS / 1000} s`); // prettier-ignore
    const took = Date.now() - since;

    // The push as the browser hands it over: the worker loads its details and shows them.
    const data = JSON.stringify({ v: 1, id: alert.id, topic: alert.topic, urgent: false });
    await cdp.send("ServiceWorker.deliverPushMessage", { origin, registrationId, data });
    let note;
    for (let i = 0; note === undefined && i < 40; i++) {
      [note] = await page.evaluate(async () => {
        const found = await (await navigator.serviceWorker.ready).getNotifications();
        return found.map((n) => ({ title: n.title, url: n.data?.url }));
      });
      if (note === undefined) await page.waitForTimeout(250);
    }
    if (note === undefined) throw new Error("the worker showed no notification");
    if (note.title !== "Alerts check moved" || note.url !== `/notify/schedule/${item.id}`)
      throw new Error(`the worker showed ${JSON.stringify(note)}`);

    // The news on the bell page opens the item's page.
    await page.goto(at("/notify/news"));
    await page.locator(`a.lanstage-news__open[href="/notify/schedule/${item.id}"]`).first().click();
    await page.waitForURL(`**/notify/schedule/${item.id}`, { timeout: 10_000 });
    console.log(`ok   alerts: a guest's alert was in the news ${took} ms after the delay, shown by the worker and opened the item`); // prettier-ignore
  } finally {
    // The run's subscription goes with its own token, as a guest's own delete.
    const held = await page?.evaluate(() => localStorage.getItem("lanstage-alerts")).catch(() => null); // prettier-ignore
    if (held) {
      const { id, token } = JSON.parse(held);
      await page.evaluate(
        ([i, t]) => fetch(`/api/notify/subscriptions/${i}`, { method: "DELETE", headers: { authorization: `Bearer ${t}` } }), // prettier-ignore
        [id, token],
      ).catch(() => undefined);
    }
    if (item !== undefined)
      await demo.call("DELETE", `/api/agenda/items/${item.id}?revision=${item.revision}`);
    await context.close();
  }
}

export async function alertsShots({ demo, shot, fail, browser, at }) {
  try {
    await theWholeWay({ demo, at });
  } catch (err) {
    fail(`alerts: the whole way: ${firstLine(err)}`);
  }
  for (const [, preset] of LOOKS) {
    let putBack = async () => undefined;
    try {
      putBack = await wear(demo, preset);
      for (const [name, path, viewport, cookie, words, mode] of SHOTS.filter((s) => s[6] === preset)) { // prettier-ignore
        await shot(name, path, viewport, cookie, {
          ready: async (page) => {
            await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => undefined);
            // The headless shell that takes the shots refuses notifications outright, which the
            // card shows as blocked: drawn as for a browser that was never asked.
            await page.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "default" })); // prettier-ignore
            // The bell counts news after the bell page's last visit: this browser never paid one,
            // and the whole way above left the member an alert at least.
            if (mode === COUNT) await page.addInitScript(() => localStorage.removeItem("lanstage-news-seen")); // prettier-ignore
            await page.reload();
            await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => undefined);
            if (mode === ASK) await page.getByRole("button", { name: "Turn on", exact: true }).click(); // prettier-ignore
            if (mode === COUNT) {
              const count = page.locator(".lanstage-hubbell__count");
              await count.waitFor({ timeout: 5000 }).catch(() => undefined);
              if (!(await count.isVisible())) throw new Error(`${name} shows no count on the bell`);
            }
            const html = await page.content();
            for (const w of words) if (!html.includes(w)) throw new Error(`${name} does not show ${w}`);
          },
        });
      }
    } catch (err) {
      fail(`alerts${preset ? ` in ${preset[0]}` : ""}: ${firstLine(err)}`);
    } finally {
      await putBack().catch((err) => fail(`alerts: ${firstLine(err)}`));
    }
  }
}
