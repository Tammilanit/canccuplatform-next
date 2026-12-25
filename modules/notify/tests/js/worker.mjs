// Runs Notify's sw.js, which imports admin's, against a stand-in worker scope (test_worker.py):
// a push shows the notification's own words and opens its page; when the details cannot load it
// shows the topic's words a page kept (E6 A), or plain words; and admin's offline page still
// answers an organiser page when the network fails (D22 A).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const [notifySw, adminSw] = process.argv.slice(2);
const ORIGIN = "https://demo.test";
const listeners = {};
const stores = new Map();
const shown = [];
// The worker's objects come from another realm: compare them as plain data.
const plain = (value) => JSON.parse(JSON.stringify(value));
const opened = [];
const subscribed = [];
// A browser's new push subscription, as PushSubscription gives it.
const rotated = (endpoint) => ({
  toJSON: () => ({ endpoint, keys: { p256dh: "P", auth: "A" } }),
});
let network = async () => new Response("", { status: 404 });
// The pages open in the browser (admin's install keeps its offline page only for an organiser's).
let windows = [];

function store(name) {
  if (!stores.has(name)) stores.set(name, new Map());
  const held = stores.get(name);
  return {
    put: async (url, answer) => void held.set(new URL(url, ORIGIN).pathname, answer),
    match: async (url) => held.get(new URL(url, ORIGIN).pathname)?.clone(),
  };
}

const scope = {
  location: { origin: ORIGIN },
  skipWaiting() {},
  clients: {
    claim: async () => undefined,
    matchAll: async () => windows,
    openWindow: async (url) => void opened.push(url),
  },
  registration: {
    showNotification: async (title, options) => void shown.push({ title, ...options }),
    pushManager: {
      subscribe: async (options) => {
        subscribed.push(options);
        return rotated("https://push.example.test/again");
      },
    },
  },
  addEventListener: (name, listener) => (listeners[name] ??= []).push(listener),
};
const context = vm.createContext({
  self: scope,
  caches: {
    open: async (name) => store(name),
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
  },
  fetch: (url, init) => network(new URL(url, ORIGIN), init),
  Response,
  URL,
  Date,
  Promise,
  encodeURIComponent,
  console,
  importScripts: (url) => {
    assert.equal(url, "/admin/static/sw.js");
    vm.runInContext(readFileSync(adminSw, "utf8"), context, { filename: adminSw });
  },
});
vm.runInContext(readFileSync(notifySw, "utf8"), context, { filename: notifySw });

async function fire(name, event) {
  const waits = [];
  for (const listener of listeners[name] ?? []) {
    listener({ ...event, waitUntil: (p) => waits.push(p), respondWith: (p) => waits.push(p) });
  }
  return Promise.all(waits);
}
const push = (payload) => fire("push", { data: { json: () => payload } });

// The details load: the notification's own title, body and page.
network = async (url) =>
  url.pathname === "/api/notify/notifications/n1"
    ? Response.json({ id: "n1", title: "Cup semis moved", body: "Now at 21:15", url: "/notify/schedule/i1" }) // prettier-ignore
    : new Response("", { status: 404 });
await push({ v: 1, id: "n1", topic: "schedule", urgent: false });
assert.deepEqual(plain(shown.pop()), {
  title: "Cup semis moved",
  body: "Now at 21:15",
  tag: "n1",
  data: { url: "/notify/schedule/i1" },
});

// They cannot load, and no page kept any words: plain words, and the bell page.
network = async () => {
  throw new TypeError("offline");
};
await push({ v: 1, id: "n2", topic: "schedule", urgent: false });
let seen = shown.pop();
assert.equal(seen.title, "News");
assert.match(seen.body, /^News for you/);
assert.equal(seen.data.url, "/notify/news");

// A page kept the event's name and the topics' words: they stand in (E6 A).
const words = { event: "Demo Event", topics: { schedule: "Schedule" } };
await store("lanstage-alerts").put("/notify/alerts-texts", Response.json(words));
await push({ v: 1, id: "n3", topic: "schedule", urgent: false });
seen = shown.pop();
assert.equal(seen.title, "Demo Event");
assert.match(seen.body, /^Schedule: news for you/);

// A Finnish page kept its words too: the push speaks the page's language (#1601).
const fi = {
  event: "Demo Event",
  topics: { schedule: "Ohjelma" },
  say: { news: "Uutiset", topic_news: "{topic}: uutisia sinulle. Avaa, niin näet lisää." },
};
await store("lanstage-alerts").put("/notify/alerts-texts", Response.json(fi));
await push({ v: 1, id: "n5", topic: "schedule", urgent: false });
seen = shown.pop();
assert.equal(seen.body, "Ohjelma: uutisia sinulle. Avaa, niin näet lisää.");

// A link off the hostname never opens: the bell page does.
network = async () => Response.json({ id: "n4", title: "x", body: "", url: "//evil.test/" });
await push({ v: 1, id: "n4", topic: "schedule" });
assert.equal(shown.pop().data.url, "/notify/news");

// A tap opens the notification's page.
let closed = false;
await fire("notificationclick", {
  notification: { data: { url: "/notify/schedule/i1" }, close: () => (closed = true) },
});
assert.ok(closed);
assert.deepEqual(opened, [`${ORIGIN}/notify/schedule/i1`]);

// The browser rotates its push subscription: the worker hands the new one to the subscription
// the page kept (its id and token), so its alerts go on (#1578).
const sent = [];
network = async (url, init) => {
  sent.push({ path: url.pathname, method: init?.method, headers: init?.headers, body: init?.body });
  return url.pathname === "/api/notify/push-key"
    ? Response.json({ vapid_public_key: "KEY" })
    : Response.json({});
};
const change = (event) => fire("pushsubscriptionchange", event);
await change({ newSubscription: rotated("https://push.example.test/new") });
assert.deepEqual(sent, [], "no kept subscription: nothing to move");

await store("lanstage-alerts").put("/notify/alerts-subscription", Response.json({ id: "s1", token: "t1" })); // prettier-ignore
await change({ newSubscription: rotated("https://push.example.test/new") });
const moved = sent.pop();
assert.equal(moved.path, "/api/notify/subscriptions/s1");
assert.equal(moved.method, "PATCH");
assert.equal(moved.headers.authorization, "Bearer t1");
assert.deepEqual(JSON.parse(moved.body), {
  push: { endpoint: "https://push.example.test/new", keys: { p256dh: "P", auth: "A" } },
});

// Without the new one (some browsers give none), the worker subscribes again itself: with the old
// subscription's key, or else the platform's.
await change({ oldSubscription: { options: { applicationServerKey: "OLD" } } });
assert.deepEqual(plain(subscribed.pop()), { userVisibleOnly: true, applicationServerKey: "OLD" });
assert.equal(JSON.parse(sent.pop().body).push.endpoint, "https://push.example.test/again");
await change({});
assert.deepEqual(plain(subscribed.pop()), { userVisibleOnly: true, applicationServerKey: "KEY" });
assert.equal(JSON.parse(sent.pop().body).push.endpoint, "https://push.example.test/again");

// The old subscription is gone at the event (an alert to the expired endpoint got 404 or 410, and
// Notify dropped it): the worker subscribes this browser anew, with the session if there is one,
// and keeps the new id and token with the one they replace, for the page to take over.
network = async (url, init) => {
  sent.push({ path: url.pathname, method: init?.method, headers: init?.headers, body: init?.body });
  if (url.pathname === "/api/notify/subscriptions") {
    return Response.json({ id: "s2", subscription_token: "t2", kind: "user" }, { status: 201 });
  }
  return Response.json({ error: { code: "not_found" } }, { status: 404 });
};
const keptNow = async () =>
  (await store("lanstage-alerts").match("/notify/alerts-subscription"))?.json();
sent.length = 0;
await change({ newSubscription: rotated("https://push.example.test/newer") });
assert.deepEqual(
  sent.map((s) => [s.method, s.path]),
  [
    ["PATCH", "/api/notify/subscriptions/s1"],
    ["POST", "/api/notify/subscriptions"],
  ],
);
const made = sent.pop();
assert.equal(made.headers.authorization, undefined, "the old token names nothing now");
assert.deepEqual(JSON.parse(made.body), {
  push: { endpoint: "https://push.example.test/newer", keys: { p256dh: "P", auth: "A" } },
});
assert.deepEqual(await keptNow(), { id: "s2", token: "t2", kind: "user", replaces: "s1" });

// Gone again before a page opened: the new one replaces the subscription the page still holds.
sent.length = 0;
await change({ newSubscription: rotated("https://push.example.test/newest") });
assert.equal(sent[0].headers.authorization, "Bearer t2");
assert.deepEqual(await keptNow(), { id: "s2", token: "t2", kind: "user", replaces: "s1" });

// The event refuses the new one (off-site under venue_only, say): the page learns its alerts
// are off.
network = async (url) => Response.json({}, { status: url.pathname.endsWith("/s2") ? 404 : 403 });
await change({ newSubscription: rotated("https://push.example.test/off") });
assert.deepEqual(await keptNow(), { gone: "s1" });
sent.length = 0;
await change({ newSubscription: rotated("https://push.example.test/off2") });
assert.deepEqual(sent, [], "nothing kept to move");

// Admin's part: installed, then offline, an organiser page answers with the offline page.
network = async (url) => new Response(`page ${url.pathname}`, { status: 200 });
windows = [{ url: `${ORIGIN}/agenda/` }];
await fire("install", {});
network = async () => {
  throw new TypeError("offline");
};
const request = { url: `${ORIGIN}/agenda/`, method: "GET", mode: "navigate" };
const [answer] = await fire("fetch", { request });
assert.equal(await answer.text(), "page /admin/offline");

console.log("ok");
