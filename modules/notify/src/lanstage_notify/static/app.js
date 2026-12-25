// The app on the phone (#1559; U5 A, E3 A, E15 A of the App track's plan): Get the app shows the
// one way that works in this browser, and Now offers the app after alerts are on or on a second
// visit. The server draws every way hidden (app_views.py); only the browser knows whether it can
// install, is an iPhone, already runs the app or is on https.
(() => {
  const VISITS = "lanstage-visits"; // how many times this browser opened the hub, by browser session
  const VISIT = "lanstage-visit"; // sessionStorage: this browser session is counted
  const LATER = "lanstage-app-later"; // when "Not now" was said: the offer stays away a week
  const INSTALLED = "lanstage-app-installed"; // the browser said the app was installed here
  const ALERTS = "lanstage-alerts"; // alerts.js: this browser's subscription, when alerts are on
  const WEEK = 7 * 24 * 3600 * 1000;
  let deferred = null; // the browser's own install prompt, kept for our button

  const standalone = () =>
    navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  const iphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

  function visits() {
    let n = Number(localStorage.getItem(VISITS)) || 0;
    if (!sessionStorage.getItem(VISIT)) {
      sessionStorage.setItem(VISIT, "1");
      n += 1;
      localStorage.setItem(VISITS, String(n));
    }
    return n;
  }

  /** The way that fits: the installed app, no https, an iPhone, the browser's prompt, or else
   * the browser's own menu. `?on=iphone` asks for the iPhone's steps by name, from another
   * device: they are shown on any address, as they name only what Safari does. */
  function way() {
    if (standalone() || localStorage.getItem(INSTALLED)) return "installed";
    if (new URLSearchParams(location.search).get("on") === "iphone") return "ios";
    if (!window.isSecureContext) return "insecure";
    if (iphone()) return "ios";
    return deferred ? "prompt" : "other";
  }

  function showWay() {
    const now = way();
    for (const part of document.querySelectorAll("[data-app]")) part.hidden = part.dataset.app !== now; // prettier-ignore
  }

  /** No network, or the page is the worker's copy (its mark, sw.js): Add leads nowhere then
   * (#1582). live.js's first read online redraws the page without the mark. */
  const offline = () => !navigator.onLine || document.querySelector(".lanstage-offline") !== null;

  /** The offer on Now: never from the shortcut, on http, offline, after "Not now" this week or
   * beside the alerts card; only once it is worth it and the browser can install. */
  function showOffer(offer, counted) {
    const alertsOn = (() => {
      try {
        return typeof JSON.parse(localStorage.getItem(ALERTS) ?? "null")?.token === "string";
      } catch {
        return false;
      }
    })();
    const card = document.querySelector("[data-alerts]");
    const later = Number(localStorage.getItem(LATER)) || 0;
    const can = window.isSecureContext && (deferred !== null || iphone());
    offer.hidden = !(
      can &&
      !offline() &&
      !standalone() &&
      !localStorage.getItem(INSTALLED) &&
      Date.now() - later > WEEK &&
      (alertsOn || counted >= 2) &&
      (card === null || card.hidden)
    );
  }

  async function install() {
    if (!deferred) return;
    const prompt = deferred;
    deferred = null;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === "accepted") localStorage.setItem(INSTALLED, "1");
  }

  function start() {
    const counted = visits();
    const offer = document.querySelector("[data-app-offer]");
    const page = document.querySelector("[data-app]");
    const refresh = () => {
      if (page) showWay();
      if (offer) showOffer(offer, counted);
    };
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault(); // our button asks, not the browser's own bar
      deferred = event;
      refresh();
    });
    window.addEventListener("appinstalled", () => {
      localStorage.setItem(INSTALLED, "1");
      deferred = null;
      refresh();
    });
    document.querySelector("[data-app-install]")?.addEventListener("click", () => install().then(refresh)); // prettier-ignore
    offer?.querySelector("[data-app-get]")?.addEventListener("click", (event) => {
      if (!deferred) return; // an iPhone follows the link to its steps
      event.preventDefault();
      install().then(refresh);
    });
    offer?.querySelector("[data-app-later]")?.addEventListener("click", () => {
      localStorage.setItem(LATER, String(Date.now()));
      refresh();
    });
    // alerts.js shows or hides its card when alerts change: the offer follows it.
    const card = document.querySelector("[data-alerts]");
    if (card && offer) new MutationObserver(refresh).observe(card, { attributes: true, attributeFilter: ["hidden"] }); // prettier-ignore
    if (offer) {
      window.addEventListener("online", refresh);
      window.addEventListener("offline", refresh);
      // live.js swaps Now's <main>, which drops the offline mark once the network is back.
      new MutationObserver(refresh).observe(document.body, { childList: true, subtree: true });
    }
    refresh();
  }

  start();
})();
