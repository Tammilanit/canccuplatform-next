/*
 * The live preview (plan issue-784 D3) and the page's one idea of the draft (#905): its version,
 * its saved token values and whether it exists, changed only from the server's answers (a save's,
 * a refresh's), never from what was typed. What is typed is tried on top of the saved values until
 * a save that sent it is read back; the frames always show the saved values with what is being
 * tried over them, so a frame that loads later gets the same. After a save (studio.js says so) the
 * page reads itself again, swaps only its `data-refresh` parts (the title row, the publish check,
 * the plate advice) and takes the saved values (the server may have shaded a colour or raised the
 * box opacity); studio-previews.js then shows the saved version in the frames. The chips try how
 * busy the screen is and the time of day in the screen frame only (D21); nothing is saved.
 */
"use strict";

(() => {
  const LIVE = "canccu-theme-live";
  const root = document.querySelector(".canccu-studio");
  if (root === null) return;
  const RADIUS = { square: "0", soft: "0.5rem", round: "1rem", pill: "2.5rem" };
  const PLATES = { light: "#f7f7f8", dark: "#121317", surface: "var(--canccu-color-surface)" };
  const PADDING = { small: "0.08", medium: "0.15", large: "0.25" };
  /** The draft as the server last answered; `version` undefined: there is none. */
  const draft = { version: Number(root.dataset.draftVersion) || undefined, saved: {} };
  try {
    draft.saved = JSON.parse(root.dataset.vars ?? "{}");
  } catch {
    // An unreadable copy is no saved value: the frames keep their own CSS.
  }
  // Read once: the page's copy would go stale with the first save.
  Reflect.deleteProperty(root.dataset, "vars");
  /** Typed values not yet read back from a save, each with the edit that set it. */
  const trying = new Map();
  /** Counts the edits; a save covers those made before it was sent. */
  let edits = 0;
  /** The edit count when the save running now was sent, and when each answered version was. */
  let sending = 0;
  const covered = new Map();
  /** Every property ever posted, so one no longer set is taken back. */
  const posted = new Set();
  const moment = {};

  const frames = () => [...document.querySelectorAll("iframe[data-preview]")];
  const isScreen = (frame) => frame.matches("[data-screen-preview]");
  function postTo(frame, message) {
    frame.contentWindow?.postMessage(message, location.origin);
  }
  /**
   * Only a property that is or was tried gets an inline value: its saved value, or the tried one
   * over it, or null once nothing sets it. Every other property is the frame's own token and theme
   * CSS, which an inline value would override (an Advanced `:root { --canccu-radius: 0 }`).
   */
  function shown() {
    for (const name of trying.keys()) posted.add(name);
    const vars = {};
    for (const name of posted) vars[name] = draft.saved[name] ?? null;
    for (const [name, { value }] of trying) vars[name] = value;
    return vars;
  }
  const draw = (frame) => postTo(frame, { type: LIVE, vars: shown() });
  const drawAll = () => frames().forEach(draw);
  function tryVars(vars) {
    edits += 1;
    for (const [name, value] of Object.entries(vars)) trying.set(name, { value, edit: edits });
    drawAll();
  }
  /** A tried look that will not be saved (its apply failed): the saved values come back. */
  function drop(names) {
    for (const name of names) trying.delete(name);
    drawAll();
  }
  // studio.js and studio-advanced.js hand every save's answer here, and read the version from here.
  window.canccuStudioDraft = {
    version: () => draft.version,
    /** A save is sent now: it carries every edit made so far. */
    sending: () => void (sending = edits),
    /** A save's answer: the version the next save names. */
    answered(version) {
      covered.set(version, sending);
      draft.version = version;
      // Drawn on the root as the server drew it there, never read back from it.
      root.dataset.draftVersion = String(version);
    },
    tryVars,
    drop,
  };

  // A frame that loads (or loads again) gets what was posted before it was ready.
  document.addEventListener(
    "load",
    (event) => {
      const frame = event.target;
      if (!(frame instanceof HTMLIFrameElement) || !frame.matches("[data-preview]")) return;
      draw(frame);
      if (isScreen(frame)) postTo(frame, { type: LIVE, state: moment });
    },
    true,
  );

  const checked = (form, name) => form.querySelector(`input[name="${name}"]:checked`)?.value;
  const family = (name) => `"${name}", system-ui, sans-serif`;

  /** The values a change of the Make it yours form stands for, as the token CSS will set them. */
  function varsOf(el) {
    const form = el.form;
    if (el.matches("input[data-hex-for]")) {
      return { [`--canccu-color-${el.dataset.hexFor.replace("_", "-")}`]: el.value };
    }
    if (el.matches(".canccu-studio-colour__hex") && /^#[0-9a-fA-F]{6}$/.test(el.value)) {
      return { [`--canccu-color-${el.name.replace("_", "-")}`]: el.value.toLowerCase() };
    }
    if (form === null) return undefined;
    if (el.name.startsWith("plate_")) {
      const kind = checked(form, "plate_kind");
      const circle = checked(form, "plate_shape") === "circle";
      if (kind === "none" || PLATES[kind] === undefined) {
        return Object.fromEntries(
          ["", "-radius", "-padding", "-aspect"].map((s) => [`--canccu-logo-plate${s}`, null]),
        );
      }
      return {
        "--canccu-logo-plate": PLATES[kind],
        "--canccu-logo-plate-radius": circle ? "50%" : "var(--canccu-radius)",
        "--canccu-logo-plate-padding": PADDING[checked(form, "plate_padding")] ?? "0.15",
        "--canccu-logo-plate-aspect": circle ? "1" : null,
      };
    }
    if (el.name === "roundness") return { "--canccu-radius": RADIUS[el.value] ?? "0.5rem" };
    // The value as asked: the save answers with it raised where the colours need it.
    if (el.name === "box_opacity") return { "--canccu-box-opacity": el.value };
    if (el.name === "font_pair") {
      const { heading, body } = el.dataset;
      const stack = (f) => (f === undefined ? null : family(f));
      return {
        "--canccu-font-heading": stack(heading),
        "--canccu-font-display": stack(heading),
        "--canccu-font-body": stack(body),
      };
    }
    return undefined;
  }

  function onEdit(event) {
    const vars = varsOf(event.target);
    if (vars !== undefined) tryVars(vars);
  }
  document.addEventListener("input", onEdit);
  document.addEventListener("change", (event) => {
    const el = event.target;
    const chip = /^canccu-live-(scene|daypart)$/.exec(el.name ?? "");
    if (chip !== null) {
      moment[chip[1]] = el.value;
      for (const frame of frames().filter(isScreen)) postTo(frame, { type: LIVE, state: moment });
      return;
    }
    if (el.type === "radio" || el.type === "checkbox") onEdit(event);
  });
  // A save draws the chips again (the background's switches change what answers): the moment
  // being tried stays chosen.
  document.addEventListener("canccu-studio-redraw", () => {
    for (const [key, value] of Object.entries(moment)) {
      const chip = document.querySelector(`input[name="canccu-live-${key}"][value="${value}"]`);
      if (chip !== null && !chip.disabled) chip.checked = true;
    }
  });
  // Advanced's controls as they change (studio-advanced.js).
  document.addEventListener("canccu-studio-look", (event) => tryVars(event.detail));

  const savedLabel = (text) => {
    for (const el of document.querySelectorAll(".canccu-studio-saved"))
      el.lastChild.textContent = text;
  };
  new MutationObserver(() => {
    const state = root.dataset.saveState;
    savedLabel(state === "saving" ? "Saving…" : state === "saved" ? "Saved" : "Not saved");
  }).observe(root, { attributes: true, attributeFilter: ["data-save-state"] });

  /** Bumped by each refresh, so one that a newer refresh overtook draws nothing. */
  let latest = 0;
  const hasFile = (el) =>
    [...el.querySelectorAll('input[type="file"]')].some((input) => input.files.length > 0);

  /** After a save: the page's parts as the server draws them now, and the frames on the saved version. */
  async function refresh() {
    const seq = ++latest;
    const res = await fetch(location.href, { credentials: "same-origin" }).catch(() => undefined);
    if (seq !== latest) return;
    // The page cannot be read: the page is the one to read.
    if (res === undefined || !res.ok) return location.reload();
    const text = await res.text();
    if (seq !== latest) return;
    const doc = new DOMParser().parseFromString(text, "text/html");
    const next = doc.querySelector(".canccu-studio");
    // The draft went meanwhile (discarded, published): the tab draws its start, with no version
    // (#898), and this page's controls belong to a draft that is no more.
    if (next?.dataset.draftVersion === undefined) return location.reload();
    // A save made after this page was read: its own refresh draws the page, and the version the
    // next save names never goes back (a 409 would stop every save after it).
    const read = Number(next.dataset.draftVersion);
    const mine = draft.version;
    if (read < mine) return;
    // Newer than this page's own last save: another organiser wrote it. The form still holds the
    // old values, so taking the version would let the next save undo theirs without a 409.
    if (read > mine) return void document.dispatchEvent(new Event("canccu-studio-conflict"));
    for (const el of document.querySelectorAll("[data-refresh]")) {
      // A file picked and not yet sent stays: the save 400 ms on reads it from this input.
      if (hasFile(el)) continue;
      // A slider still held keeps the value under the hand; its own change saves and refreshes.
      if (el.querySelector("input[type=range]:active") !== null) continue;
      const part = doc.querySelector(`[data-refresh="${CSS.escape(el.dataset.refresh)}"]`);
      if (part !== null) el.replaceWith(document.importNode(part, true));
    }
    // The page now draws the saved version, so Publish no longer waits for a colour put right.
    Reflect.deleteProperty(root.dataset, "previewStale");
    if (next.dataset.ownWork === undefined) Reflect.deleteProperty(root.dataset, "ownWork");
    else root.dataset.ownWork = next.dataset.ownWork;
    try {
      draft.saved = JSON.parse(next.dataset.vars ?? "{}");
    } catch {
      draft.saved = {};
    }
    // What the save sent is now among the saved values; an edit made after it is still tried.
    const sent = covered.get(mine) ?? edits;
    for (const [name, { edit }] of trying) if (edit <= sent) trying.delete(name);
    drawAll();
    document.dispatchEvent(new CustomEvent("canccu-studio-redraw", { detail: doc }));
    root.dataset.saveState = "saved";
  }
  document.addEventListener("canccu-studio-saved", () => void refresh());
})();
