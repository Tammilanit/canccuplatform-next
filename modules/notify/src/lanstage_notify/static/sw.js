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
    // The page's words, in its language, as alerts.js kept them (#1601); English without them.
    const say = words.say ?? {};
    const title = found?.title || words.event || say.news || "News";
    const fallback = topic
      ? (say.topic_news ?? "{topic}: news for you. Open it to read more.").replace("{topic}", topic)
      : (say.news_for_you ?? "News for you. Open it to read more.");
    const body = found ? found.body || "" : fallback;
    const options = {
      body,
      tag: typeof payload.id === "string" ? payload.id : undefined,
      data: { url: pathOf(found?.url) },
    };
    if (words.icon) options.icon = words.icon;
    return self.registration.showNotification(title, options);
  }

  // The number on the app's icon (L4 A): the pages count the unread news and keep it here
  // (bell.js); a push adds one until a page counts again.
  const BADGE = "/notify/badge";

  async function badge() {
    if (!("setAppBadge" in self.navigator)) return;
    const cache = await caches.open(TEXTS_CACHE);
    let n = 0;
    try {
      n = Number((await (await cache.match(BADGE))?.json())?.n) || 0;
    } catch {
      n = 0;
    }
    await cache.put(BADGE, Response.json({ n: n + 1 }));
    await self.navigator.setAppBadge(n + 1);
  }

  self.addEventListener("push", (event) =>
    event.waitUntil(Promise.all([show(event.data), badge().catch(() => undefined)])),
  );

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

  // Offline (D19 A, E1 A of the App track's plan, #1559): Now, the schedule and the news as this
  // browser last saw them, with what they load, marked with the time they were seen. Only answers
  // the server marks `x-lanstage-offline: keep` are kept (hub_frame.OFFLINE); one marked `closed`
  // (the event is closed to this reader, E14 A) takes the copy's place, so offline it says so too
  // (#1582); an answer without either drops the copy. The network always comes
  // first, and nothing else is ever answered from here. Signing out deletes this cache, as it
  // holds a person's own page (admin's Clear-Site-Data "storage").
  const HUB = "lanstage-hub";
  const KEPT_PAGES = ["/", "/notify/schedule", "/notify/news"];
  // What those pages load: Notify's files, the event's look and fonts, its logo. Admin's worker
  // keeps its own files (ASSETS there), which this must not answer too.
  const LOADS = /^\/(notify\/static\/|theming\/(current\/tokens\.css$|logo$|fonts\/|a\/))/;
  const SEEN_AT = "x-lanstage-seen-at";

  const pathOfUrl = (url) => {
    try {
      return new URL(url).pathname;
    } catch {
      return "";
    }
  };

  async function keep(path, answer) {
    const cache = await caches.open(HUB);
    const how = answer.headers.get("x-lanstage-offline");
    if (how !== "keep" && how !== "closed") return cache.delete(path);
    const headers = { "content-type": "text/html; charset=utf-8", [SEEN_AT]: String(Date.now()) };
    await cache.put(path, new Response(await answer.text(), { headers }));
  }

  /** The kept page with the mark of 17-states.svg first in its <main>, in this device's time.
   * The <main> loses its tag: live.js would send it, and an unchanged page's 304 would leave
   * the mark up once the network is back. Without it the first read online redraws <main>.
   * A front door (the closed answer, ui.front_page) has no <main>: the mark leads its body. */
  function marked(html, seenAt) {
    // The device's clock, in the kept page's language (`<html lang>`), not the device's locale:
    // Finnish writes 18.40 (#1604), as the kits' clock does.
    const time = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(seenAt));
    const finnish = /^\s*(?:<!doctype[^>]*>\s*)?<html\b[^>]*\slang="fi"/i.test(html);
    // The page's own words, in its language and already escaped (hub_frame.offline_words, #1601).
    const said = /<template data-lanstage-offline data-title="([^"]*)" data-line="([^"]*)"/.exec(html);
    const title = (said?.[1] ?? "Offline, showing {time}").replace("{time}", finnish ? time.replace(":", ".") : time); // prettier-ignore
    const line = said?.[2] ?? "Alerts and check-in need the network.";
    const mark =
      '<div class="lanstage-offline" role="status">' +
      `<b class="lanstage-offline__title">${title}</b>` +
      `<span class="lanstage-offline__line">${line}</span></div>`;
    if (/<main\b/.test(html)) {
      return html.replace(/<main\b[^>]*>/, (open) => open.replace(/\sdata-etag=("[^"]*"|'[^']*')/, "") + mark);
    }
    return html.replace(/<body\b[^>]*>/, (open) => open + mark);
  }

  async function offline(path) {
    const kept = await (await caches.open(HUB)).match(path);
    if (!kept) return Response.error();
    const seenAt = Number(kept.headers.get(SEEN_AT)) || Date.now();
    const headers = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" };
    return new Response(marked(await kept.text(), seenAt), { headers });
  }

  function page(event, path) {
    return fetch(event.request).then(
      (answer) => {
        if (answer.ok) event.waitUntil(keep(path, answer.clone()).catch(() => undefined));
        return answer;
      },
      () => offline(path),
    );
  }

  /** A file a kept page loads, or a stylesheet of those loads (its fonts). */
  function load(event, path) {
    return fetch(event.request).then(
      (answer) => {
        if (answer.ok) {
          const copy = answer.clone();
          event.waitUntil(
            caches
              .open(HUB)
              .then((cache) => cache.put(path, copy))
              .catch(() => undefined),
          );
        }
        return answer;
      },
      async () => (await (await caches.open(HUB)).match(path)) || Response.error(),
    );
  }

  self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    if (request.mode === "navigate") {
      if (KEPT_PAGES.includes(url.pathname)) event.respondWith(page(event, url.pathname));
      return;
    }
    if (url.search !== "" || !LOADS.test(url.pathname)) return;
    const from = pathOfUrl(request.referrer);
    if (KEPT_PAGES.includes(from) || LOADS.test(from)) event.respondWith(load(event, url.pathname));
  });
}
