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

  const swap = (html) => {
    const next = new DOMParser().parseFromString(html, "text/html");
    const now = document.querySelector(MAIN);
    const fresh = next.querySelector(MAIN);
    if (!now || !fresh) return;
    const was = new Map([...now.querySelectorAll("[data-box]")].map((b) => [b.dataset.box, b.textContent]));
    for (const box of fresh.querySelectorAll("[data-box]")) {
      if (was.has(box.dataset.box) && was.get(box.dataset.box) !== box.textContent) box.classList.add("lanstage-now__box--changed");
    }
    now.replaceWith(fresh);
  };

  const read = async () => {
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
