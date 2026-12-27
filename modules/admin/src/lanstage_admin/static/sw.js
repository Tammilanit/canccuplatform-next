// Admin's service worker (#440, docs/design/mockups.html sheet 8): when a signed-in phone loses
// its connection, an organiser page shows "You're offline" in its shell instead of the browser's
// own error. It only steps in when the network fails: every answer that arrives is passed on as is,
// and nothing but the offline page and what it links is ever cached. The hostname's one worker,
// Notify's /notify/sw.js at scope `/`, imports this file (D22 A of the App track's plan), as the
// organiser pages of every module share the shell (packages/ui menu.json): its top-level names
// share that worker's scope.
const OFFLINE = "/admin/offline";
const CACHE = "lanstage-offline";
const ORGANISER_PAGES = ["/admin/", "/agenda/", "/notify/admin/", "/theming/studio/"];
// Under /admin/ but a guest's too: neither keeps the organisers' offline files (#1582, O1 of the
// App track's plan), and sign-out's Clear-Site-Data would only see them fetched again.
const GUEST_PAGES = ["/admin/sign-in", "/admin/sign-out"];
const organiserPage = (path) =>
  ORGANISER_PAGES.some((prefix) => path.startsWith(prefix)) &&
  !GUEST_PAGES.some((prefix) => path.startsWith(prefix));
// The cached copy holds the menu of whoever is signed in; it is fetched again now and then, so a
// changed role shows. Signing out clears it (Clear-Site-Data "storage" on /admin/sign-out).
const REFRESH_MS = 10 * 60 * 1000;
// What the offline page links (tests/test_sign_in_states.py holds the two in step). The HTTP
// cache is no help: offline, a browser does not serve a copy past its max-age, and sign-out's
// Clear-Site-Data empties it, so without these the page shows unstyled.
const ASSETS = [
  "/admin/static/ui.css",
  "/admin/static/shell.js",
  "/admin/static/undo.js",
  "/admin/static/find.js"
];
// The event's look, which every organiser page links after ui.css (contracts/theming.md, The
// current tokens, for pages). Kept when it answers, outside the all-or-nothing above: a hostname
// with no event answers 404, and the offline page then keeps ui.css's defaults.
const LOOK = "/theming/current/admin-tokens.css";
let fetchedAt = 0;

async function refresh() {
  const urls = [OFFLINE, ...ASSETS];
  const answers = await Promise.all(urls.map((url) => fetch(url, { cache: "no-store" })));
  // All or nothing: the old page with its old stylesheet beats a new page without one.
  if (!answers.every((answer) => answer.ok)) return;
  const cache = await caches.open(CACHE);
  await Promise.all(answers.map((answer, i) => cache.put(urls[i], answer)));
  fetchedAt = Date.now();
  const look = await fetch(LOOK, { cache: "no-store" }).catch(() => undefined);
  if (look?.ok) await cache.put(LOOK, look);
}

// Only this worker's own cache: `caches.match` searches every cache in creation order, so an
// older worker's copy (another cache name) would answer first.
async function cached(path) {
  return (await (await caches.open(CACHE)).match(path)) || Response.error();
}

// Whether an organiser page registered the worker. Every hub page registers it too (Notify's
// bell.js, #1559), and a guest's phone must not fetch the organisers' offline page and its
// stylesheet (O1 of the App track's plan): the first organiser page this worker answers keeps
// them instead (fetchedAt is 0 until then).
async function forOrganiser() {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  return windows.some((w) => organiserPage(new URL(w.url).pathname));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    forOrganiser()
      .then((yes) => (yes ? refresh() : undefined))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  // Only an older name of this cache: Cache Storage is the origin's, and the screen player's
  // worker keeps its own caches there (modules/screen sw-core.ts).
  const dropOld = async () => {
    for (const name of await caches.keys()) {
      if (/^[a-z]+-offline$/.test(name) && name !== CACHE) await caches.delete(name);
    }
  };
  event.waitUntil(Promise.all([dropOld(), self.clients.claim()]));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.method === "GET" && [...ASSETS, LOOK].includes(url.pathname)) {
    event.respondWith(fetch(request).catch(() => cached(url.pathname)));
    return;
  }
  if (request.mode !== "navigate") return;
  if (!ORGANISER_PAGES.some((prefix) => url.pathname.startsWith(prefix))) return;
  event.respondWith(
    fetch(request).then(
      (answer) => {
        const due = organiserPage(url.pathname) && Date.now() - fetchedAt > REFRESH_MS;
        if (due) event.waitUntil(refresh().catch(() => undefined));
        return answer;
      },
      () => cached(OFFLINE),
    ),
  );
});
