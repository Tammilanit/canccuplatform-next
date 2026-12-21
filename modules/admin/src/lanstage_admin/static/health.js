// The Health page follows the watch's checks (every 10 s, health.py) without a reload: while the
// tab is in view it reads the page's live parts alone (/admin/health-view/live, never the whole
// page with its menu) and swaps each part marked data-lanstage-live (the tiles, the parts table and
// "Last check"); scroll stays where it is and an open "What to check" stays open, by part. The
// menu's Health note follows the checks through shell.js, as on every organiser page; after each
// swap it reads the note again (lanstage-health-swapped), so tiles and note never disagree. It reads
// without "?check=now", so an open page never makes admin check more often than the watch does.
// Hidden, it pauses; back in view, it reads at once.
const EVERY_MS = 10000;
const LIVE = "[data-lanstage-live]";
const WAY = "details[data-lanstage-part]";
// Health and Stack health each name their own live parts; Health's is the default.
const LIVE_PARTS =
  document.querySelector("[data-lanstage-live-src]")?.dataset.lanstageLiveSrc ??
  "/admin/health-view/live";
let timer;
let reading = false;

// Swapping a part someone is selecting text in would drop the selection: wait for the next tick.
function selecting() {
  const sel = getSelection();
  if (!sel || sel.isCollapsed) return false;
  return [...document.querySelectorAll(LIVE)].some((part) =>
    sel.containsNode(part, true),
  );
}

function swap(next) {
  const open = new Set(
    [...document.querySelectorAll(`${WAY}[open]`)].map(
      (way) => way.dataset.lanstagePart,
    ),
  );
  const focused =
    document.activeElement?.closest(WAY)?.dataset.lanstagePart ?? null;
  for (const part of document.querySelectorAll(LIVE)) {
    const fresh = next.content.querySelector(
      `[data-lanstage-live="${part.dataset.lanstageLive}"]`,
    );
    if (fresh) part.replaceWith(document.adoptNode(fresh));
  }
  for (const way of document.querySelectorAll(WAY))
    if (open.has(way.dataset.lanstagePart)) way.open = true;
  if (focused !== null)
    document
      .querySelector(
        `${WAY}[data-lanstage-part="${CSS.escape(focused)}"] > summary`,
      )
      ?.focus({ preventScroll: true });
}

async function tick() {
  if (reading || document.visibilityState !== "visible") return;
  reading = true;
  try {
    const res = await fetch(LIVE_PARTS);
    // Signed out (sent on to sign-in) or refused: keep the last check; the next page says why.
    if (!res.ok || res.redirected) return;
    const next = document.createElement("template");
    next.innerHTML = await res.text();
    if (!selecting()) {
      swap(next);
      document.dispatchEvent(new Event("lanstage-health-swapped"));
    }
  } catch {
    // Nothing answered: the last check stays on screen, with its time.
  } finally {
    reading = false;
  }
}

function follow() {
  clearInterval(timer);
  if (document.visibilityState === "visible")
    timer = setInterval(tick, EVERY_MS);
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") tick();
  follow();
});
follow();
