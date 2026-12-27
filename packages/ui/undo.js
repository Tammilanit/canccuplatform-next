// The organiser pages' undo bar and in-page question (#1603; step 14 plan, L9 A). Every organiser
// shell loads it from admin (packages/ui shell.ts, lanstage_kit.ui), so no page ever opens the
// browser's own confirm box.
//
// A removal with no way back today is not sent at once: the request is kept here for 10 s while
// the page shows the thing as gone. Undo drops the request, so the same row (and its id) simply
// stays and no screen or person is told anything. The request goes out when the time is up, at
// once when the page is hidden or left (keepalive), and before any other change on the page, so
// changes keep their order. A form's request is built from the form when it goes out: a second
// removal or a save on the same form joins it, so one request goes at the form's one revision,
// with what was typed meanwhile. If the browser dies inside the 10 s, the thing simply stays.
// What already has a way back acts at once, and Undo calls that way back.
(() => {
  if (window.lanstageUndo) return;
  const SECONDS = 10;
  // How long "Undone." or a refusal stays before the bar goes.
  const NOTE_MS = 4000;

  /** The bar on screen: { el, left, timer, send, form, picks, back, undo, hide, hovered } or null. */
  let current = null;
  /** The request on its way: the next goes after it, at the revision it left. Answers its outcome. */
  let sending = Promise.resolve(true);
  /** The question on screen: { el, resolve } or null. */
  let asking = null;
  /** Forms let through once after a waiting request went out first. */
  const passing = new WeakSet();

  function region() {
    let el = document.querySelector(".lanstage-undo-region");
    if (el === null) {
      el = document.createElement("div");
      el.className = "lanstage-undo-region";
      document.body.append(el);
    }
    return el;
  }

  /** Takes a bar off the page; focus inside it goes to the page's heading, never to <body>. */
  function drop(el) {
    if (el.contains(document.activeElement)) {
      const heading = document.querySelector("main h1, h1");
      if (heading !== null) {
        if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
        heading.focus();
      }
    }
    el.remove();
  }

  // Hidden through the style, which wins over a page's own display rule (the hidden attribute
  // loses to any), and put back as it was.
  function shown(hide, visible) {
    for (const el of hide) {
      if (!visible) {
        el.dataset.lanstageUndoWas = el.style.getPropertyValue("display");
        el.style.setProperty("display", "none", "important");
        continue;
      }
      el.style.removeProperty("display");
      if (el.dataset.lanstageUndoWas) el.style.setProperty("display", el.dataset.lanstageUndoWas);
      delete el.dataset.lanstageUndoWas;
    }
  }

  /** A short note in the bar's place (after an undo or a refusal), read out by its status role. */
  function note(text) {
    const el = document.createElement("div");
    el.className = "lanstage-undo";
    el.innerHTML = '<p class="lanstage-undo__text" role="status"></p>';
    el.firstChild.textContent = text;
    region().append(el);
    setTimeout(() => drop(el), NOTE_MS);
  }

  async function messageOf(response) {
    const data = await response.json().catch(() => null);
    const said = data?.error?.message;
    return typeof said === "string" && said !== ""
      ? said
      : "it was changed meanwhile. Reload the page to see it.";
  }

  /** Sends a request; answers its response when it was done, otherwise null, said in a note. */
  async function go(request, keepalive) {
    let response;
    try {
      response = await fetch(request.url, {
        method: request.method ?? "POST",
        body: request.body,
        headers: request.headers,
        credentials: "same-origin",
        keepalive,
      });
    } catch {
      response = null;
    }
    if (response !== null && response.ok) return response;
    note(
      `Couldn't do that: ${response === null ? "the connection failed." : await messageOf(response)}`,
    );
    return null;
  }

  function stop(bar) {
    clearInterval(bar.timer);
    if (current === bar) current = null;
  }

  /** Everything a waiting form request hides: each of its removals' things. */
  const hiddenBy = (bar) => (bar.picks ? bar.picks.flatMap((p) => p.hide) : bar.hide);

  // The page drawn again after a form's request, while another change follows on this page: its
  // revisions go into this page's forms of the same address, so the next change is sent at the
  // revision the server now holds instead of being refused as stale.
  async function freshen(response) {
    const drawn = new DOMParser().parseFromString(await response.text(), "text/html");
    const revisions = new Map();
    for (const f of drawn.querySelectorAll("form")) {
      const r = f.querySelector('input[name="revision"]');
      if (r !== null) revisions.set(f.getAttribute("action"), r.value);
    }
    for (const f of document.querySelectorAll("form")) {
      const r = f.querySelector('input[name="revision"]');
      const fresh = revisions.get(f.getAttribute("action"));
      if (r !== null && fresh !== undefined) r.value = fresh;
    }
  }

  /** Sends one bar's request; answers whether it was done. */
  async function send(bar, keepalive, follows) {
    // A page with requests of its own (the bot's) passes a function, which tells its own outcome.
    if (typeof bar.send === "function") return (await bar.send(keepalive)) !== false;
    if (!bar.send && !bar.form) return true;
    const response = await go(bar.form ? requestOf(bar.form, bar.picks) : bar.send, keepalive);
    if (response === null) {
      shown(hiddenBy(bar), true);
      return false;
    }
    // The page of a gone thing goes on to `next`.
    if (bar.next && !keepalive) location.assign(bar.next);
    if (keepalive || bar.next || !bar.form || !response.redirected) return true;
    // A form's request lands where the server sent it: the page drawn again with fresh revisions
    // or with its refusal (the TS pages' back() puts it in `error`), as the form itself would.
    // When another change follows here, the page stays, so that change is not lost.
    const refused = new URL(response.url).searchParams.get("error");
    if (!follows) location.assign(response.url);
    else if (refused !== null) {
      note(`Couldn't do that: ${refused}`);
      shown(hiddenBy(bar), true);
    } else await freshen(response).catch(() => {});
    return refused === null;
  }

  /**
   * Sends a waiting request now, after any still on its way; resolves to whether it was done.
   * `follows`: another change on this page comes next.
   */
  function flush(keepalive = false, follows = false) {
    const bar = current;
    if (bar === null) return sending;
    stop(bar);
    drop(bar.el);
    sending = sending.then(() => send(bar, keepalive, follows)).catch(() => false);
    return sending;
  }

  async function undo(bar) {
    stop(bar);
    drop(bar.el);
    if (bar.back && !(await go(bar.back, false))) return;
    shown(bar.hide, true);
    bar.undo?.();
    note("Undone.");
    // The earlier removals this one joined lost their own Undo then; they still go.
    if (bar.picks?.length > 1) {
      const rest = { ...bar, picks: bar.picks.slice(0, -1) };
      sending = sending.then(() => send(rest, false, false)).catch(() => false);
    }
  }

  /**
   * Offers Undo for 10 s. `send`: the request kept until then ({ url, method, body, headers }, or
   * a function of `keepalive` that sends it);
   * `back`: the way back called on Undo; `undo`: a function that puts a page-only change back;
   * `hide`: elements hidden while the request waits, shown again on Undo or a refusal; `next`: the
   * page to go to once the request went out (the gone thing's own page). From a form: `form` and
   * `picks` ({ submitter, hide } each, this one last), the request built from them as it goes;
   * `joins`: the bar on screen waits on the same form, whose request this one takes over.
   */
  function offer(o) {
    // One bar at a time: the earlier one's request goes out first, so changes keep their order.
    let before = sending;
    const joined = o.joins ? current : null;
    if (joined !== null) {
      stop(joined);
      drop(joined.el);
    } else before = flush(false, true);
    const hide = o.hide ? [].concat(o.hide).filter(Boolean) : [];
    shown(hide, false);
    const el = document.createElement("div");
    el.className = "lanstage-undo";
    el.innerHTML =
      '<p class="lanstage-undo__text" role="status"></p><button type="button" class="lanstage-undo__button"></button>';
    el.firstChild.textContent = o.text;
    const button = el.lastChild;
    const bar = { ...o, el, left: SECONDS, hide, hovered: false };
    const label = () => (button.textContent = `Undo · ${bar.left} s`);
    label();
    button.addEventListener("click", () => undo(bar));
    // The time stops while the bar has focus or the pointer is on it.
    el.addEventListener("pointerenter", () => (bar.hovered = true));
    el.addEventListener("pointerleave", () => (bar.hovered = false));
    bar.timer = setInterval(() => {
      if (bar.hovered || el.contains(document.activeElement)) return;
      bar.left -= 1;
      if (bar.left > 0) return label();
      if (current === bar) flush();
    }, 1000);
    current = bar;
    region().append(el);
    return before;
  }

  function settle(answer) {
    if (asking === null) return;
    const { el, resolve, near } = asking;
    asking = null;
    el.remove();
    if (near?.isConnected) near.focus?.();
    resolve(answer);
  }

  /**
   * Asks on the page before what can't be brought back (confirm-390.png): the title, what
   * follows, the loss, then the button that does it and the one that keeps. Resolves true on the
   * first; false on keep or Escape. Focus starts on keep.
   */
  function ask(o) {
    settle(false);
    const el = document.createElement("section");
    el.className = "lanstage-ask";
    el.setAttribute("role", "group");
    el.innerHTML =
      '<h2 class="lanstage-ask__title"></h2><p class="lanstage-ask__follows"></p><p class="lanstage-ask__loss"></p>' +
      '<div class="lanstage-ask__actions"><button type="button" class="lanstage-button lanstage-button--danger-ghost" data-ask-answer="act"></button>' +
      '<button type="button" class="lanstage-button lanstage-button--secondary" data-ask-answer="keep"></button></div>';
    const title = el.querySelector(".lanstage-ask__title");
    title.id = `lanstage-ask-${Date.now()}`;
    el.setAttribute("aria-labelledby", title.id);
    title.textContent = o.title;
    el.querySelector(".lanstage-ask__follows").textContent = o.follows ?? "";
    el.querySelector(".lanstage-ask__loss").textContent = o.loss ?? "";
    el.querySelector('[data-ask-answer="act"]').textContent = o.act;
    el.querySelector('[data-ask-answer="keep"]').textContent = o.keep ?? "Keep it";
    for (const p of el.querySelectorAll("p")) p.hidden = p.textContent === "";
    const near = o.near ?? null;
    const anchor = near?.closest("form, .lanstage-cluster, .lanstage-card__foot") ?? near;
    if (anchor?.isConnected) anchor.after(el);
    else (document.querySelector("main") ?? document.body).prepend(el);
    return new Promise((resolve) => {
      asking = { el, resolve, near };
      el.addEventListener("click", (event) => {
        const answer = event.target.closest("[data-ask-answer]")?.dataset.askAnswer;
        if (answer) settle(answer === "act");
      });
      el.addEventListener("keydown", (event) => {
        if (event.key === "Escape") settle(false);
      });
      el.querySelector('[data-ask-answer="keep"]').focus();
    });
  }

  /** The question's parts from an element's data-ask-* attributes (askAttrs, ask_attrs). */
  const partsOf = ({ dataset: d }) => {
    const [title, follows, loss, act] = [d.askTitle, d.askFollows, d.askLoss, d.askAct];
    return { title, follows, loss, act, keep: d.askKeep };
  };

  /**
   * The request a form sends, built as it goes: the first waiting button submits it and the
   * others on the same form add their name and value.
   */
  function requestOf(form, picks) {
    const [submitter, ...others] = picks.map((p) => p.submitter);
    const data = new FormData(form, submitter ?? null);
    for (const s of others) if (s?.name) data.append(s.name, s.value);
    const multipart = (form.enctype || "").startsWith("multipart/");
    return {
      url: submitter?.getAttribute("formaction") ? submitter.formAction : form.action,
      method: (
        (submitter?.getAttribute("formmethod") && submitter.formMethod) ||
        form.method ||
        "post"
      ).toUpperCase(),
      body: multipart ? data : new URLSearchParams(data),
    };
  }

  const hidden = (s) => ({ type: "hidden", name: s.name, value: s.value });

  document.addEventListener(
    "submit",
    async (event) => {
      const form = event.target;
      if (passing.has(form)) return void passing.delete(form);
      const submitter = event.submitter;
      const pick = (attr) =>
        submitter?.hasAttribute(attr) ? submitter : form.hasAttribute(attr) ? form : null;
      const asks = pick("data-lanstage-ask");
      const undoes = pick("data-lanstage-undo");
      const waits = current !== null && (current.send !== undefined || current.form !== undefined);
      if (asks === null && undoes === null && !waits) return;
      const earlier = current?.form === form ? current : null;
      if (asks === null && undoes === null && earlier !== null) {
        // A save on the form a removal waits on carries that removal, at the form's one revision,
        // and goes on as the form's own.
        stop(earlier);
        drop(earlier.el);
        for (const { submitter: s } of earlier.picks) {
          if (s?.name) form.append(Object.assign(document.createElement("input"), hidden(s)));
        }
        return;
      }
      // Held here: the page's own submit handlers (the bot's) see it only when it goes on.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (asks !== null && !(await ask({ ...partsOf(asks), near: submitter ?? form }))) return;
      if (undoes !== null) {
        const d = undoes.dataset;
        const hide = d.undoHide ? [...document.querySelectorAll(d.undoHide)] : [];
        const picks = [...(current?.form === form ? current.picks : []), { submitter, hide }];
        const joins = picks.length > 1;
        return void offer({ text: d.undoText, form, picks, hide, next: d.undoNext, joins });
      }
      if (!(await flush(false, true))) return;
      passing.add(form);
      form.requestSubmit(submitter ?? undefined);
    },
    true,
  );

  // A way back after a change made at once on a page that is drawn again after it (Studio): kept
  // across the reload for a moment, then offered there (only its request survives a reload).
  const LATER = "lanstage-undo-later";
  function later(o) {
    sessionStorage.setItem(LATER, JSON.stringify({ text: o.text, back: o.back, at: Date.now() }));
  }
  function resume() {
    const kept = sessionStorage.getItem(LATER);
    if (kept === null) return;
    sessionStorage.removeItem(LATER);
    const o = JSON.parse(kept);
    // A page that took longer than this to come back offers nothing: its 10 s would be stale.
    if (Date.now() - o.at < 5000)
      offer({ text: o.text, back: o.back, undo: () => location.reload() });
  }

  // A way back the server offers after a change it made at once (undoBar, undo_bar): drawn in the
  // page, then counted here. Its address parameter goes, so a reload draws no bar.
  function wire(el) {
    const back = { url: el.dataset.undoBack, method: el.dataset.undoMethod || "POST" };
    if (el.dataset.undoBody) {
      back.body = el.dataset.undoBody;
      back.headers = { "content-type": "application/json" };
    }
    const strip = el.dataset.undoStrip;
    if (strip) {
      const url = new URL(window.location.href);
      url.searchParams.delete(strip);
      history.replaceState(history.state, "", url);
    }
    el.remove();
    offer({
      text: el.textContent.trim(),
      back,
      // Drawn as a bare attribute (attrs, undo_bar), so its value is "".
      undo: el.hasAttribute("data-undo-reload") ? () => location.reload() : undefined,
    });
  }
  const start = () => {
    resume();
    document.querySelectorAll("[data-lanstage-undo-bar]").forEach(wire);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();

  window.addEventListener("pagehide", () => flush(true));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush(true);
  });

  window.lanstageUndo = { offer, flush, ask, later };
})();
