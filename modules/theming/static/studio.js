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
  const NOTICE_KEY = "lanstage-studio-notice";
  const root = document.querySelector(".lanstage-studio");
  const notice = document.querySelector(".lanstage-studio-notice");

  /** The page's one idea of the draft (studio-live.js): every answer goes there, and is read there. */
  const draft = () => window.lanstageStudioDraft;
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
  window.lanstageStudio = { call, query, draftVersion, Invalid, Reload };
  /** An action of this page, or one another script of it adds (`autosave` and `live` as below). */
  const actionOf = (name) => ACTIONS[name] ?? window.lanstageStudioActions?.[name];

  /** What saves without reloading the page: the frames follow it live (studio-live.js, D3). */
  const isLive = (action) => action === applyPreset || action.live === true;
  // The one save in flight, its queue and the held click (studio-sync.js, #958).
  const { run, conflict } = window.lanstageStudioSync({
    root,
    actionOf,
    isLive,
    show,
    Invalid,
    Reload,
    noticeKey: NOTICE_KEY,
  });
  /** studio-live.js found a version this page did not write: the same stop as a refused save. */
  document.addEventListener("lanstage-studio-conflict", () => conflict(false));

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
      document.getElementById("lanstage-studio-replace")?.close();
      if (pendingLook !== undefined) void run(pendingLook, pendingLook);
      return;
    }
    if (
      button.dataset.action === "preset" &&
      root?.dataset.ownWork === "1" &&
      !button.closest("dialog")
    ) {
      pendingLook = button;
      return document.getElementById("lanstage-studio-replace")?.showModal();
    }
    void run(button, button);
  });

  // Opening a draftless Make it yours or Advanced starts a draft (#895); a reload never does.
  const autostart = document.querySelector('button[data-action="start"][data-autostart]');
  const reloaded = performance.getEntriesByType("navigation")[0]?.type === "reload";
  if (autostart !== null && !reloaded) void run(autostart, autostart);

  // A file picked shows its name; a package picked is imported at once. A change of a form that
  // saves as it changes is saved by studio-sync.js.
  document.addEventListener("change", (event) => {
    const file = event.target.closest(".lanstage-studio-file");
    const shown = file?.closest(".lanstage-field")?.querySelector(".lanstage-studio-drop__name");
    if (shown && file.files[0]) shown.textContent = file.files[0].name;
    const imported = event.target.closest('form[data-action="import"]');
    if (imported !== null) void run(imported, imported);
  });
})();
