// A picture setting's field and its picker (picture_field.py, #1707). Without this script the field
// is a plain list of the event's pictures by name; with it the list hides, and the field shows the
// chosen picture with Change and Remove, Change opening the picker (a dialog, a sheet on a phone).
// The list stays the form's value: this script sets it and sends "change", so settings.js counts,
// saves and undoes it as any other control. settings.js may swap the whole form (a refused save) or
// set the list back quietly (Undo), so the fields are found again each time, never kept.
const FIELD = "[data-lanstage-picture]";
const SELECT = "[data-lanstage-picture-select]";
const TILE = "[data-lanstage-picker-tile]";

const parts = (field) => ({
  select: field.querySelector(SELECT),
  view: field.querySelector("[data-lanstage-picture-view]"),
  dialog: field.querySelector("[data-lanstage-picker]"),
});
const fileOf = (field, id) => `${field.dataset.href}/${encodeURIComponent(id)}`;
const tiles = (dialog) => [...dialog.querySelectorAll(TILE)];

// The chosen picture as the list holds it: its name, and its picture unless it is gone or Screen
// did not answer (data-lanstage-no-thumb).
function show(field) {
  const { select, view } = parts(field);
  select.hidden = true;
  view.hidden = false;
  const id = select.value;
  const option = [...select.options].find((o) => o.value === id);
  const seen = Boolean(id) && option !== undefined && !("lanstageNoThumb" in option.dataset);
  const img = view.querySelector("[data-lanstage-picture-thumb]");
  img.hidden = !seen;
  if (seen && img.src !== fileOf(field, id)) img.src = fileOf(field, id);
  const name = view.querySelector("[data-lanstage-picture-name]");
  const words = id ? (option?.textContent ?? "") : "";
  name.hidden = !id;
  if (name.textContent !== words) name.textContent = words;
  const open = view.querySelector("[data-lanstage-picture-open]");
  const label = seen ? "Change" : "Choose a picture";
  if (open.textContent !== label) open.textContent = label;
  view.querySelector("[data-lanstage-picture-remove]").hidden = !id;
}

const showAll = () => {
  for (const field of document.querySelectorAll(FIELD)) show(field);
};

function choose(field, id, words) {
  const { select } = parts(field);
  if (id && ![...select.options].some((o) => o.value === id)) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = words;
    select.append(option);
  }
  select.value = id;
  select.dispatchEvent(new Event("change", { bubbles: true }));
  show(field);
}

// "Use this picture" waits until a tile is picked (#1717).
function press(dialog, id) {
  let picked = false;
  for (const tile of tiles(dialog)) {
    tile.setAttribute("aria-pressed", String(tile.dataset.id === id));
    if (tile.dataset.id === id) picked = true;
  }
  dialog.querySelector("[data-lanstage-picker-use]").disabled = !picked;
}

const say = (dialog, words) => {
  dialog.querySelector("[data-lanstage-picker-status]").textContent = words;
};

function narrow(dialog) {
  const words = dialog.querySelector("[data-lanstage-picker-search]").value.trim().toLowerCase();
  let left = 0;
  for (const tile of tiles(dialog)) {
    tile.hidden = !tile.dataset.name.toLowerCase().includes(words);
    if (!tile.hidden) left++;
  }
  dialog.querySelector("[data-lanstage-picker-empty]").hidden = left > 0;
}

function open(field) {
  const { select, dialog } = parts(field);
  const search = dialog.querySelector("[data-lanstage-picker-search]");
  search.value = "";
  narrow(dialog);
  press(dialog, select.value);
  say(dialog, "");
  dialog.showModal();
  search.focus();
}

function use(field) {
  const { dialog } = parts(field);
  const picked = tiles(dialog).find((t) => t.getAttribute("aria-pressed") === "true");
  if (!picked) return;
  choose(field, picked.dataset.id, picked.dataset.name);
  dialog.close();
  field.querySelector("[data-lanstage-picture-open]").focus();
}

function tileFor(field, asset) {
  const tile = document.createElement("button");
  tile.type = "button";
  tile.className = "lanstage-picker__tile";
  tile.setAttribute("aria-pressed", "false");
  tile.setAttribute("data-lanstage-picker-tile", "");
  tile.dataset.id = asset.id;
  tile.dataset.name = asset.title;
  const img = document.createElement("img");
  img.className = "lanstage-picker__img";
  img.alt = "";
  img.src = fileOf(field, asset.id);
  const label = document.createElement("span");
  label.className = "lanstage-picker__label";
  label.textContent = asset.title;
  tile.append(img);
  tile.append(label);
  return tile;
}

// Screen's own upload, as the person (its right is Screen's): the new picture comes first, picked.
async function upload(field, input) {
  const { dialog } = parts(field);
  const file = input.files?.[0];
  if (!file) return;
  say(dialog, `Uploading ${file.name}…`);
  const body = new FormData();
  body.append("file", file);
  let res = null;
  try {
    res = await fetch(input.dataset.url, { method: "POST", body });
  } catch {
    // Nothing answered: said below.
  }
  input.value = "";
  const answer = res ? await res.json().catch(() => null) : null;
  if (!res?.ok || answer?.kind !== "image") {
    const refused = answer?.error?.message;
    say(
      dialog,
      refused ??
        (res?.ok ? "That file is no picture: choose an image." : "Couldn't upload. Try again."),
    );
    return;
  }
  const grid = dialog.querySelector("[data-lanstage-picker-grid]");
  grid.prepend(tileFor(field, answer));
  narrow(dialog);
  press(dialog, answer.id);
  say(dialog, `${answer.title} is uploaded.`);
}

document.addEventListener("click", (event) => {
  const field = event.target.closest?.(FIELD);
  // Undo sets the list back without an event; this turn's other handlers run first.
  queueMicrotask(showAll);
  if (!field) return;
  const { dialog } = parts(field);
  const on = (sel) => event.target.closest(sel);
  if (on("[data-lanstage-picture-open]")) open(field);
  else if (on("[data-lanstage-picture-remove]")) choose(field, "", "");
  else if (on(TILE)) press(dialog, on(TILE).dataset.id);
  else if (on("[data-lanstage-picker-use]")) use(field);
  else if (on("[data-lanstage-picker-cancel]") || on("[data-lanstage-picker-close]"))
    dialog.close();
});

document.addEventListener("input", (event) => {
  if (event.target.matches?.("[data-lanstage-picker-search]"))
    narrow(event.target.closest("[data-lanstage-picker]"));
});

document.addEventListener("keydown", (event) => {
  // Enter in the search would submit the settings form around the picker.
  if (event.key === "Enter" && event.target.matches?.("[data-lanstage-picker-search]"))
    event.preventDefault();
});

document.addEventListener("change", (event) => {
  if (event.target.matches?.("[data-lanstage-picker-file]"))
    void upload(event.target.closest(FIELD), event.target);
});

showAll();
// A refused save swaps the form for the server's: its fields start as plain lists again.
new MutationObserver(() => {
  for (const field of document.querySelectorAll(FIELD))
    if (!parts(field).select.hidden) show(field);
}).observe(document.body, { childList: true, subtree: true });
