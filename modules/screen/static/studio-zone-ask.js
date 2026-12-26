// The zone editor's asks and undos, kept apart from studio-zone.js, which holds the editor: in
// the shell's undo.js (#1603), leaving with changes not yet live asks on the page, holding a
// living shape asks first, and a removed widget comes back on Undo; and a save's own Undo.
const { reloadWith, say, show } = window.lanstageStudio;

/** Asks before a link leaves changes not yet live (more than `kept` of them), then follows it. */
export function guardLeaving(link, changes, kept) {
  link.addEventListener("click", async (event) => {
    if (changes().length <= kept) return;
    event.preventDefault();
    const parts = ["follows", "loss", "act", "keep"].map((k) => [k, say(`layout.discard_${k}`)]);
    const ask = { title: say("layout.discard"), ...Object.fromEntries(parts), near: link };
    if (await window.lanstageUndo.ask(ask)) location.assign(link.href);
  });
}

/** Whether to hold the screen on the shape named `shape`. */
export function askHold(shape, near) {
  const title = say("living.hold_ask", { shape });
  const follows = say("living.hold_follows", { shape });
  const [act, keep] = [say("living.hold_act"), say("living.hold_keep")];
  return window.lanstageUndo.ask({ title, follows, act, keep, near });
}

/** Removes a widget's row from the page (saved only on Save); Undo puts the same row back. */
export function removeRow(row, back) {
  const [parent, next] = [row.parentElement, row.nextElementSibling];
  row.remove();
  const undo = () => {
    parent.insertBefore(row, next?.isConnected ? next : null);
    back();
  };
  window.lanstageUndo.offer({ text: say("widget.removed"), undo });
}

/**
 * A save's Undo for 10 minutes: the page kept the zone the save replaced (under `key`) and saves
 * it back (contracts/screen.md, Preview), while nobody changed the zone since (`revision`).
 */
export function offerSaveUndo(key, revision, put, notice) {
  const undo = JSON.parse(sessionStorage.getItem(key) || "null");
  if (!undo || undo.until <= Date.now() || undo.revision !== revision) {
    sessionStorage.removeItem(key);
    return;
  }
  const button = document.createElement("button");
  button.type = "button";
  button.className = "lanstage-button lanstage-button--secondary lanstage-button--sm";
  button.textContent = say("zone.undo");
  button.addEventListener("click", async () => {
    if ((await put({ ...undo.zone, revision })) === null) return;
    sessionStorage.removeItem(key);
    reloadWith(say("zone.undone"));
  });
  setTimeout(() => button.remove(), undo.until - Date.now());
  show(notice?.hidden ? say("zone.saved") : notice.textContent, button);
}
