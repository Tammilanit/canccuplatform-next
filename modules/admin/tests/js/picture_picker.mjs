// Runs picture.js against the picture field's own markup (test_picture_picker.py writes it from
// picture_field.py) in a small stand-in DOM: the script hides the plain list and shows the chosen
// picture; Change opens the picker, search narrows it, a tile picked and "Use this picture" set the
// form's select and tell settings.js ("change"); Remove empties it; Undo's quiet reset is followed;
// an upload posts the file to Screen and lands picked in the grid; a refused one says why.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const [pictureJs, markupFile] = process.argv.slice(2);

// --- a stand-in DOM, enough for the field's markup and the script ---
const VOID = new Set(["img", "input", "br", "meta", "link"]);
const BOOLEAN = new Set(["hidden", "selected", "disabled", "checked"]);
const camel = (name) => name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

class Node_ {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.children = [];
    this.parent = null;
    this.text = "";
    this.value = "";
    this.open = false;
  }
  get dataset() {
    const out = {};
    for (const [k, v] of Object.entries(this.attrs))
      if (k.startsWith("data-")) out[camel(k.slice(5))] = v;
    const node = this;
    return new Proxy(out, {
      set(target, key, v) {
        node.attrs[`data-${String(key).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`] = v;
        return true;
      },
    });
  }
  get hidden() {
    return "hidden" in this.attrs;
  }
  set hidden(on) {
    if (on) this.attrs.hidden = "";
    else delete this.attrs.hidden;
  }
  get disabled() {
    return "disabled" in this.attrs;
  }
  set disabled(on) {
    if (on) this.attrs.disabled = "";
    else delete this.attrs.disabled;
  }
  get src() {
    return this.attrs.src ?? "";
  }
  set src(v) {
    this.attrs.src = v;
  }
  set type(v) {
    this.attrs.type = v;
  }
  set className(v) {
    this.attrs.class = v;
  }
  set alt(v) {
    this.attrs.alt = v;
  }
  set loading(v) {
    this.attrs.loading = v;
  }
  getAttribute(name) {
    return this.attrs[name] ?? null;
  }
  setAttribute(name, v) {
    this.attrs[name] = String(v);
  }
  get textContent() {
    return this.text + this.children.map((c) => c.textContent).join("");
  }
  set textContent(v) {
    this.text = String(v);
    this.children = [];
  }
  get options() {
    return this.all().filter((n) => n.tagName === "OPTION");
  }
  append(child) {
    child.parent = this;
    this.children.push(child);
  }
  prepend(child) {
    child.parent = this;
    this.children.unshift(child);
  }
  all() {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  matches(sel) {
    return sel.split(",").some((one) => {
      const m = one.trim().match(/^([a-z]*)((?:\[[^\]]+\])*)$/);
      if (!m) throw new Error(`selector ${one}`);
      if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
      return [...m[2].matchAll(/\[([^\]=]+)\]/g)].every(([, a]) => a in this.attrs);
    });
  }
  querySelectorAll(sel) {
    return this.all().filter((n) => n.matches(sel));
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  closest(sel) {
    for (let n = this; n; n = n.parent) if (n.matches?.(sel)) return n;
    return null;
  }
  focus() {
    focused = this;
  }
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }
  dispatchEvent(event) {
    fire(event.type, this, event);
  }
}

function parse(html) {
  const root = new Node_("body");
  let at = root;
  for (const [, close, tag, attrs, text] of html.matchAll(/<(\/?)([a-z]+)([^>]*)>|([^<]+)/g)) {
    if (text !== undefined) {
      at.text += text.replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
      continue;
    }
    if (close) {
      at = at.parent;
      continue;
    }
    const node = new Node_(tag);
    for (const [, name, quoted, bare] of attrs.matchAll(/([a-z-]+)(?:="([^"]*)"|=([^\s"]+))?/g))
      node.attrs[name] = BOOLEAN.has(name) ? "" : (quoted ?? bare ?? "");
    if (tag === "option") node.value = node.attrs.value ?? "";
    at.append(node);
    if (!VOID.has(tag)) at = node;
  }
  // An option's words arrive after it is appended: a select's value is its selected option's.
  for (const select of root.querySelectorAll("select")) {
    const chosen = select.options.find((o) => "selected" in o.attrs) ?? select.options[0];
    select.value = chosen?.value ?? "";
  }
  return root;
}

// --- the page ---
const listeners = {};
let focused = null;
const fired = [];
function fire(type, target, event = {}) {
  let stopped = false;
  const e = { type, target, preventDefault: () => (stopped = true), ...event };
  e.target = target;
  if (type === "change") fired.push(target);
  for (const fn of listeners[type] ?? []) fn(e);
  return stopped;
}
const body = parse(readFileSync(markupFile, "utf8"));
globalThis.document = {
  body,
  addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
  querySelectorAll: (sel) => body.querySelectorAll(sel),
  querySelector: (sel) => body.querySelector(sel),
  createElement: (tag) => new Node_(tag),
};
globalThis.MutationObserver = class {
  observe() {}
};
globalThis.Event = class {
  constructor(type, init) {
    this.type = type;
    this.bubbles = init?.bubbles;
  }
};
const posted = [];
let answer = null;
globalThis.fetch = async (url, init) => {
  posted.push({ url, init });
  return answer;
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

await import(pathToFileURL(pictureJs).href);

const field = body.querySelector("[data-lanstage-picture]");
const select = field.querySelector("select");
const view = field.querySelector("[data-lanstage-picture-view]");
const dialog = field.querySelector("[data-lanstage-picker]");
const q = (sel) => field.querySelector(sel);
// As a browser: a disabled button takes no click.
const click = (node) => (node.disabled ? false : fire("click", node));
const tile = (id) => dialog.querySelectorAll("[data-lanstage-picker-tile]").find((t) => t.dataset.id === id);

// With the script: the list hides and the chosen picture shows, by name, with Change and Remove.
assert.equal(select.hidden, true);
assert.equal(view.hidden, false);
assert.equal(q("[data-lanstage-picture-name]").textContent, "poster-final.png");
assert.equal(q("[data-lanstage-picture-thumb]").src, "/admin/settings/screen/pictures/as_poster");
assert.equal(q("[data-lanstage-picture-open]").textContent, "Change");
assert.equal(q("[data-lanstage-picture-remove]").hidden, false);

// Change opens the picker on the chosen picture; search narrows the tiles, and says when none.
// Drawn waiting for a picture: the script lets it go once one is picked.
assert.equal(q("[data-lanstage-picker-use]").disabled, true);
click(q("[data-lanstage-picture-open]"));
assert.equal(dialog.open, true);
assert.equal(q("[data-lanstage-picker-use]").disabled, false);
assert.equal(focused, q("[data-lanstage-picker-search]"));
assert.equal(tile("as_poster").getAttribute("aria-pressed"), "true");
const search = q("[data-lanstage-picker-search]");
search.value = "SUN";
fire("input", search);
assert.equal(tile("as_poster").hidden, true);
assert.equal(tile("as_sunset").hidden, false);
assert.equal(q("[data-lanstage-picker-empty]").hidden, true);
search.value = "nothing like it";
fire("input", search);
assert.equal(q("[data-lanstage-picker-empty]").hidden, false);
// Enter in the search never submits the settings form.
assert.equal(fire("keydown", search, { key: "Enter" }), true);
search.value = "";
fire("input", search);

// Cancel leaves the value as it was.
click(tile("as_sunset").querySelector("img"));
assert.equal(tile("as_sunset").getAttribute("aria-pressed"), "true");
click(q("[data-lanstage-picker-cancel]"));
assert.equal(dialog.open, false);
assert.equal(select.value, "as_poster");

// A tile picked and "Use this picture": the select takes it, and settings.js hears a change.
click(q("[data-lanstage-picture-open]"));
click(tile("as_sunset"));
fired.length = 0;
click(q("[data-lanstage-picker-use]"));
assert.equal(dialog.open, false);
assert.equal(select.value, "as_sunset");
assert.deepEqual(fired, [select]);
assert.equal(q("[data-lanstage-picture-name]").textContent, "sunset.png");
assert.equal(q("[data-lanstage-picture-thumb]").src, "/admin/settings/screen/pictures/as_sunset");

// Remove: no picture, and the field offers to choose one.
click(q("[data-lanstage-picture-remove]"));
assert.equal(select.value, "");
assert.equal(q("[data-lanstage-picture-name]").hidden, true);
assert.equal(q("[data-lanstage-picture-thumb]").hidden, true);
assert.equal(q("[data-lanstage-picture-open]").textContent, "Choose a picture");
assert.equal(q("[data-lanstage-picture-remove]").hidden, true);

// Undo (settings.js) sets the select back without an event; the next click's turn follows it.
select.value = "as_poster";
click(body);
await flush();
assert.equal(q("[data-lanstage-picture-name]").textContent, "poster-final.png");

// A gone picture is said by name, with no picture to show, and offers to choose one.
select.value = "as_gone";
click(body);
await flush();
assert.equal(q("[data-lanstage-picture-name]").textContent, "This picture is gone");
assert.equal(q("[data-lanstage-picture-thumb]").hidden, true);
assert.equal(q("[data-lanstage-picture-open]").textContent, "Choose a picture");

// "Use this picture" waits for a picture (#1717): a gone one is no tile, so none is picked yet.
const use = q("[data-lanstage-picker-use]");
click(q("[data-lanstage-picture-open]"));
assert.equal(use.disabled, true);
click(tile("as_sunset"));
assert.equal(use.disabled, false);
click(q("[data-lanstage-picker-cancel]"));
assert.equal(select.value, "as_gone");

// Upload posts the file to Screen as the person; the new picture lands first, picked.
click(q("[data-lanstage-picture-open]"));
const file = q("[data-lanstage-picker-file]");
file.files = [new File(["png"], "hall.png", { type: "image/png" })];
answer = new Response(JSON.stringify({ id: "as_new", kind: "image", title: "hall.png" }), {
  status: 201,
});
fire("change", file);
await flush();
await flush();
assert.equal(posted[0].url, "/api/screen/assets");
assert.equal(posted[0].init.method, "POST");
assert.equal(posted[0].init.body.get("file").name, "hall.png");
const added = tile("as_new");
assert.ok(added, "the uploaded picture is in the grid");
assert.equal(dialog.querySelector("[data-lanstage-picker-grid]").children[0], added);
assert.equal(added.getAttribute("aria-pressed"), "true");
assert.equal(added.querySelector("img").src, "/admin/settings/screen/pictures/as_new");
click(q("[data-lanstage-picker-use]"));
assert.equal(select.value, "as_new");
assert.equal(q("[data-lanstage-picture-name]").textContent, "hall.png");

// A refused upload says Screen's words and changes nothing.
click(q("[data-lanstage-picture-open]"));
file.files = [new File(["x"], "huge.png", { type: "image/png" })];
const refusal = { error: { code: "storage_quota_exceeded", message: "The event's storage is full." } };
answer = new Response(JSON.stringify(refusal), { status: 413 });
fire("change", file);
await flush();
await flush();
assert.equal(q("[data-lanstage-picker-status]").textContent, "The event's storage is full.");
assert.equal(select.value, "as_new");
