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
let network = async () => new Response("", { status: 404 });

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
    matchAll: async () => [],
    openWindow: async (url) => void opened.push(url),
  },
  registration: {
    showNotification: async (title, options) => void shown.push({ title, ...options }),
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

// Admin's part: installed, then offline, an organiser page answers with the offline page.
network = async (url) => new Response(`page ${url.pathname}`, { status: 200 });
await fire("install", {});
network = async () => {
  throw new TypeError("offline");
};
const request = { url: `${ORIGIN}/agenda/`, method: "GET", mode: "navigate" };
const [answer] = await fire("fetch", { request });
assert.equal(await answer.text(), "page /admin/offline");

console.log("ok");
