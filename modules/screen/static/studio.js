/*
 * The Screen studio's controls (step 3 plan U5–U8). Every change goes through the JSON API, which
 * checks the right and audits; the page then reloads, or, for a command, only says it was sent.
 * Destructive actions ask with a second tap, never a native dialog (brief N1). Strings come from the
 * page's JSON block, in the event's language.
 */
"use strict";

(() => {
  const NOTICE_KEY = "lanstage-studio-notice";
  const text = JSON.parse(document.getElementById("lanstage-studio-text")?.textContent || "{}");
  const notice = document.querySelector(".lanstage-studio-notice");
  const say = (key, values = {}) =>
    (text[key] || key).replace(/\{([a-z_]+)\}/g, (whole, name) =>
      name in values ? String(values[name]) : whole,
    );

  /** `key.one` for one, `key` otherwise, when the catalogue has both (as messages.ts's counted). */
  const counted = (key, count, values = {}) =>
    say(count === 1 && `${key}.one` in text ? `${key}.one` : key, { count, ...values });

  function show(message, action) {
    if (notice === null) return;
    notice.replaceChildren(message);
    if (action) notice.append(" ", action);
    notice.hidden = false;
    notice.scrollIntoView({ block: "nearest" });
  }
  const carried = sessionStorage.getItem(NOTICE_KEY);
  if (carried !== null) {
    sessionStorage.removeItem(NOTICE_KEY);
    show(carried);
  }
  // The address as opened: studio-devices.js drops `?paired=` from the bar for a later reload or
  // bookmark, not from the live reads or a save's reload, so the just-paired panel stays this visit.
  const source = location.pathname + location.search;
  const reloadWith = (message, next) => {
    if (message) sessionStorage.setItem(NOTICE_KEY, message);
    if (next) location.assign(next);
    else if (location.pathname + location.search !== source) location.assign(source);
    else location.reload();
  };

  /** A call that never reached the server (offline, a dropped connection) answers status 0. */
  async function api(method, url, body) {
    // A removal still waiting with its Undo goes out first, so changes keep their order (#1603).
    await window.lanstageUndo?.flush();
    let response;
    try {
      response = await fetch(url, {
        method,
        credentials: "same-origin",
        headers: body === undefined ? {} : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      return { status: 0, ok: false, data: null };
    }
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    return { status: response.status, ok: response.ok, data };
  }
  const failure = (r) =>
    r.status >= 500 || !r.data?.error?.message
      ? say("error.failed")
      : say("error.refused", { message: r.data.error.message });
  // The zone editor's own script (static/studio-zone.js) acts through the same helpers.
  // A question's data-ask-* parts from the words `<key>_ask`, `_follows`, `_loss` and `_act`.
  const askOf = (key) => ({
    askTitle: say(`${key}_ask`),
    askFollows: say(`${key}_follows`),
    askLoss: say(`${key}_loss`),
    askAct: say(`${key}_act`),
  });
  window.lanstageStudio = { api, asked, askOf, counted, failure, reloadWith, say, show, notice };

  // What can't be brought back asks on the page first (data-ask-*, @lanstage/ui askAttrs; the
  // shell's undo.js draws the question, #1603).
  function asked(button) {
    const d = button.dataset;
    if (!d.askTitle) return Promise.resolve(true);
    const parts = { title: d.askTitle, follows: d.askFollows, loss: d.askLoss, act: d.askAct };
    return window.lanstageUndo.ask({ ...parts, keep: d.askKeep, near: button });
  }

  document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-call]");
    if (button === null || !(await asked(button))) return;
    button.disabled = true;
    const body = button.dataset.body ? JSON.parse(button.dataset.body) : undefined;
    const r = await api(button.dataset.call, button.dataset.url, body);
    button.disabled = false;
    if (!r.ok) return show(failure(r));
    // A change with a way back (data-back-body: the body that puts it back) offers Undo on the
    // page drawn again, in place of the notice.
    const back = button.dataset.backBody;
    if (back) {
      const headers = { "content-type": "application/json" };
      const way = { url: button.dataset.url, method: button.dataset.call, body: back, headers };
      window.lanstageUndo.later({ text: button.dataset.done, back: way });
    }
    if (button.dataset.stay !== undefined) return show(button.dataset.done || "");
    reloadWith(back ? "" : button.dataset.done, button.dataset.next);
  });

  // The remote's Hold menu (shape-words.ts, remoteHold): a button, not a <details>, so Let go can
  // sit beside it and the open menu take the card's whole width below both.
  document.addEventListener("click", (event) => {
    const toggle = event.target.closest("[data-hold-menu]");
    if (toggle === null) return;
    const open = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(open));
    document.getElementById(toggle.getAttribute("aria-controls")).hidden = !open;
  });

  // Live views: loaded while on screen and let go off it, so a long fleet never holds more open
  // streams than the 20 a session may have (contracts/screen.md, A zone for a session).
  const frames = document.querySelectorAll("iframe[data-src]");
  if (frames.length > 0 && "IntersectionObserver" in window) {
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const frame = e.target;
        if (e.isIntersecting && !frame.getAttribute("src")) frame.src = frame.dataset.src;
        if (!e.isIntersecting && frame.getAttribute("src")) frame.removeAttribute("src");
      }
    });
    frames.forEach((f) => seen.observe(f));
  } else frames.forEach((f) => (f.src = f.dataset.src));

  // Each live view drawn at its screen's size (1920×1080, or 1080×1920 upright) is scaled to the
  // box that holds it (static/studio.css); offsetWidth is that size, as a transform leaves it.
  const fit = new ResizeObserver((entries) => {
    for (const e of entries) {
      const frame = e.target.querySelector(":scope > iframe");
      if (frame) frame.style.transform = `scale(${e.contentRect.width / frame.offsetWidth})`;
    }
  });
  document
    .querySelectorAll(".lanstage-studio-thumb iframe")
    .forEach((frame) => fit.observe(frame.parentElement));

  // Health and counts stay current: the page is read again and each `data-live` part replaced,
  // every 10 s, or every 2 s while a part holds a `data-live-fast` mark (a deck rendering).
  const live = document.querySelectorAll("[data-live]");
  if (live.length > 0) {
    let ticks = 0;
    setInterval(async () => {
      ticks += 1;
      if (document.hidden) return;
      if (ticks % 5 !== 0 && document.querySelector("[data-live-fast]") === null) return;
      const response = await fetch(source, {
        credentials: "same-origin",
      });
      if (!response.ok) return;
      const fresh = new DOMParser().parseFromString(await response.text(), "text/html");
      for (const part of document.querySelectorAll("[data-live]")) {
        const next = fresh.querySelector(`[data-live="${CSS.escape(part.dataset.live)}"]`);
        if (next && next.innerHTML !== part.innerHTML) {
          const open = part.querySelector("details")?.open;
          part.innerHTML = next.innerHTML;
          const details = part.querySelector("details");
          if (details && open !== undefined) details.open = open;
        }
      }
    }, 2_000);
  }

  // A device's name and what it shows: a rename and an assignment, each only when it changed.
  for (const form of document.querySelectorAll("form[data-device]")) {
    const before = new FormData(form);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const url = `/api/screen/devices/${encodeURIComponent(form.dataset.device)}`;
      const now = new FormData(form);
      if (now.get("name") !== before.get("name")) {
        const r = await api("PATCH", url, { name: now.get("name") });
        if (!r.ok) return show(failure(r));
      }
      const shows = String(now.get("shows"));
      if (shows !== before.get("shows")) {
        const [kind, key] = [
          shows.slice(0, shows.indexOf(":")),
          shows.slice(shows.indexOf(":") + 1),
        ];
        const r =
          shows === ""
            ? await api("DELETE", `${url}/assignment`)
            : await api(
                "PUT",
                `${url}/assignment`,
                kind === "zone"
                  ? { zone_key: key }
                  : { mirror_of: kind === "device" ? { device_id: key } : { zone_key: key } },
              );
        if (!r.ok) return show(failure(r));
      }
      reloadWith(form.dataset.done);
    });
  }

  // A new zone: the key follows the name until it is edited; the Pulse's hero counts down to the
  // next item, as the contract has Studio offer first.
  const newZone = document.querySelector("form[data-new-zone]");
  if (newZone) {
    const key = newZone.elements.key;
    newZone.elements.name.addEventListener("input", (e) => {
      if (key.dataset.edited) return;
      key.value = e.target.value
        .toLowerCase()
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 32);
    });
    key.addEventListener("input", () => (key.dataset.edited = "1"));
    newZone.addEventListener("submit", async (event) => {
      event.preventDefault();
      const body = {
        key: key.value,
        name: newZone.elements.name.value.trim(),
        regions: { hero: { idle: "next" } },
      };
      const r = await api("POST", "/api/screen/zones", body);
      if (!r.ok) return show(failure(r));
      location.assign(`/admin/screen/zones/${encodeURIComponent(body.key)}`);
    });
  }
})();
