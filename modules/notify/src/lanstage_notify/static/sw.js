// The hostname's one service worker (D22 A of the App track's plan; contracts/notify.md, Web
// Push): a hostname keeps one worker per scope, so admin's offline page and the hub's alerts share
// this one at scope `/`. Admin keeps its own part by this import, and every organiser page
// registers this file too, or each registration would replace the other.
importScripts("/admin/static/sw.js");

// In a block: an imported classic script shares the worker's top-level names, so a name admin's
// script declares would make this one fail to load.
{
  const NEWS = "/notify/news";
  // What a page last saw of the event: its name and each topic's words on the bell page (alerts.js
  // keeps it). Only an id travels through the push service, so this is all there is to show when
  // the details cannot load (E6 A): off-site in `venue_only`, or with no network.
  const TEXTS_CACHE = "lanstage-alerts";
  const TEXTS = "/notify/alerts-texts";

  const pathOf = (url) =>
    typeof url === "string" && url.startsWith("/") && !url.startsWith("//") ? url : NEWS;

  async function texts() {
    try {
      const answer = await (await caches.open(TEXTS_CACHE)).match(TEXTS);
      return answer ? await answer.json() : {};
    } catch {
      return {};
    }
  }

  async function details(id) {
    if (typeof id !== "string" || id === "") return undefined;
    try {
      const answer = await fetch(`/api/notify/notifications/${encodeURIComponent(id)}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      return answer.ok ? await answer.json() : undefined;
    } catch {
      return undefined;
    }
  }

  async function show(data) {
    let payload = {};
    try {
      payload = data ? data.json() : {};
    } catch {
      payload = {};
    }
    const found = await details(payload.id);
    const words = await texts();
    const topic = (words.topics ?? {})[payload.topic];
    const title = found?.title || words.event || "News";
    const body = found
      ? found.body || ""
      : `${topic ? `${topic}: news` : "News"} for you. Open it to read more.`;
    const options = {
      body,
      tag: typeof payload.id === "string" ? payload.id : undefined,
      data: { url: pathOf(found?.url) },
    };
    if (words.icon) options.icon = words.icon;
    return self.registration.showNotification(title, options);
  }

  self.addEventListener("push", (event) => event.waitUntil(show(event.data)));

  // The page keeps this browser's subscription here too (alerts.js): the worker cannot read the
  // page's own storage, and a rotation can come while no page is open.
  const KEPT = "/notify/alerts-subscription";

  async function kept() {
    try {
      const answer = await (await caches.open(TEXTS_CACHE)).match(KEPT);
      const value = answer ? await answer.json() : null;
      return value && typeof value.id === "string" && typeof value.token === "string"
        ? value
        : null;
    } catch {
      return null;
    }
  }

  async function serverKey(old) {
    const key = old?.options?.applicationServerKey;
    if (key) return key;
    const answer = await fetch("/api/notify/push-key", { credentials: "same-origin" });
    return (await answer.json()).vapid_public_key; // base64url, as subscribe() takes it
  }

  // The browser rotated its push subscription (an expired one, or keys the push service
  // renewed): the same subscription at the event goes on at the new endpoint, with its owner and
  // switches, so its alerts go on (#1578).
  async function moveTo(event) {
    const sub = await kept();
    if (!sub) return;
    const push =
      event.newSubscription ??
      (await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: await serverKey(event.oldSubscription),
      }));
    const moved = await fetch(`/api/notify/subscriptions/${encodeURIComponent(sub.id)}`, {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "content-type": "application/json", authorization: `Bearer ${sub.token}` },
      body: JSON.stringify({ push: push.toJSON() }),
    });
    if (moved.status === 404) await anew(sub, push);
  }

  // The old one is gone at the event: an alert to the expired endpoint got 404 or 410 before the
  // browser said it rotated, and Notify dropped the row. This browser subscribes anew (a session
  // makes it the member's; the page's claim does on the next signed-in visit), and alerts.js takes
  // the new id and token over from the one it replaces, the first the page may still hold. When
  // the event refuses, the page learns its alerts are off.
  async function anew(sub, push) {
    const replaces = sub.replaces ?? sub.id;
    const made = await fetch("/api/notify/subscriptions", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ push: push.toJSON() }),
    });
    const fresh = made.ok ? await made.json() : null;
    const value = fresh
      ? { id: fresh.id, token: fresh.subscription_token, kind: fresh.kind, replaces }
      : { gone: replaces };
    await (await caches.open(TEXTS_CACHE)).put(KEPT, Response.json(value));
  }

  self.addEventListener("pushsubscriptionchange", (event) =>
    event.waitUntil(moveTo(event).catch(() => undefined)),
  );

  self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const url = new URL(pathOf(event.notification.data?.url), self.location.origin).href;
    const open = async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const same = windows.find((w) => w.url === url && "focus" in w);
      if (same) return same.focus();
      return self.clients.openWindow(url);
    };
    event.waitUntil(open());
  });
}
