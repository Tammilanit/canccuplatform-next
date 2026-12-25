// The bell's count on every page with the hub's menu (#1578): the menu loads this beside the bell
// (packages/ui's hub-bar.json). Unread is per browser, news after the bell page's last visit here
// (alerts.js keeps both keys), so only the browser can count it: with its subscription token
// when it has alerts on, else with the session.
(() => {
  const KEY = "lanstage-alerts"; // alerts.js: {id, token, kind} of this browser's subscription
  const SEEN = "lanstage-news-seen"; // alerts.js: the newest news the bell page showed

  function token() {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) ?? "null");
      return value && typeof value.token === "string" ? value.token : null;
    } catch {
      return null;
    }
  }

  async function count() {
    const bell = document.querySelector(".lanstage-hubbell");
    // On the bell page itself the news is marked, and its visit makes it read.
    if (!bell || bell.getAttribute("aria-current") === "page") return;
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
    if (n === 0 || bell.querySelector(".lanstage-hubbell__count")) return;
    const badge = document.createElement("span");
    badge.className = "lanstage-hubbell__count";
    badge.setAttribute("aria-hidden", "true");
    badge.textContent = String(n);
    bell.append(badge);
    bell.setAttribute("aria-label", `${bell.getAttribute("aria-label")}, ${n} unread`);
  }

  count();
})();
