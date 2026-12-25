// Runs Notify's sw.js, which imports admin's, against a stand-in worker scope (test_worker.py):
// Now, the schedule and the news are kept as last seen, with what they load, and open without a
// network marked "Offline, showing 18:40" (D19 A, E1 A); a page that says the event is closed to
// its reader takes the copy's place (E14 A, #1582), and any other answer without the header drops
// it; other pages are never kept; a push puts its number on the
// icon (L4 A). TZ=UTC is set by the caller, so the mark's time is the clock's.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const [notifySw, adminSw] = process.argv.slice(2);
// Now as the info-page mode closes it, drawn by test_worker.py: a front door, with no <main>.
const CLOSED = readFileSync(new URL("../fixtures/now-closed.html", import.meta.url), "utf8");
const ORIGIN = "https://demo.test";
const listeners = {};
const stores = new Map();
const badges = [];
let network = async () => new Response("", { status: 404 });

function store(name) {
  if (!stores.has(name)) stores.set(name, new Map());
  const held = stores.get(name);
  const key = (url) => new URL(typeof url === "string" ? url : url.url, ORIGIN).pathname;
  return {
    put: async (url, answer) => void held.set(key(url), answer),
    match: async (url) => held.get(key(url))?.clone(),
    delete: async (url) => held.delete(key(url)),
  };
}

const scope = {
  location: { origin: ORIGIN },
  navigator: {
    setAppBadge: async (n) => void badges.push(n),
    clearAppBadge: async () => void badges.push(0),
  },
  skipWaiting() {},
  clients: { claim: async () => undefined, matchAll: async () => [] },
  registration: { showNotification: async () => undefined },
  addEventListener: (name, listener) => (listeners[name] ??= []).push(listener),
};
const context = vm.createContext({
  self: scope,
  caches: {
    open: async (name) => store(name),
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
  },
  fetch: (url, init) => network(new URL(typeof url === "string" ? url : url.url, ORIGIN), init),
  Response,
  Request,
  URL,
  Date,
  Promise,
  Intl,
  encodeURIComponent,
  console,
  importScripts: (url) => {
    assert.equal(url, "/admin/static/sw.js");
    vm.runInContext(readFileSync(adminSw, "utf8"), context, { filename: adminSw });
  },
});
vm.runInContext(readFileSync(notifySw, "utf8"), context, { filename: notifySw });

/** A fetch event as the browser fires it: the answer a listener gave, or undefined for none. */
async function fetched(path, { mode = "navigate", destination = "document", referrer = "" } = {}) {
  let answer;
  const waits = [];
  const request = { url: ORIGIN + path, method: "GET", mode, destination, referrer };
  for (const listener of listeners.fetch ?? []) {
    listener({
      request,
      respondWith: (p) => {
        assert.equal(answer, undefined, `${path}: two listeners answered`);
        answer = Promise.resolve(p);
      },
      waitUntil: (p) => waits.push(p),
    });
  }
  const out = answer === undefined ? undefined : await answer;
  await Promise.all(waits);
  return out;
}

const page = (html, keep = "keep") =>
  new Response(html, {
    status: 200,
    headers: { "content-type": "text/html", ...(keep ? { "x-lanstage-offline": keep } : {}) },
  });
const NOW = '<html><body><header>menu</header><main class="lanstage-now" data-etag="W/1">Dinner</main></body></html>'; // prettier-ignore
const realNow = Date.now;
const at = (iso) => (Date.now = () => Date.parse(iso));

// Online: each page passes through as it is, and the three are kept.
at("2026-12-24T18:40:00Z");
network = async (url) =>
  url.pathname === "/" ? page(NOW)
  : url.pathname === "/notify/schedule" ? page('<main class="lanstage-sched-page">Semis 21:15</main>')
  : url.pathname === "/notify/news" ? page('<html lang="fi"><body><main class="lanstage-news-page">Pizza is here!</main><template data-lanstage-offline data-title="Ei verkkoa, tilanne klo {time}" data-line="Ilmoitukset tarvitsevat verkon."></template></body></html>')
  : url.pathname === "/notify/static/now.css" ? new Response("main{}", { headers: { "content-type": "text/css" } })
  : url.pathname === "/notify/app" ? page("<main>app</main>", null)
  : new Response("", { status: 404 }); // prettier-ignore
assert.equal(await (await fetched("/?zone=main")).text(), NOW);
await fetched("/notify/schedule?day=2026-12-24");
await fetched("/notify/news");
await fetched("/notify/app");
// What a kept page loads is kept too; another page's things are not.
await fetched("/notify/static/now.css", { mode: "no-cors", destination: "style", referrer: `${ORIGIN}/` }); // prettier-ignore
await fetched("/notify/static/now.css?x", { mode: "no-cors", destination: "style", referrer: `${ORIGIN}/admin/` }); // prettier-ignore

// Offline, twenty minutes later: the copies, marked with the time they were seen.
at("2026-12-24T19:00:00Z");
network = async () => {
  throw new TypeError("Failed to fetch");
};
const offlineNow = await (await fetched("/")).text();
// Without the page's tag, so live.js's first read online is no 304 that leaves the mark up.
assert.match(offlineNow, /<main class="lanstage-now"><div class="lanstage-offline" role="status">/); // prettier-ignore
assert.match(offlineNow, /Offline, showing 18:40/);
assert.match(offlineNow, /Alerts and check-in need the network\./);
assert.match(offlineNow, /Dinner/);
assert.match(await (await fetched("/notify/schedule")).text(), /Offline, showing 18:40[\s\S]*Semis 21:15/); // prettier-ignore
// A page that carries its own words (Finnish, #1601) is marked in them.
assert.match(await (await fetched("/notify/news")).text(), /Ei verkkoa, tilanne klo 18\.40<\/b><span class="lanstage-offline__line">Ilmoitukset tarvitsevat verkon\.[\s\S]*Pizza is here!/); // prettier-ignore
const css = await fetched("/notify/static/now.css", { mode: "no-cors", destination: "style", referrer: `${ORIGIN}/` }); // prettier-ignore
assert.equal(await css.text(), "main{}");
// A page never kept is left to the browser, whose own error it is, as before.
assert.equal(await fetched("/notify/app"), undefined);

// Back online, the event closed to this reader: the page says so, and offline it says so too, in
// place of the copy (E14 A, #1582), which held this reader's own page.
at("2026-12-24T19:10:00Z");
network = async () => page(CLOSED, "closed");
assert.equal(await (await fetched("/")).text(), CLOSED);
network = async () => {
  throw new TypeError("Failed to fetch");
};
const closedNow = await (await fetched("/")).text();
// The front door has no <main>: the mark comes first in its body.
assert.match(closedNow, /<body[^>]*><div class="lanstage-offline" role="status">.*Offline, showing 19:10.*For members/s); // prettier-ignore
assert.doesNotMatch(closedNow, /Dinner/);
// The schedule's copy stays: only its own answer can replace it.
assert.match(await (await fetched("/notify/schedule")).text(), /Semis 21:15/);
// An answer that says neither (a draft's "Not open yet" to a guest) drops the copy.
network = async () => page('<main class="lanstage-front">Not open yet</main>', false);
await fetched("/notify/schedule");
network = async () => {
  throw new TypeError("Failed to fetch");
};
assert.equal((await fetched("/notify/schedule")).type, "error");

// A server error is shown as it is, and keeps the copy for the next time offline.
network = async () => new Response("down", { status: 503 });
assert.equal((await fetched("/notify/news")).status, 503);
network = async () => {
  throw new TypeError("Failed to fetch");
};
assert.match(await (await fetched("/notify/news")).text(), /Pizza is here!/);

// Requests that are no GET or another origin's pass by.
assert.equal(await fetched("/notify/static/x.css", { mode: "cors", destination: "" }), undefined);

// A push puts one more on the icon's number, from what the pages last counted (bell.js).
const alerts = store("lanstage-alerts");
await alerts.put("/notify/badge", Response.json({ n: 2 }));
network = async () => {
  throw new TypeError("Failed to fetch");
};
const waits = [];
for (const listener of listeners.push ?? []) {
  listener({ data: { json: () => ({ id: "n1", topic: "schedule" }) }, waitUntil: (p) => waits.push(p) }); // prettier-ignore
}
await Promise.all(waits);
assert.deepEqual(badges, [3]);
assert.deepEqual(await (await alerts.match("/notify/badge")).json(), { n: 3 });

Date.now = realNow;
console.log("ok");
