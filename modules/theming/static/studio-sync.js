/*
 * The Studio's one save in flight (#911, #924, #958): what is changed is saved after the save that
 * runs, and each save that went through is read back (studio-live.js) before the next is sent. When
 * that read fails (the `unread` path, #938), the next edit is still sent, with no read-back: only
 * the server's 409 then keeps it off another organiser's newer version, and Publish waits for a
 * read that works. A click on anything else (Publish, Reset) waits until the page is idle, and a
 * click that may reload (a new file's Save) goes after the forms changed before it. The rules it
 * keeps, which test/studio-sequences.test.ts checks over random runs: every edit reaches the
 * server or is still shown as unsaved; the label never says Saved while anything is unsent; a held
 * click runs once, only when the page is idle; and nothing is saved over another organiser's newer
 * draft. studio.js hands it the page's actions; it hands back `run` and `conflict`.
 */
"use strict";

window.lanstageStudioSync = ({ root, actionOf, isLive, show, Invalid, Reload, noticeKey }) => {
  const draft = () => window.lanstageStudioDraft;
  const setState = (state) => {
    if (root !== null) root.dataset.saveState = state;
  };
  /** The forms that save as they change: the brand kit has no Save (UX audit C2). */
  const autosaves = (action) => action?.autosave === true;
  const AUTO = 'form[data-action="brand"], form[data-action="font"], form[data-autosave]';
  const autoSaved = () => [...document.querySelectorAll(AUTO)];

  let busy = false;
  /** Set once another organiser's change refused a save: nothing more is saved over it. */
  let conflicted = false;
  /**
   * Forms the person changed since their last send. Only their own input counts: a part a refresh
   * draws again (a logo's plate choices, the box opacity raised) is no change to save (#911).
   */
  const touched = new Set();
  const unsaved = (form) =>
    touched.has(form) || [...form.elements].some((el) => el.type === "file" && el.files.length > 0);
  /**
   * The last live click made while a save ran (a look of the gallery, the editor's Save): an edit
   * like a form's, sent by the save loop, and kept for the next save when its own failed.
   */
  let heldEdit;
  let heldAhead;
  /**
   * The last other click made while a save ran or an edit was unsent (Publish, Reset): it runs
   * once, when the page is idle, so a Publish waits until the previews show the saved version
   * (D10, #924). A new save started by the person voids it: the click was for what was shown then.
   */
  let pending;

  for (const type of ["input", "change"]) {
    document.addEventListener(type, (event) => {
      const form = event.target.form;
      if (!form?.matches(AUTO)) return;
      touched.add(form);
      // From the first change: its save is on its way (400 ms after it, or when the field is left).
      if (!conflicted) setState("saving");
    });
  }
  // Saved 400 ms after the last change, so a run of clicks is one save (D3). `.form`: Advanced's
  // controls belong to their form by its id, wherever they are drawn.
  document.addEventListener("change", (event) => {
    const form = event.target.form?.matches(AUTO) ? event.target.form : null;
    if (form === null) return;
    clearTimeout(form.lanstageSave);
    form.lanstageSave = setTimeout(() => {
      // Sent meanwhile by another save's loop: nothing is left to send.
      if (unsaved(form)) void run(form, form);
    }, 400);
  });

  /**
   * The redrawn copy of a clicked control, found by what it is, never by its state: a Publish
   * whose `data-needs-preview` came or went is still the Publish (#938).
   */
  const IDENTITY = [
    "data-action",
    "data-preset",
    "data-scheme",
    "data-revision",
    "data-path",
    "data-token",
  ];
  function current(el) {
    if (el.isConnected) return el;
    const at = IDENTITY.filter((name) => el.hasAttribute(name))
      .map((name) => `[${name}="${CSS.escape(el.getAttribute(name))}"]`)
      .join("");
    return document.querySelector(`${el.localName}${at}`);
  }

  const hasEdit = () => heldEdit !== undefined || autoSaved().some(unsaved);
  /**
   * Takes the next edit to send: each changed form first, then the held click, which may reload
   * the page (a new file's Save) and must not leave a form unsent behind it.
   */
  function takeEdit() {
    const form = autoSaved().find(unsaved);
    if (form !== undefined) return form;
    const held = heldEdit === undefined ? null : current(heldEdit[0]);
    heldEdit = undefined;
    return held ?? undefined;
  }

  function replay() {
    if (pending === undefined || busy || conflicted) return;
    const [held, by] = pending;
    const el = current(held);
    const control = by === held ? el : current(by);
    if (el === null || control === null) pending = undefined;
    else if (control.disabled) {
      // Off while the previews load: it waits for them. Off for anything else (an error in the
      // draft): the click is void, or a later save that turns it on would fire it (#938).
      if (!control.hasAttribute("data-needs-preview")) pending = undefined;
    } else {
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
    clearTimeout(el.lanstageSave);
    draft()?.sending();
    try {
      await action(el);
      return true;
    } catch (err) {
      const status = err?.status;
      // Not stored, and no reload or other organiser's draft ends the page: the change stays
      // unsent, for the next save to send again (a refused or failed save says why meanwhile).
      if (!(err instanceof Reload) && status !== 409) {
        if (autosaves(action)) touched.add(el);
        // A failed look is no edit: its dialog is still open and the person may back out of it.
        else if (isLive(action) && action !== actionOf("preset")) heldEdit ??= [el, el];
      }
      return err instanceof Error ? err : new Error(String(err));
    }
  }

  /**
   * The action, then each edit made meanwhile, whatever the action was (an Advanced token changed
   * while the editor's file saves, #924), so nothing typed is lost; after a failure the rest wait,
   * so the first failure is the one said. `saved`: a save went through; `stopped`: the page went on
   * or must stop; `unread`: the last save went through but the page could not be read again (the
   * next edits still go, #938).
   */
  async function saveAll(action, el, live) {
    let outcome = await attempt(action, el);
    let unread = false;
    let saved = false;
    while (live && outcome === true) {
      saved = true;
      const read = await Promise.resolve(draft()?.refresh(unsaved) ?? true).catch(() => undefined);
      // A reload or another organiser's version: nothing more is saved from this page.
      if (read === false) return { outcome, saved, stopped: true };
      unread = read === undefined;
      const next = takeEdit();
      if (next === undefined) break;
      outcome = await attempt(actionOf(next.dataset.action), next);
    }
    return { outcome, saved, unread };
  }

  /** One save, or one other action, at a time. `forHeld`: an edit sent before the held click. */
  async function run(el, control, forHeld = false) {
    const action = actionOf(el.dataset.action);
    if (action === undefined || conflicted) return;
    const live = isLive(action);
    if (busy) {
      // A changed form is sent by the save loop; a live click waits there too.
      if (live && !autosaves(action)) {
        heldEdit = [el, control];
        setState("saving");
      } else if (!live) pending = [el, control];
      return;
    }
    if (!live) {
      // Publish and the rest act on the draft as stored: what is still unsent goes first.
      const first = hasEdit() ? takeEdit() : undefined;
      if (first !== undefined) {
        pending = [el, control];
        return void run(first, first, true);
      }
    } else {
      if (!forHeld) pending = undefined;
      // A form changed before this click goes first, and the click after it, as a held one: the
      // click may reload the page (a new file's Save) over the form's unsent change (#972).
      const first = autosaves(action) ? undefined : autoSaved().find(unsaved);
      if (first !== undefined) {
        heldEdit = heldAhead = [el, control];
        return void run(first, first, true);
      }
      // A newer look or Save stands for the older one held.
      if (!autosaves(action)) heldEdit = undefined;
    }
    busy = true;
    control.disabled = true;
    if (live) setState("saving");
    let result;
    try {
      result = await saveAll(action, el, live);
    } finally {
      // Whatever went wrong, the page takes the next change (a refresh's body that never came).
      busy = false;
      control.disabled = false;
    }
    after(result, live);
  }
  function after({ outcome, saved, stopped, unread }, live) {
    // Only a run that saved everything lets the waiting click go; else the message says why not.
    const held = pending;
    pending = undefined;
    // A click held behind forms that did not go through is no edit: its dialog is still open and
    // the person may back out of it, so it must not fire on a later unrelated save (#972).
    if (outcome !== true && heldEdit === heldAhead) heldEdit = undefined;
    heldAhead = undefined;
    if (stopped) return;
    if (unread) {
      // The previews still show the version before: Publish waits for a refresh that is read.
      draft()?.holdPublish("Change something again, or reload the page, to update the previews.");
    }
    if (outcome instanceof Invalid) {
      // A reload would drop the browser's message and the value it is about.
      show(outcome.message);
      // A save before it went through: the previews show a version older than the draft.
      if (saved) draft()?.holdPublish();
      if (live) setState("failed");
      return;
    }
    if (live && !(outcome instanceof Reload)) {
      if (outcome === true) {
        setState("saved");
        if (unread) {
          return show(
            "Saved, but the page could not be read again, so it may not show the change yet. Your next change reads it again.",
          );
        }
        pending = held;
        return replay();
      }
      // Another organiser's change: say so, and save nothing over it (Review focus 2).
      if (outcome.status === 409) return conflict(true);
      setState("failed");
      return show(outcome.message);
    }
    if (outcome !== true && !(outcome instanceof Reload))
      sessionStorage.setItem(noticeKey, outcome.message);
    location.reload();
  }

  /** A refused save (409), or studio-live.js found a version this page did not write. */
  function conflict(refused) {
    conflicted = true;
    setState("conflict");
    show(
      refused
        ? "Another organiser changed this draft meanwhile, so your last change was not saved. Reload the page to see theirs."
        : "Another organiser changed this draft meanwhile, so your last change may not be the latest. Reload the page to see theirs.",
    );
  }

  return { run, conflict };
};
