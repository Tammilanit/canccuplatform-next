// The hub's live pages, Schedule (#1556) and Now (#1557), D6 A: the page reads itself again when it
// is shown and once a minute while it is, sending the answer's ETag, so an unchanged page costs a
// 304 and nothing is redrawn or moves (L3 A). A box of Now whose words changed is marked for a
// moment (now.css), the only motion. Schedule's star is posted in place, the page's answer to the
// post drawn as it comes. Without this file the pages still work: the stars are forms, and a
// reload reads the page again.
(() => {
  const EVERY_MS = 60_000;
  const PAGES = "/notify/schedule";
  // Each page by its own class, not by its tag: a page without one (Notify's fixtures) is still
  // swapped. The tag of the answer the page was drawn from makes even the first read after a load
  // a 304 when nothing changed.
  const MAIN = "main.lanstage-sched-page, main.lanstage-now";
  let tag = document.querySelector(MAIN)?.dataset.etag || null;
  let timer = null;

  const MINUTE = 60_000;
  const FOCUSABLE = "a[href], button, summary, input, select, textarea";

  // Now's progress bar: the server leaves its minute out of the tag (now_views.MOVING), so the
  // bar moves here, on every read, a 304 too.
  const fill = () => {
    for (const bar of document.querySelectorAll("progress[data-start][data-end]")) {
      const start = Date.parse(bar.dataset.start);
      if (Number.isNaN(start)) continue;
      const done = Math.max(0, Math.min(bar.max, Math.round((Date.now() - start) / MINUTE)));
      bar.value = done;
      const said = bar.dataset.label || "{done} of {span} minutes";
      bar.setAttribute("aria-label", said.replace("{done}", done).replace("{span}", bar.max));
    }
  };

  // Where a thing sits on the page, so the same thing can be found in the answer: its box and
  // its place among the box's own of the same kind.
  const spot = (el, selector) => {
    const box = el.closest("[data-box]") ?? el.closest(MAIN);
    return `${box?.dataset.box ?? ""}:${[...box.querySelectorAll(selector)].indexOf(el)}`;
  };
  const find = (root, key, selector) =>
    [...root.querySelectorAll(selector)].find((el) => spot(el, selector) === key);

  // More's states and the bell come from the same reads as the boxes (the tag covers them), but
  // stand outside <main>: their words follow here, and the sheet stays as it is, open or not.
  const head = (next) => {
    for (const item of document.querySelectorAll(".lanstage-hubmore__item[data-hub]")) {
      const twin = next.querySelector(`.lanstage-hubmore__item[data-hub="${item.dataset.hub}"]`);
      item.querySelector(".lanstage-hubmore__state")?.remove();
      const state = twin?.querySelector(".lanstage-hubmore__state");
      if (state) item.append(document.importNode(state, true));
    }
    // The bell's count is alerts.js's (#1558), read as this browser reads: a bell with one stays.
    const bell = document.querySelector(".lanstage-hubbell");
    const ring = next.querySelector(".lanstage-hubbell");
    if (bell && ring && !bell.querySelector(".lanstage-hubbell__count")) bell.replaceWith(document.importNode(ring, true));
  };

  const swap = (html) => {
    const next = new DOMParser().parseFromString(html, "text/html");
    const now = document.querySelector(MAIN);
    const drawn = next.querySelector(MAIN);
    if (!now || !drawn) return;
    const fresh = document.importNode(drawn, true);
    const was = new Map([...now.querySelectorAll("[data-box]")].map((b) => [b.dataset.box, b.textContent]));
    for (const box of fresh.querySelectorAll("[data-box]")) {
      if (was.has(box.dataset.box) && was.get(box.dataset.box) !== box.textContent) box.classList.add("lanstage-now__box--changed");
    }
    // An opened Wi-Fi password stays open, and the focus where it was.
    const opened = [...now.querySelectorAll("details[open]")].map((d) => spot(d, "details"));
    const focused = now.contains(document.activeElement) ? spot(document.activeElement, FOCUSABLE) : null;
    for (const key of opened) find(fresh, key, "details")?.setAttribute("open", "");
    // The alerts card stays the one alerts.js set up and showed in the state that fits (#1558).
    const ask = now.querySelector("[data-alerts]");
    if (ask) fresh.querySelector("[data-alerts]")?.replaceWith(ask);
    // So does the offer of the app, as app.js showed it and listens to its buttons (#1559).
    const offer = now.querySelector("[data-app-offer]");
    if (offer) fresh.querySelector("[data-app-offer]")?.replaceWith(offer);
    head(next);
    now.replaceWith(fresh);
    if (focused !== null) find(fresh, focused, FOCUSABLE)?.focus({ preventScroll: true });
    fill();
  };

  const read = async () => {
    fill();
    try {
      const headers = tag ? { "if-none-match": tag } : {};
      const res = await fetch(location.href, { headers, cache: "no-store", credentials: "same-origin" });
      if (res.status === 304) return;
      if (!res.ok && res.status !== 404) return; // keep what is shown; the next read tries again
      tag = res.headers.get("etag");
      swap(await res.text());
    } catch {
      // Offline for a moment: the page stays as it was.
    }
  };

  const tick = () => {
    clearInterval(timer);
    timer = null;
    if (document.visibilityState !== "visible") return;
    timer = setInterval(read, EVERY_MS);
  };

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") read();
    tick();
  });
  tick();
  fill();

  document.addEventListener("submit", async (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement) || !form.classList.contains("lanstage-sched__follow")) return;
    e.preventDefault();
    const button = form.querySelector("button");
    if (button) button.disabled = true;
    try {
      const res = await fetch(form.action, {
        method: "POST",
        body: new URLSearchParams(new FormData(form)),
        credentials: "same-origin",
      });
      // The post answers with a redirect to where the star was tapped, which fetch follows. On a
      // PC that may be the other pane's page (the list beside an item, or the item beside the
      // list): the follow is stored, so this page is read again, never posted a second time.
      const landed = new URL(res.url).pathname;
      if (res.ok && landed === location.pathname) {
        tag = res.headers.get("etag");
        swap(await res.text());
      } else if (res.ok && landed.startsWith(PAGES)) {
        await read();
      } else if (res.ok) {
        location.assign(res.url); // sign-in, say: the post was made, so it is not made again
      } else {
        form.submit();
      }
    } catch {
      form.submit();
    } finally {
      if (button?.isConnected) button.disabled = false;
    }
  });
})();
