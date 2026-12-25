// The menu's script on every page with the hub's menu (#1578, #1559): the menu loads it beside
// the bell (packages/ui's hub-bar.json). It counts the bell's unread news, puts the number on the
// installed app's icon too (L4 A), registers the hostname's one worker, which keeps the hub's
// pages for offline use (sw.js), and hides Get the app where nothing can be installed (E15 A).
// Unread is per browser, news after the bell page's last visit here (alerts.js keeps both keys),
// so only the browser can count it: with its subscription token when it has alerts on, else with
// the session.
(() => {
  const KEY = "lanstage-alerts"; // alerts.js: {id, token, kind} of this browser's subscription
  const SEEN = "lanstage-news-seen"; // alerts.js: the newest news the bell page showed
  // The number the worker adds a push to (sw.js), as the pages last counted it.
  const BADGE_CACHE = "lanstage-alerts";
  const BADGE = "/notify/badge";

  function token() {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) ?? "null");
      return value && typeof value.token === "string" ? value.token : null;
    } catch {
      return null;
    }
  }

  function onIcon(n) {
    if ("setAppBadge" in navigator) {
      (n > 0 ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => undefined);
    }
    if (!("caches" in window)) return; // plain http has neither, nor an installed app
    caches
      .open(BADGE_CACHE)
      .then((cache) => cache.put(BADGE, Response.json({ n })))
      .catch(() => undefined);
  }

  async function count() {
    const bell = document.querySelector(".lanstage-hubbell");
    if (!bell) return;
    // On the bell page itself the news is marked, and its visit makes it read.
    if (bell.getAttribute("aria-current") === "page") return onIcon(0);
    if (bell.querySelector(".lanstage-hubbell__count")) return;
    const held = token();
    const signedIn = document.querySelector('[data-hub="sign_out"]') !== null;
    if (!held && !signedIn) return; // a guest without alerts has no news of their own
    const answer = await fetch("/api/notify/inbox", {
      credentials: "same-origin",
      headers: held ? { authorization: `Bearer ${held}` } : {},
    }).catch(() => undefined);
    if (!answer?.ok) return;
    const seen = Date.parse(localStorage.getItem(SEEN) ?? "") || 0;
    const n = (await answer.json()).notifications.filter((x) => Date.parse(x.created_at) > seen).length; // prettier-ignore
    onIcon(n);
    if (n === 0 || bell.querySelector(".lanstage-hubbell__count")) return;
    const badge = document.createElement("span");
    badge.className = "lanstage-hubbell__count";
    badge.setAttribute("aria-hidden", "true");
    badge.textContent = String(n);
    bell.append(badge);
    bell.setAttribute("aria-label", `${bell.getAttribute("aria-label")}, ${n} unread`);
  }

  // A browser allows a worker and an install only on https or localhost (E15 A); in the
  // installed app ui.css hides Get the app itself.
  if (window.isSecureContext && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("/notify/sw.js", { scope: "/" }).catch(() => undefined);
  } else {
    const app = document.querySelector('.lanstage-hubmore__item[data-hub="app"]');
    if (app) app.hidden = true;
  }

  count();
})();
