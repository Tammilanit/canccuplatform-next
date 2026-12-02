/*
 * The Studio pages' controls (plan issue-185 D8, D10; issue-784 D3). Each `data-action` control
 * calls the JSON API, which checks every right itself. Make it yours (its saves in studio-brand.js)
 * and the gallery's looks save without a reload, one save at a time (#911): after each answer, and before the next save,
 * studio-live.js draws the page's parts again and the frames follow; a stale save (409) says
 * another organiser changed the draft and saves nothing over it. The other actions reload, so the
 * page shows the draft as stored, and a refusal is carried over the reload and said in words,
 * with no native dialog (brief N1).
 */
"use strict";

(() => {
  const NOTICE_KEY = "canccu-studio-notice";
  const root = document.querySelector(".canccu-studio");
  const notice = document.querySelector(".canccu-studio-notice");

  /** The page's one idea of the draft (studio-live.js): every answer goes there, and is read there. */
  const draft = () => window.canccuStudioDraft;
  const draftVersion = () => draft()?.version();
  const answered = (version) => draft()?.answered(version);

  function show(message) {
    if (notice === null) return;
    notice.textContent = message;
    notice.hidden = false;
  }

  const carried = sessionStorage.getItem(NOTICE_KEY);
  if (carried !== null) {
    sessionStorage.removeItem(NOTICE_KEY);
    show(carried);
  }

  function messageOf(data, status) {
    const error = data?.error;
    if (error === undefined) return `The request failed (${status}).`;
    // A right's id stays in the server log, never on the page (UX audit B3).
    if (error.code === "missing_right") {
      return "Your role doesn't include this. If you need it, ask an event owner to add it to your role.";
    }
    // In words: a file's name before its message, never a path into theme.yaml (UX audit C1).
    const problems = (error.problems ?? [])
      .filter((p) => p.severity === "error")
      .map((p) =>
        !p.path || p.path.startsWith("theme.yaml") ? p.message : `${p.path}: ${p.message}`,
      );
    return [error.message, ...problems].join(" ");
  }

  /** One API call; a JSON body, or a file's bytes as they are. Throws the API's message. */
  async function call(method, url, body, type) {
    const init = { method, headers: {}, credentials: "same-origin" };
    if (body instanceof Blob) {
      init.body = body;
      init.headers["content-type"] = type || body.type || "application/octet-stream";
    } else if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers["content-type"] = "application/json";
    }
    const res = await fetch(url, init);
    if (res.status === 204) return undefined;
    const data = await res.json().catch(() => undefined);
    if (!res.ok)
      throw Object.assign(new Error(messageOf(data, res.status)), { status: res.status });
    return data;
  }

  const query = (params) =>
    Object.entries(params)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join("&");

  /** A package replaces the draft's content, or starts the draft when there is none. */
  function putPackage(zip) {
    const q = query({ draft_version: draftVersion() });
    return call("PUT", `/api/theming/draft/package${q ? `?${q}` : ""}`, zip, "application/zip");
  }

  /** The form's own check failed: nothing was sent, so the page stays with what was typed. */
  class Invalid extends Error {}
  /** The call went through, but the page must be read again whole. */
  class Reload extends Error {}

  /** A look from the gallery, or Reset to the draft's own (plan issue-784 D11). */
  async function applyPreset(el) {
    const version = draftVersion();
    // Tried as its apply is sent, never on a click a dialog may stop; without a draft, the reload.
    const vars = version !== undefined && el.dataset.vars ? JSON.parse(el.dataset.vars) : undefined;
    if (vars !== undefined) {
      draft()?.tryVars(vars);
      // The apply carries the look: its re-read takes it out of the tried values (#911).
      draft()?.sending();
    }
    const applied = await call("PUT", "/api/theming/draft/preset", {
      preset: el.dataset.preset,
      scheme: el.dataset.scheme,
      ...(version === undefined ? {} : { draft_version: version }),
    }).catch((err) => {
      if (vars !== undefined) draft()?.drop(Object.keys(vars));
      throw err;
    });
    el.closest("dialog")?.close();
    for (const b of document.querySelectorAll('[data-action="preset"][aria-pressed]'))
      b.setAttribute("aria-pressed", String(b === el));
    answered(applied.draft_version);
    // Without a draft before, the page has none of a draft's parts yet; and Make it yours's form
    // still holds the old choices, which its next save would send back over the preset's.
    if (
      version === undefined ||
      document.querySelector('form[data-action="brand"], form[data-autosave]') !== null
    )
      throw new Reload();
  }

  const ACTIONS = {
    start: () => call("POST", "/api/theming/draft", { from: "current" }),
    preset: applyPreset,
    import: (form) => putPackage(form.elements.namedItem("import").files[0]),
    publish: () => call("POST", "/api/theming/draft/publish", { draft_version: draftVersion() }),
    "font-system": (el) =>
      call("PATCH", "/api/theming/draft/tokens", {
        draft_version: draftVersion(),
        tokens: { fonts: { [el.dataset.token]: null } },
      }),
    discard: () => call("DELETE", `/api/theming/draft?${query({ draft_version: draftVersion() })}`),
    restore: (el) =>
      call("POST", `/api/theming/revisions/${el.dataset.revision}/restore`, {
        current_revision: Number(root.dataset.currentRevision),
      }),
    simple: () =>
      call("POST", "/api/theming/draft/mode", {
        draft_version: draftVersion(),
        mode: "simple",
        remove_advanced: true,
      }),
  };

  // Advanced's actions (studio-advanced.js) use the same calls, refusals and reloads.
  window.canccuStudio = { call, query, draftVersion, Invalid, Reload };
  /** An action of this page, or one another script of it adds (`autosave` and `live` as below). */
  const actionOf = (name) => ACTIONS[name] ?? window.canccuStudioActions?.[name];

  let busy = false;
  /** The forms that save as they change: the brand kit has no Save (UX audit C2). */
  const autosaves = (action) => action?.autosave === true;
  /** What saves without reloading the page: the frames follow it live (studio-live.js, D3). */
  const isLive = (action) => action === applyPreset || action.live === true;
  /** Set once another organiser's change refused a save: nothing more is saved over it. */
  let conflicted = false;
  const AUTO = 'form[data-action="brand"], form[data-action="font"], form[data-autosave]';
  const autoSaved = () => [...document.querySelectorAll(AUTO)];
  /**
   * Forms the person changed since their last send. Only their own input counts: a part a refresh
   * draws again (a logo's plate choices, the box opacity raised) is no change to save (#911).
   */
  const touched = new Set();
  for (const type of ["input", "change"]) {
    document.addEventListener(type, (event) => {
      if (event.target.form?.matches(AUTO)) touched.add(event.target.form);
    });
  }
  const unsaved = (form) =>
    touched.has(form) || [...form.elements].some((el) => el.type === "file" && el.files.length > 0);
  /**
   * The last other action clicked while a save ran (Reset, Publish): it runs once, when the page is
   * idle, so a Publish waits until the previews show the saved version (D10, #924).
   */
  let pending;
  /** The clicked control, or the copy of it a refresh drew in its place. */
  function current(el) {
    if (el.isConnected) return el;
    const attrs = [...el.attributes].filter((a) => a.name.startsWith("data-"));
    const at = attrs.map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join("");
    return document.querySelector(`${el.localName}${at}`);
  }
  function replay() {
    if (pending === undefined || busy || conflicted) return;
    const el = current(pending[0]);
    const control = pending[1] === pending[0] ? el : pending[1];
    if (el === null) pending = undefined;
    else if (!control.disabled) {
      pending = undefined;
      void run(el, control);
    }
  }
  // Whatever the page draws (a Publish its previews release) may let the waiting click run.
  new MutationObserver(() => pending !== undefined && replay()).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["disabled"],
  });

  /** `true` when the action went through, else what stopped it. */
  async function attempt(action, el) {
    touched.delete(el);
    draft()?.sending();
    try {
      await action(el);
      return true;
    } catch (err) {
      // Nothing was sent, so the form still holds its change: a later save's flush tries it again.
      if (err instanceof Invalid && autosaves(action)) touched.add(el);
      return err instanceof Error ? err : new Error(String(err));
    }
  }

  /**
   * The action, then each form changed meanwhile or still being typed in, whatever the action was
   * (an Advanced token changed while the editor's file saves, #924), so nothing typed is lost;
   * after a failure the rest wait, so the first failure is the one said. `stopped`: the page went
   * on or must stop; `unread`: a save went through but the page could not be read again.
   */
  async function saveAll(action, el, live) {
    let outcome = await attempt(action, el);
    let saved = false;
    while (live && outcome === true) {
      saved = true;
      const read = await Promise.resolve(draft()?.refresh(unsaved) ?? true).catch(() => undefined);
      if (read === undefined) return { outcome, saved, unread: true };
      // A reload or another organiser's version: nothing more is saved from this page.
      if (!read) return { outcome, saved, stopped: true };
      const form = autoSaved().find(unsaved);
      if (form === undefined) break;
      outcome = await attempt(actionOf(form.dataset.action), form);
    }
    return { outcome, saved };
  }

  /**
   * One save in flight (#911): a change made meanwhile is saved after it, and each save that went
   * through is read back (studio-live.js) before the next is sent, so the page never reads a
   * version of its own it has not had the answer for.
   */
  async function run(el, control) {
    const action = actionOf(el.dataset.action);
    if (action === undefined || conflicted) return;
    // A form changed meanwhile is saved after the save that runs, in `saveAll`.
    if (busy) {
      if (!autosaves(action)) pending = [el, control];
      return;
    }
    busy = true;
    control.disabled = true;
    const live = isLive(action);
    if (live) root.dataset.saveState = "saving";
    let result;
    try {
      result = await saveAll(action, el, live);
    } finally {
      // Whatever went wrong, the page takes the next change (a refresh's body that never came).
      busy = false;
      control.disabled = false;
    }
    const { outcome, saved, stopped, unread } = result;
    // Only a run that saved everything lets the waiting click go; else the message says why not.
    const after = pending;
    pending = undefined;
    if (stopped) return;
    if (unread) {
      root.dataset.saveState = "saved";
      // The previews still show the version before: Publish waits for a refresh that is read.
      draft()?.holdPublish("Change something again, or reload the page, to update the previews.");
      return show(
        "Saved, but the page could not be read again, so it may not show the change yet. Your next change reads it again.",
      );
    }
    if (outcome instanceof Invalid) {
      // A reload would drop the browser's message and the value it is about.
      show(outcome.message);
      if (saved) draft()?.holdPublish();
      if (live) root.dataset.saveState = saved ? "saved" : "failed";
      return;
    }
    if (live && !(outcome instanceof Reload)) {
      if (outcome === true) {
        root.dataset.saveState = "saved";
        pending = after;
        return replay();
      }
      // Another organiser's change: say so, and save nothing over it (Review focus 2).
      if (outcome.status === 409) {
        conflicted = true;
        root.dataset.saveState = "conflict";
        return show(
          "Another organiser changed this draft meanwhile, so your last change was not saved. Reload the page to see theirs.",
        );
      }
      root.dataset.saveState = "failed";
      return show(outcome.message);
    }
    if (outcome !== true && !(outcome instanceof Reload))
      sessionStorage.setItem(NOTICE_KEY, outcome.message);
    location.reload();
  }

  /** studio-live.js found a version this page did not write: the same stop as a refused save. */
  document.addEventListener("canccu-studio-conflict", () => {
    conflicted = true;
    root.dataset.saveState = "conflict";
    show(
      "Another organiser changed this draft meanwhile, so your last change may not be the latest. Reload the page to see theirs.",
    );
  });

  document.addEventListener("submit", (event) => {
    const form = event.target.closest("form[data-action]");
    if (form === null) return;
    event.preventDefault();
    void run(form, event.submitter ?? form);
  });
  /** A look picked over the organiser's own CSS, fonts, templates or embeds waits for a yes (D11). */
  let pendingLook;
  document.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (button === null) return;
    // The yes to a look waiting for it; studio-local.js's controls are no action, so `run` skips them.
    if (button.dataset.action === "replace") {
      document.getElementById("canccu-studio-replace")?.close();
      if (pendingLook !== undefined) void run(pendingLook, pendingLook);
      return;
    }
    if (
      button.dataset.action === "preset" &&
      root?.dataset.ownWork === "1" &&
      !button.closest("dialog")
    ) {
      pendingLook = button;
      return document.getElementById("canccu-studio-replace")?.showModal();
    }
    void run(button, button);
  });

  // Opening a draftless Make it yours or Advanced starts a draft (#895); a reload never does.
  const autostart = document.querySelector('button[data-action="start"][data-autostart]');
  const reloaded = performance.getEntriesByType("navigation")[0]?.type === "reload";
  if (autostart !== null && !reloaded) void run(autostart, autostart);

  // The brand kit has no Save: each finished change saves the brand and reloads its previews.
  document.addEventListener("change", (event) => {
    const file = event.target.closest(".canccu-studio-file");
    const shown = file?.closest(".canccu-field")?.querySelector(".canccu-studio-drop__name");
    if (shown && file.files[0]) shown.textContent = file.files[0].name;
    const imported = event.target.closest('form[data-action="import"]');
    if (imported !== null) return void run(imported, imported);
    // `.form`: Advanced's controls belong to their form by its id, wherever they are drawn.
    const form = event.target.form?.matches(AUTO) ? event.target.form : null;
    if (form === null) return;
    // Saved 400 ms after the last change, so a run of clicks is one save (D3).
    clearTimeout(form.canccuSave);
    form.canccuSave = setTimeout(() => void run(form, form), 400);
  });
})();
