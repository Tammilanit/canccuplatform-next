// Runs sw.js against a stand-in worker scope (test_shell_scripts.py): on a phone that had an older
// worker, whose cache has another name, offline answers come from this worker's own cache, and
// activating drops the older one.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const [swJs] = process.argv.slice(2);
const ORIGIN = "https://demo.test";
const listeners = {};
// Cache Storage keeps its caches in creation order, which `caches.match` searches in.
const stores = new Map();

function store(name) {
  if (!stores.has(name)) stores.set(name, new Map());
  const held = stores.get(name);
  return {
    put: async (url, answer) => void held.set(new URL(url, ORIGIN).pathname, answer),
    match: async (url) => held.get(new URL(url, ORIGIN).pathname)?.clone(),
  };
}

globalThis.caches = {
  open: async (name) => store(name),
  keys: async () => [...stores.keys()],
  delete: async (name) => stores.delete(name),
  match: async (url) => {
    for (const name of stores.keys()) {
      const found = await store(name).match(url);
      if (found) return found;
    }
    return undefined;
  },
};
globalThis.self = {
  location: { origin: ORIGIN },
  clients: { claim: async () => undefined },
  skipWaiting() {},
  addEventListener: (name, listener) => (listeners[name] = listener),
};
let online = true;
globalThis.fetch = async (url) => {
  if (!online) throw new TypeError("offline");
  return new Response(`now ${url}`, { status: 200 });
};

async function fire(name, extra = {}) {
  const waits = [];
  let answer;
  listeners[name]({
    ...extra,
    waitUntil: (p) => waits.push(p),
    respondWith: (p) => (answer = p),
  });
  await Promise.all(waits);
  return answer;
}

// The older worker's copy, made before this one was installed.
await store("older-offline").put("/admin/offline", new Response("old offline page"));
// Another worker's cache on the same origin, which this one never touches.
await store("lanstage-screen-shell").put("/screen/b/x", new Response("a screen's loader"));
await import(pathToFileURL(swJs).href);
await fire("install");

// Before it activates (or should the older cache outlive it): its own copy still answers.
online = false;
const request = { url: `${ORIGIN}/admin/`, method: "GET", mode: "navigate" };
const answer = await fire("fetch", { request });
assert.equal(await answer.text(), "now /admin/offline", "this worker's own offline page");

await fire("activate");
assert.deepEqual(
  await caches.keys(),
  ["lanstage-screen-shell", "lanstage-offline"],
  "the older offline cache is gone, the screen's stays",
);
console.log("ok");
