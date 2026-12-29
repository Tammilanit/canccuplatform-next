// The Moments pages' script: the emergency's press and hold, On air kept live, Priorities' drag
// and drop and its preview in the real player, and the rules' sliders; the sound desk has its own
// (sound-desk.js), and the Scenes editor's layout pickers' face. Each page works without it
// (contracts/moments.md, Pages).
"use strict";
(function () {
  // The player previews draw a 1920 × 1080 screen, scaled to their box's width (organiser.css).
  const scaled = new ResizeObserver((entries) => {
    for (const { target } of entries)
      target.style.setProperty("--lanstage-preview-scale", String(target.clientWidth / 1920));
  });
  for (const box of document.querySelectorAll(".moments-preview__frame")) scaled.observe(box);
  // Emergency (mockup 07): only a 2-second hold sends; a click or a short press does nothing.
  for (const form of document.querySelectorAll("form[data-hold-to-start]")) {
    const button = form.querySelector("[data-hold-ms]");
    const ms = Number(button.dataset.holdMs);
    let timer = null;
    const stop = () => {
      clearTimeout(timer);
      timer = null;
      button.classList.remove("moments-hold--holding");
    };
    const start = (event) => {
      event.preventDefault();
      if (timer !== null) return;
      button.classList.add("moments-hold--holding");
      timer = setTimeout(() => {
        const held = document.createElement("input");
        held.type = "hidden";
        held.name = "held";
        held.value = "yes";
        form.append(held);
        form.submit();
      }, ms);
    };
    form.addEventListener("submit", (event) => event.preventDefault());
    button.addEventListener("pointerdown", start);
    button.addEventListener("keydown", (event) => {
      if (event.key === " " || event.key === "Enter") start(event);
    });
    for (const end of ["pointerup", "pointerleave", "pointercancel", "keyup", "blur"]) {
      button.addEventListener(end, stop);
    }
  }

  // On air is live: read again every 10 s, unless someone is in the middle of something. An open
  // details ("+n more", a menu) counts too: a reload would close it under the reader.
  if (document.querySelector(".moments-onair")) {
    setTimeout(function again() {
      const busy =
        document.querySelector(".moments-hold--holding") ||
        document.querySelector(".moments-onair details[open]") ||
        document.activeElement?.closest("form");
      if (busy) setTimeout(again, 10000);
      else location.reload();
    }, 10000);
  }

  // Priorities (mockup 08): a class moves by its handle, dragged by a pointer or a finger, or with
  // the arrow keys while the handle has the focus. Emergency has no handle and stays first. A move
  // changes only the draft: Save sends it; the address keeps it, so a reload or Preview has it.
  const order = document.querySelector("[data-order]");
  const orderInput = document.querySelector("[data-order-input]");
  const loadedOrder = orderInput ? orderInput.value : "";
  if (order) {
    const unsaved = document.querySelector("[data-order-unsaved]");
    const said = document.querySelector("[data-order-said]");
    const rows = () => [...order.children];
    const nameOf = (row) => row.querySelector(".moments-order__name").firstChild.textContent.trim();
    // To `at` among the other rows; never above the emergency, the first row.
    const place = (row, at) => {
      const others = rows().filter((r) => r !== row);
      const before = others[Math.max(1, Math.min(at, others.length))] ?? null;
      if (row.nextElementSibling !== before) order.insertBefore(row, before);
    };
    // The draft with `row` where it now is: every other class keeps its place, one the page leaves
    // out (nothing fills it yet) too, so the order sent names every class (#1672) and is the one
    // the no-script arrows send (settings-views.ts, moved; #1675). Moved up, the class goes right
    // before its new shown neighbour below; moved down, right after the one above.
    const withUnshown = (row) => {
      const c = row.dataset.class;
      const shown = rows().map((r) => r.dataset.class);
      const before = orderInput ? orderInput.value.split(",").filter(Boolean) : shown;
      const was = before.filter((x) => shown.includes(x)).indexOf(c);
      const now = shown.indexOf(c);
      if (now === was) return before;
      const next = before.filter((x) => x !== c);
      const at = now < was ? next.indexOf(shown[now + 1]) : next.indexOf(shown[now - 1]) + 1;
      next.splice(at, 0, c);
      return next;
    };
    const changed = (row) => {
      const classes = withUnshown(row);
      if (orderInput) orderInput.value = classes.join(",");
      if (unsaved) unsaved.hidden = false;
      const url = new URL(location.href);
      url.searchParams.set("order", classes.join(","));
      for (const key of ["done", "error", "preview"]) url.searchParams.delete(key);
      history.replaceState(null, "", url);
      said.textContent = `${nameOf(row)}: ${rows().indexOf(row) + 1} of ${rows().length}`;
    };
    for (const handle of order.querySelectorAll("[data-order-handle]")) {
      const row = handle.closest("li");
      handle.addEventListener("keydown", (event) => {
        const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
        if (by === undefined) return;
        event.preventDefault();
        const at = rows().indexOf(row) + by;
        if (at < 1 || at >= rows().length) return;
        place(row, at);
        handle.focus();
        changed(row);
      });
      // A moved row leaves the document for a moment, which drops its pointer capture, so the
      // drag listens on the document until the pointer lets go.
      handle.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        row.classList.add("moments-order__row--dragging");
        const from = rows().indexOf(row);
        const done = new AbortController();
        const mine = { signal: done.signal };
        const pointer = (e) => e.pointerId === event.pointerId;
        // The row goes before the first other row whose middle is below the pointer.
        document.addEventListener(
          "pointermove",
          (e) => {
            if (!pointer(e)) return;
            const others = rows().filter((r) => r !== row);
            const at = others.findIndex((r) => {
              const box = r.getBoundingClientRect();
              return e.clientY < box.top + box.height / 2;
            });
            place(row, at === -1 ? others.length : at);
          },
          mine,
        );
        const end = (e) => {
          if (!pointer(e)) return;
          done.abort();
          row.classList.remove("moments-order__row--dragging");
          if (rows().indexOf(row) !== from) changed(row);
          handle.focus();
        };
        document.addEventListener("pointerup", end, mine);
        document.addEventListener("pointercancel", end, mine);
      });
    }
  }

  // The built-in rules: the slider's value in words as it moves (the server draws the first).
  for (const range of document.querySelectorAll("[data-seconds]")) {
    const out = range.parentElement.querySelector("[data-seconds-out]");
    range.addEventListener("input", () => {
      const n = Number(range.value);
      const m = Math.floor(n / 60);
      out.textContent = n < 60 ? `${n} s` : n % 60 === 0 ? `${m} min` : `${m} min ${n % 60} s`;
    });
  }

  // Priorities: Screen's zone preview path composes the zone with the running moments ranked as
  // this page's order ranks them, and the real player in the frame draws it. The ranks come from
  // the server, so after a move Preview reloads the page with the draft and draws on load.
  const run = document.querySelector("[data-preview-run]");
  if (run) {
    const frame = document.querySelector("iframe[data-preview]");
    const note = document.querySelector("[data-preview-note]");
    const zone = encodeURIComponent(frame.dataset.zone);
    const ranks = Object.entries(JSON.parse(frame.dataset.ranks)).map(
      ([id, rank]) => `${id}:${rank}`,
    );
    const say = (text) => {
      note.textContent = text;
      note.hidden = text === "";
    };
    run.addEventListener("click", async () => {
      if (orderInput && orderInput.value !== loadedOrder) {
        const url = new URL(location.href);
        url.searchParams.set("preview", "1");
        location.assign(url);
        return;
      }
      say("");
      const json = { "content-type": "application/json" };
      const got = await fetch(`/api/screen/zones/${zone}`, { headers: json });
      if (!got.ok)
        return say("The zone could not be read: the preview needs the right to edit zones.");
      const query = ranks.length === 0 ? "" : `?ranks=${encodeURIComponent(ranks.join(","))}`;
      const res = await fetch(`/api/screen/zones/${zone}/preview${query}`, {
        method: "POST",
        headers: json,
        body: JSON.stringify(await got.json()),
      });
      if (!res.ok) return say("Screen could not draw the preview just now.");
      frame.contentWindow.postMessage(
        { type: "lanstage-screen-preview", state: await res.json() },
        location.origin,
      );
      say(ranks.length === 0 ? "Nothing is live: the zone plays its rotation." : "");
    });
    // The player in the frame listens once it has loaded.
    if (frame.hasAttribute("data-preview-auto"))
      frame.addEventListener("load", () => run.click(), { once: true });
  }

  // The composer's level (#780, D17): a placement and a push still at the old level's default
  // follow the new level at once; one the organiser changed stays. pages.ts does the same on post.
  const levels = document.querySelectorAll("[data-announce-level] input[name=level]");
  if (levels.length > 0) {
    const place = { info: "rail", important: "hero", urgent: "full" };
    const pushes = (level) => level !== "info";
    let was = document.querySelector("[data-announce-level] input[name=level]:checked")?.value;
    for (const input of levels)
      input.addEventListener("change", () => {
        const at = document.querySelector(`input[name=placement][value="${place[was]}"]`);
        if (at?.checked) {
          const next = document.querySelector(
            `input[name=placement][value="${place[input.value]}"]`,
          );
          if (next) next.checked = true;
        }
        const push = document.querySelector("input[name=ch_push]");
        if (push && push.checked === pushes(was)) push.checked = pushes(input.value);
        was = input.value;
        // The server compares the post against the level the organiser last saw (pages.ts).
        const seen = document.querySelector("input[name=level_was]");
        if (seen) seen.value = input.value;
      });
  }

  // Announcements (U11): the card in the real player before it goes out. Screen's zone preview
  // composes the zone as it is now; the card takes the first region of its chain that the layout
  // has and no higher claim holds, as Screen would place it, and the ticker line the ticker.
  const announce = document.querySelector("iframe[data-announce-preview]");
  if (announce) {
    const note = document.querySelector("[data-preview-note]");
    const zone = encodeURIComponent(announce.dataset.zone);
    const json = { "content-type": "application/json" };
    const draw = async () => {
      const got = await fetch(`/api/screen/zones/${zone}`, { headers: json });
      if (!got.ok) {
        note.textContent = "The player preview needs the right to edit zones; the texts are below.";
        return;
      }
      const res = await fetch(`/api/screen/zones/${zone}/preview`, {
        method: "POST",
        headers: json,
        body: JSON.stringify(await got.json()),
      });
      if (!res.ok) return;
      const state = await res.json();
      const now = new Date().toISOString();
      const claim = (role, template, content) => ({
        override_id: `preview-${role}`,
        hidden: false,
        role,
        rank: 80,
        template,
        content,
        steps: null,
        sound: null,
        on_end: "resume",
        starts_at: now,
        ends_at: null,
        expires_at: null,
      });
      const region = (role) => state.regions.find((r) => r.role === role);
      const free = (role) => region(role) && !(region(role).claim && region(role).claim.rank > 80);
      const role = JSON.parse(announce.dataset.chain).find(free);
      if (role) region(role).claim = claim(role, "announcement", JSON.parse(announce.dataset.card));
      const line = announce.dataset.line;
      if (line && role !== "ticker" && free("ticker")) {
        const urgent = announce.dataset.urgent === "true";
        region("ticker").claim = claim("ticker", "ticker", {
          text: line,
          until: null,
          source: "moments",
          urgent,
          updated: false,
        });
      }
      announce.contentWindow.postMessage(
        { type: "lanstage-screen-preview", state },
        location.origin,
      );
    };
    // The frame's player listens once it has loaded; drawing again on load covers a slow frame.
    announce.addEventListener("load", () => void draw());
    void draw();
  }
  // Scenes (#1705): a layout picker's face shows the one picked. A click on a picture closes the
  // list, as do Enter and Escape (the arrow keys only move the pick). Without this the face shows
  // the stored one, and the form still sends the pick.
  for (const pick of document.querySelectorAll("details.moments-pick")) {
    const face = pick.querySelector("[data-pick-face]");
    const close = () => {
      pick.open = false;
      pick.querySelector("summary")?.focus();
    };
    pick.addEventListener("change", (event) => {
      const option = event.target.closest(".moments-pick__opt");
      if (face === null || option === null) return;
      const parts = [...option.childNodes].filter((n) => n.nodeName !== "INPUT");
      face.replaceChildren(...parts.map((n) => n.cloneNode(true)));
    });
    pick.addEventListener("click", (event) => {
      if (event.detail > 0 && event.target.closest(".moments-pick__opt") !== null) close();
    });
    pick.addEventListener("keydown", (event) => {
      if (!pick.open || (event.key !== "Enter" && event.key !== "Escape")) return;
      if (event.target.closest(".moments-pick__menu") === null && event.key === "Enter") return;
      event.preventDefault();
      close();
    });
  }
})();
