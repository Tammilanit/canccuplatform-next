// What this browser has given the event, and one button that deletes it (#1559, U12 A of the App
// track's plan): Privacy's part drawn hidden by app_views.browser_data. A guest is no more than a
// push subscription, whose token only this browser keeps (alerts.js, D20 A), so only this script
// can show it and delete it: at the event (DELETE with the token), at the browser's push service,
// and every copy the browser keeps of the hub (its storage and the worker's caches).
(() => {
  const KEY = "lanstage-alerts"; // alerts.js: {id, token, kind} of this browser's subscription
  // The worker's caches of the hub's: the alerts' texts and subscription (sw.js, alerts.js) and
  // the pages kept for offline use (sw.js). Admin's offline page is the organisers', not ours.
  const CACHES = ["lanstage-alerts", "lanstage-hub"];

  function held() {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) ?? "null");
      return value && typeof value.token === "string" && typeof value.id === "string" ? value : null; // prettier-ignore
    } catch {
      return null;
    }
  }

  const url = (sub) => `/api/notify/subscriptions/${encodeURIComponent(sub.id)}`;
  const bearer = (sub) => ({ authorization: `Bearer ${sub.token}` });

  /** Each topic's words on the bell page, as alerts.js kept them for the worker. */
  async function words() {
    try {
      const kept = await (await caches.open("lanstage-alerts")).match("/notify/alerts-texts");
      return kept ? ((await kept.json()).topics ?? {}) : {};
    } catch {
      return {};
    }
  }

  /** The topics this browser's alerts are on for, by their words on the bell page. */
  async function topics(sub) {
    const answer = await fetch(url(sub), { credentials: "same-origin", headers: bearer(sub) }).catch(() => undefined); // prettier-ignore
    if (!answer?.ok) return null;
    const prefs = (await answer.json()).preferences ?? {};
    const said = "caches" in window ? await words() : {};
    const on = [];
    for (const [topic, parts] of Object.entries(prefs)) {
      if (Object.values(parts ?? {}).some((v) => v === true)) on.push(said[topic] || topic);
    }
    return on;
  }

  async function forget(part) {
    const sub = held();
    if (sub) {
      const gone = await fetch(url(sub), {
        method: "DELETE",
        credentials: "same-origin",
        headers: bearer(sub),
      }).catch(() => undefined);
      // Kept, so the button can be tried again, only when the event could not be reached.
      if (gone === undefined || gone.status >= 500) return false;
    }
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration("/").catch(() => undefined);
      await (await reg?.pushManager?.getSubscription())?.unsubscribe().catch(() => undefined);
    }
    for (const key of Object.keys(localStorage)) if (key.startsWith("lanstage-")) localStorage.removeItem(key); // prettier-ignore
    if ("caches" in window) await Promise.all(CACHES.map((name) => caches.delete(name)));
    if ("clearAppBadge" in navigator) navigator.clearAppBadge().catch(() => undefined);
    part.querySelector("[data-browser-done]").hidden = false;
    return true;
  }

  async function start() {
    const part = document.querySelector("[data-browser-privacy]");
    if (!part) return;
    const sub = held();
    const on = sub ? await topics(sub) : null;
    part.querySelector("[data-browser-none]").hidden = sub !== null;
    part.querySelector("[data-browser-some]").hidden = sub === null;
    const words = part.querySelector("[data-browser-topics]");
    words.textContent = on === null ? "" : on.length ? on.join(", ") : "all off";
    const button = part.querySelector("[data-browser-delete]");
    button.addEventListener("click", async () => {
      button.disabled = true;
      const done = await forget(part);
      if (done) {
        part.querySelector("[data-browser-none]").hidden = false;
        part.querySelector("[data-browser-some]").hidden = true;
      } else button.disabled = false;
    });
    part.hidden = false;
  }

  start();
})();
