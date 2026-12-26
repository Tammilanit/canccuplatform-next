// Alerts on Now and the bell page (#1558; U4 A, U6 A, D20 A, E4 A, E12 A, E15 A of the App
// track's plan). The server draws the card hidden (alerts_views.py); only this script knows what
// the browser can do, so it shows the card in the state that fits: our own question first, and
// only its "Turn on alerts" asks the browser, whose "Block" is final for the site. This browser's
// subscription token stays in its own storage (D20 A), and the bell page is read again with it,
// as only the browser can name its subscription. Unread news is per browser too: the bell page
// marks what came after its last visit, and the bell counts it (bell.js).
(() => {
  const KEY = "lanstage-alerts"; // {id, token, kind} of this browser's subscription
  const LATER = "lanstage-alerts-later"; // the day "Not now" was said, which keeps Now's card away
  const SEEN = "lanstage-news-seen"; // the newest news the bell page showed
  // What the worker shows when a push's details cannot load (sw.js, E6 A).
  const TEXTS_CACHE = "lanstage-alerts";
  const TEXTS = "/notify/alerts-texts";
  const KEPT = "/notify/alerts-subscription";
  const WORKER = "/notify/sw.js";
  const STEPS = "/notify/app?for=alerts"; // the iPhone's steps for the home screen (app_views.py)
  const WORDS = {
    insecure: [
      "Alerts need the event's secure address",
      "Browsers allow alerts only over https, which this address does not have yet.",
    ],
    inapp: [
      "Open this page in your browser",
      "Discord's own browser cannot show alerts. Tap ⋯ and Open in browser, or copy the link.",
    ],
    ios: ["Know when plans change", "An iPhone shows alerts only from the home screen."],
    unsupported: ["This browser cannot show alerts", "Another browser on this device can."],
    blocked: [
      "Alerts are blocked in this browser",
      "Open the site's settings (the icon left of the address), allow notifications, then reload.",
    ],
    failed: ["Couldn't turn alerts on", "Check the connection and try again."],
  };

  const held = {
    get() {
      try {
        const value = JSON.parse(localStorage.getItem(KEY) ?? "null");
        return value && typeof value.token === "string" ? value : null;
      } catch {
        return null;
      }
    },
    set(value) {
      localStorage.setItem(KEY, JSON.stringify(value));
      keep(value);
    },
    drop() {
      localStorage.removeItem(KEY);
      keep(null);
    },
  };
  // The worker cannot read this page's storage, and it moves the subscription when the browser
  // rotates it (sw.js, pushsubscriptionchange), maybe while no page is open: it reads id and
  // token here. Signing out clears both (admin's Clear-Site-Data). The writes go one after another,
  // in the order made: a keep at start that landed after a claim's drop kept a dropped token (#1642).
  let keeping = Promise.resolve();
  function keep(sub) {
    if (!("caches" in window)) return; // plain http has none, nor push
    keeping = keeping
      .then(async () => {
        const cache = await caches.open(TEXTS_CACHE);
        await (sub
          ? cache.put(KEPT, Response.json({ id: sub.id, token: sub.token }))
          : cache.delete(KEPT));
      })
      .catch(() => undefined);
  }
  // The worker subscribed this browser anew when its subscription was gone at a rotation (sw.js,
  // anew): take the new one over from the one this page holds, or go off when the event refused.
  async function adopt() {
    const sub = held.get();
    if (!sub || !("caches" in window)) return;
    const answer = await (await caches.open(TEXTS_CACHE)).match(KEPT);
    const value = answer ? await answer.json() : null;
    if (value?.gone === sub.id) held.drop();
    else if (value?.replaces === sub.id && typeof value.token === "string") {
      held.set({ id: value.id, token: value.token, kind: value.kind === "user" ? "user" : "guest" });
    }
  }
  const today = () => new Date().toISOString().slice(0, 10);
  const bearer = (sub) => ({ authorization: `Bearer ${sub.token}` });

  function state() {
    const agent = navigator.userAgent;
    if (!window.isSecureContext) return "insecure";
    if (/\bDiscord\b/i.test(agent)) return "inapp";
    const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
    if (/iPhone|iPad|iPod/.test(agent) && !standalone) return "ios";
    if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) {
      return "unsupported";
    }
    if (Notification.permission === "denied") return "blocked";
    return held.get() && Notification.permission === "granted" ? "on" : "off";
  }

  const $ = (root, sel) => root.querySelector(sel);

  function render(card, failed = false) {
    const where = card.dataset.alerts;
    const now = state();
    const show = (sel, on) => ($(card, sel).hidden = !on);
    // The page's own words for each state, in its language (#1601); English without them.
    let said = {};
    try {
      said = JSON.parse(card.dataset.say || "{}");
    } catch {
      said = {};
    }
    const [title, line] = failed ? (said.failed ?? WORDS.failed) : (said[now] ?? WORDS[now] ?? []);
    if (title !== undefined) {
      $(card, "[data-alerts-title]").textContent = title;
      $(card, "[data-alerts-line]").textContent = line;
    }
    card.dataset.state = now;
    // An iPhone off the home screen goes to the steps for it first (E3 A, #1559).
    show("[data-alerts-on]", now === "off" || now === "ios");
    show("[data-alerts-copy]", now === "inapp");
    show("[data-alerts-later]", where === "now" && now !== "off");
    const stop = document.querySelector("[data-alerts-stop]");
    if (stop) stop.hidden = now !== "on";
    // Once alerts are on the card has done its work (bell-390 draws none). Now asks once a day,
    // and not where alerts cannot work or the browser blocked them: the bell page says how to
    // unblock, without nagging on every visit to Now.
    const quiet = now === "unsupported" || now === "blocked";
    const away = where === "now" && (localStorage.getItem(LATER) === today() || quiet);
    card.hidden = now === "on" || away;
  }

  async function keepTexts(card) {
    let topics = {};
    try {
      topics = JSON.parse(card.dataset.topics || "{}");
    } catch {
      topics = {};
    }
    let say = {};
    try {
      say = JSON.parse(card.dataset.say || "{}");
    } catch {
      say = {};
    }
    const body = JSON.stringify({ event: card.dataset.event || "", topics, say });
    const cache = await caches.open(TEXTS_CACHE);
    await cache.put(TEXTS, new Response(body, { headers: { "content-type": "application/json" } }));
  }

  const b64 = (text) => {
    const raw = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4)); // prettier-ignore
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  };

  async function subscribe() {
    const reg = await navigator.serviceWorker.register(WORKER, { scope: "/" });
    await navigator.serviceWorker.ready;
    let push = await reg.pushManager.getSubscription();
    if (!push) {
      const answer = await fetch("/api/notify/push-key", { credentials: "same-origin" });
      const { vapid_public_key: key } = await answer.json();
      push = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) }); // prettier-ignore
    }
    // A token this browser still holds replaces its own subscription; without one the push
    // secret, which only this browser has, proves it is the same browser (E12 A).
    const old = held.get();
    const made = await fetch("/api/notify/subscriptions", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", ...(old ? bearer(old) : {}) },
      body: JSON.stringify({ push: push.toJSON() }),
    });
    if (!made.ok) throw new Error(`subscribe: ${made.status}`);
    const sub = await made.json();
    held.set({ id: sub.id, token: sub.subscription_token, kind: sub.kind });
  }

  async function turnOn(card) {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return render(card);
    try {
      await subscribe();
      await keepTexts(card).catch(() => undefined);
    } catch {
      return render(card, true);
    }
    render(card);
    if (card.dataset.alerts === "news") await reread();
  }

  async function turnOff(card) {
    const sub = held.get();
    if (sub) {
      await fetch(`/api/notify/subscriptions/${encodeURIComponent(sub.id)}`, {
        method: "DELETE",
        credentials: "same-origin",
        headers: bearer(sub),
      }).catch(() => undefined);
    }
    const reg = await navigator.serviceWorker.getRegistration("/");
    await (await reg?.pushManager.getSubscription())?.unsubscribe();
    held.drop();
    render(card);
    await reread();
  }

  // Signed in on a browser whose subscription is a guest's: it becomes the person's, so their
  // own things can come to it (contracts/notify.md, Web Push, Claim).
  async function claim(card) {
    const sub = held.get();
    if (!sub || sub.kind !== "guest" || card.dataset.signedIn !== "1") return false;
    const answer = await fetch(`/api/notify/subscriptions/${encodeURIComponent(sub.id)}/claim`, {
      method: "POST",
      credentials: "same-origin",
      headers: bearer(sub),
    }).catch(() => undefined);
    if (answer?.ok) held.set({ ...sub, kind: "user" });
    else if (answer?.status === 404) held.drop(); // gone, or never this browser's
    return answer?.ok === true;
  }

  function wire(card) {
    const sheet = document.querySelector("[data-alerts-sheet]");
    $(card, "[data-alerts-on]").addEventListener("click", () => {
      if (state() === "ios") location.assign(STEPS);
      else sheet.showModal();
    });
    document.querySelector("[data-alerts-stop]")?.addEventListener("click", () => turnOff(card));
    $(card, "[data-alerts-later]").addEventListener("click", () => {
      localStorage.setItem(LATER, today());
      render(card);
    });
    $(card, "[data-alerts-copy]").addEventListener("click", () => {
      navigator.clipboard?.writeText(location.href).catch(() => undefined);
    });
    $(sheet, "[data-alerts-yes]").addEventListener("click", () => {
      sheet.close();
      turnOn(card);
    });
    $(sheet, "[data-alerts-no]").addEventListener("click", () => {
      sheet.close();
      if (card.dataset.alerts === "now") localStorage.setItem(LATER, today());
      render(card);
    });
  }

  // The bell page's switches: this browser's push for a topic, or the person's Discord choice.
  async function save(input) {
    const sub = held.get();
    const on = input.checked;
    const topics = (input.dataset.topics || input.dataset.topic).split(" ");
    const part = input.dataset.part;
    let answer;
    if (input.hasAttribute("data-dm-fallback")) {
      answer = await patch("/api/notify/me", { dm_fallback: on }, {});
    } else if (input.dataset.channel === "discord_dm") {
      const channels = Object.fromEntries(topics.map((t) => [t, { [part]: { discord_dm: on } }]));
      answer = await patch("/api/notify/me", { channels }, {});
    } else if (sub) {
      const preferences = Object.fromEntries(topics.map((t) => [t, { [part]: on }]));
      const url = `/api/notify/subscriptions/${encodeURIComponent(sub.id)}`;
      answer = await patch(url, { preferences }, bearer(sub));
    }
    if (!answer?.ok) input.checked = !on;
  }

  const patch = (url, body, headers) =>
    fetch(url, {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }).catch(() => undefined);

  // Read once: the page marks against its last visit also after reread() draws it anew.
  const seenBefore = Date.parse(localStorage.getItem(SEEN) ?? "") || 0;

  function unread() {
    const seen = seenBefore;
    let newest = seen;
    for (const item of document.querySelectorAll("[data-news] [data-at]")) {
      const at = Date.parse(item.dataset.at);
      const dot = item.querySelector(".lanstage-news__dot");
      if (dot) dot.hidden = !(at > seen);
      newest = Math.max(newest, at);
    }
    if (newest > 0) localStorage.setItem(SEEN, new Date(newest).toISOString());
  }

  // The bell page as this browser's subscription sees it: its switches and its marks.
  async function reread() {
    const main = document.querySelector("main.lanstage-news-page");
    if (!main) return;
    const sub = held.get();
    const answer = await fetch(location.pathname, {
      credentials: "same-origin",
      headers: sub ? bearer(sub) : {},
      cache: "no-store",
    }).catch(() => undefined);
    if (!answer?.ok) return;
    const fresh = new DOMParser().parseFromString(await answer.text(), "text/html");
    const next = fresh.querySelector("main.lanstage-news-page");
    if (!next) return;
    main.replaceChildren(...next.childNodes);
    // A token whose subscription is gone (removed from another device, or the push service said
    // so) names nothing: this browser is off again.
    const named = main.querySelector("[data-switches]")?.dataset.subscription;
    if (sub && !named && main.querySelector("[data-switches]")) held.drop();
    start(false);
  }

  function start(first) {
    const card = document.querySelector("[data-alerts]");
    if (card) {
      wire(card);
      render(card);
    }
    for (const input of document.querySelectorAll("[data-switches] input, [data-discord] input")) {
      input.addEventListener("change", () => save(input));
    }
    if (document.querySelector("[data-news]")) unread();
    if (!first) return;
    (async () => {
      await adopt().catch(() => undefined);
      if (card) render(card);
      // Alerts turned on before the worker read the subscription here.
      if (held.get()) keep(held.get());
      const claimed = card ? await claim(card) : false;
      // The bell's count is bell.js's, which the menu loads on every page.
      if (document.querySelector("main.lanstage-news-page") && (held.get() || claimed)) {
        await reread();
      }
    })();
  }

  start(true);
})();
