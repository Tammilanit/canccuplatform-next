/*
 * The live preview (plan issue-784 D3) and the page's one idea of the draft (#905): its version and
 * whether it exists, changed only from the server's answers, never from what was typed. studio.js
 * sends one save at a time and has the page read itself again after each save's answer, before the
 * next save (#911), so a version read is this page's last answer or another organiser's. What is
 * typed is tried in the frames as inline values on their root until a save that sent it is read
 * back; then the frames' own token CSS draws it, never an inline copy of the saved set, which would
 * override a draft's own CSS (#911). The refresh swaps only the `data-refresh` parts (the title row,
 * the publish check, the plate advice); studio-previews.js then shows the saved version in the
 * frames. The chips try how busy the screen is and the time of day in the screen frame only (D21);
 * nothing is saved.
 */
"use strict";

(() => {
  const LIVE = "lanstage-theme-live";
  const root = document.querySelector(".lanstage-studio");
  if (root === null) return;
  const RADIUS = { square: "0", soft: "0.5rem", round: "1rem", pill: "2.5rem" };
  const PLATES = { light: "#f7f7f8", dark: "#121317", surface: "var(--lanstage-color-surface)" };
  const PADDING = { small: "0.08", medium: "0.15", large: "0.25" };
  /** The draft as the server last answered; `version` undefined: there is none. */
  const draft = { version: Number(root.dataset.draftVersion) || undefined };
  /** Typed values not yet read back from a save, each with the edit that set it. */
  const trying = new Map();
  /** Counts the edits; the one save in flight covers those made before it was sent. */
  let edits = 0;
  let covers = 0;
  /** Every property ever posted, so one no longer tried is taken back. */
  const posted = new Set();
  const moment = {};

  const frames = () => [...document.querySelectorAll("iframe[data-preview]")];
  const isScreen = (frame) => frame.matches("[data-screen-preview]");
  function postTo(frame, message) {
    frame.contentWindow?.postMessage(message, location.origin);
  }
  /** The tried values, and null for each one tried before: the frame's own CSS draws it again. */
  function shown() {
    for (const name of trying.keys()) posted.add(name);
    const vars = {};
    for (const name of posted) vars[name] = trying.get(name)?.value ?? null;
    return vars;
  }
  const draw = (frame) => postTo(frame, { type: LIVE, vars: shown() });
  const drawAll = () => frames().forEach(draw);
  function tryVars(vars) {
    edits += 1;
    for (const [name, value] of Object.entries(vars)) trying.set(name, { value, edit: edits });
    drawAll();
  }
  /** A tried look that will not be saved (its apply failed): the frames' own CSS draws it again. */
  function drop(names) {
    for (const name of names) trying.delete(name);
    drawAll();
  }
  /**
   * studio.js says a colour was refused after a save, or a save's refresh was not read: the previews show the version the page drew,
   * so Publish waits for the next save's refresh, which clears the hold. The hold is kept on the
   * page, so a preview drawn meanwhile (studio-previews.js) cannot release it.
   */
  function holdPublish(why = "Put the colour right to update the previews.") {
    root.dataset.previewStale = "1";
    for (const b of document.querySelectorAll('[data-action="publish"], [data-action="light-ask"]'))
      b.disabled = true;
    const hint = document.querySelector(".lanstage-studio-publish-hint");
    if (hint !== null) hint.textContent = why;
  }

  // studio.js and studio-advanced.js hand every save's answer here, and read the version from here.
  window.lanstageStudioDraft = {
    version: () => draft.version,
    /** A save is sent now: it carries every edit made so far. */
    sending: () => void (covers = edits),
    /** A save's answer: the version the next save names. */
    answered(version) {
      draft.version = version;
      // Drawn on the root as the server drew it there, never read back from it.
      root.dataset.draftVersion = String(version);
    },
    tryVars,
    drop,
    refresh,
    holdPublish,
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
      return { [`--lanstage-color-${el.dataset.hexFor.replace("_", "-")}`]: el.value };
    }
    if (el.matches(".lanstage-studio-colour__hex") && /^#[0-9a-fA-F]{6}$/.test(el.value)) {
      return { [`--lanstage-color-${el.name.replace("_", "-")}`]: el.value.toLowerCase() };
    }
    if (form === null) return undefined;
    if (el.name.startsWith("plate_")) {
      const kind = checked(form, "plate_kind");
      const circle = checked(form, "plate_shape") === "circle";
      if (kind === "none" || PLATES[kind] === undefined) {
        return Object.fromEntries(
          ["", "-radius", "-padding", "-aspect"].map((s) => [`--lanstage-logo-plate${s}`, null]),
        );
      }
      return {
        "--lanstage-logo-plate": PLATES[kind],
        "--lanstage-logo-plate-radius": circle ? "50%" : "var(--lanstage-radius)",
        "--lanstage-logo-plate-padding": PADDING[checked(form, "plate_padding")] ?? "0.15",
        "--lanstage-logo-plate-aspect": circle ? "1" : null,
      };
    }
    if (el.name === "roundness") return { "--lanstage-radius": RADIUS[el.value] ?? "0.5rem" };
    // The value as asked: the save answers with it raised where the colours need it.
    if (el.name === "box_opacity") return { "--lanstage-box-opacity": el.value };
    if (el.name === "font_pair") {
      const { heading, body } = el.dataset;
      const stack = (f) => (f === undefined ? null : family(f));
      return {
        "--lanstage-font-heading": stack(heading),
        "--lanstage-font-display": stack(heading),
        "--lanstage-font-body": stack(body),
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
    const chip = /^lanstage-live-(scene|daypart)$/.exec(el.name ?? "");
    if (chip !== null) {
      moment[chip[1]] = el.value;
      for (const frame of frames().filter(isScreen)) postTo(frame, { type: LIVE, state: moment });
      return;
    }
    if (el.type === "radio" || el.type === "checkbox") onEdit(event);
  });
  // A save draws the chips again (the background's switches change what answers): the moment
  // being tried stays chosen.
  document.addEventListener("lanstage-studio-redraw", () => {
    for (const [key, value] of Object.entries(moment)) {
      const chip = document.querySelector(`input[name="lanstage-live-${key}"][value="${value}"]`);
      if (chip !== null && !chip.disabled) chip.checked = true;
    }
  });
  // Advanced's controls as they change (studio-advanced.js).
  document.addEventListener("lanstage-studio-look", (event) => tryVars(event.detail));

  /** The label says the save state; the server draws "Saved", so a redraw is said again (#958). */
  function savedLabel() {
    const state = root.dataset.saveState;
    if (state === undefined) return;
    const text = state === "saving" ? "Saving…" : state === "saved" ? "Saved" : "Not saved";
    for (const el of document.querySelectorAll(".lanstage-studio-saved"))
      el.lastChild.textContent = text;
  }
  new MutationObserver(savedLabel).observe(root, {
    attributes: true,
    attributeFilter: ["data-save-state"],
  });
  document.addEventListener("lanstage-studio-redraw", savedLabel);

  const hasFile = (el) =>
    [...el.querySelectorAll('input[type="file"]')].some((input) => input.files.length > 0);

  /**
   * After a save's answer, before the next save: the page's parts as the server draws them now, and
   * the frames on the saved version. False when the page went on (a reload) or must stop (another
   * organiser's version), so nothing more is saved from it. `keep(form)` is true for a form with
   * a change not yet sent; its parts are not redrawn.
   */
  async function refresh(keep = () => false) {
    const res = await fetch(location.href, { credentials: "same-origin" });
    // Not read, as a body that never comes: a reload would drop a change not yet sent (#938), so
    // studio.js says so and the next save reads it again.
    if (!res.ok) throw new Error(`The page could not be read (${res.status}).`);
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    const next = doc.querySelector(".lanstage-studio");
    // The draft went meanwhile (discarded, published): the tab draws its start, with no version
    // (#898), and this page's controls belong to a draft that is no more.
    if (next?.dataset.draftVersion === undefined) {
      location.reload();
      return false;
    }
    // No save of this page runs now, so any other version is another organiser's. The form still
    // holds the old values, so taking the version would let the next save undo theirs without a 409.
    if (Number(next.dataset.draftVersion) !== draft.version) {
      document.dispatchEvent(new Event("lanstage-studio-conflict"));
      return false;
    }
    for (const el of document.querySelectorAll("[data-refresh]")) {
      // A file picked and not yet sent stays: the save 400 ms on reads it from this input.
      if (hasFile(el)) continue;
      // A slider still held keeps the value under the hand; its own change saves and refreshes.
      if (el.querySelector("input[type=range]:active") !== null) continue;
      // A dialog being answered (Reset to…) stays open; a new copy would close it under the hand.
      if (el.querySelector("dialog[open]") !== null) continue;
      // A control the person changed since the last send keeps its value: the next save sends it.
      if (
        [...el.querySelectorAll("input,select,textarea")].some(
          (i) => i.form !== null && keep(i.form),
        )
      )
        continue;
      const part = doc.querySelector(`[data-refresh="${CSS.escape(el.dataset.refresh)}"]`);
      if (part !== null) el.replaceWith(document.importNode(part, true));
    }
    // The page now draws the saved version, so Publish no longer waits for a colour put right.
    Reflect.deleteProperty(root.dataset, "previewStale");
    if (next.dataset.ownWork === undefined) Reflect.deleteProperty(root.dataset, "ownWork");
    else root.dataset.ownWork = next.dataset.ownWork;
    // What the save sent is now saved; an edit made after it was sent is still tried.
    for (const [name, { edit }] of trying) if (edit <= covers) trying.delete(name);
    document.dispatchEvent(new CustomEvent("lanstage-studio-redraw", { detail: doc }));
    drawAll();
    return true;
  }
})();
