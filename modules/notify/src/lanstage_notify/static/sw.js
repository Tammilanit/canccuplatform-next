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
