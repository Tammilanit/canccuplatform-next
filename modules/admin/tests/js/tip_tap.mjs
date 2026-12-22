// Runs shell.js against a stand-in page (test_shell_scripts.py): a touch that ends without its
// click (a scroll, a long press whose click is swallowed or never comes) leaves no tap behind, so a later
// Enter on an info button on a touch laptop never pins its tooltip open over the form (#1343).
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const [shellJs] = process.argv.slice(2);
const OPEN = "lanstage-tip--open";
const listeners = {};
const timers = [];

function tip() {
  const classes = new Set(["lanstage-tip"]);
  return {
    classes,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c) => (classes.has(c) ? classes.delete(c) : classes.add(c)),
      contains: (c) => classes.has(c),
    },
    querySelector: () => null, // no text to place
  };
}
const infoTip = tip();
const pressTip = tip();
const info = { parentElement: infoTip, closest: (s) => (s.includes("tip__info") ? info : null) };
const button = {
  parentElement: pressTip,
  closest: (s) => (s.includes("button--icon") ? button : null),
};
const elsewhere = { closest: () => null };

globalThis.document = {
  visibilityState: "hidden",
  querySelector: () => null,
  querySelectorAll: (s) => (s === `.${OPEN}` ? [infoTip, pressTip].filter((t) => t.classes.has(OPEN)) : []),
  addEventListener: (name, listener) => (listeners[name] ??= []).push(listener),
};
globalThis.window = { addEventListener() {} };
Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
globalThis.setTimeout = (run) => timers.push(run);
globalThis.clearTimeout = () => undefined;

function fire(name, target, extra = {}) {
  const event = { target, clientX: 0, clientY: 0, preventDefault() {}, stopPropagation() {} };
  for (const listener of listeners[name] ?? []) listener({ ...event, ...extra });
}
const enter = () => fire("click", info); // a keyboard click: no pointer before it

await import(pathToFileURL(shellJs).href);

// A touch that becomes a scroll: pointercancel, and no click.
fire("pointerdown", elsewhere, { pointerType: "touch" });
fire("pointercancel", elsewhere);
enter();
assert.ok(!infoTip.classes.has(OPEN), "Enter after a scroll pins nothing");
infoTip.classes.clear();

// A long press on an icon button shows its tooltip; the click that ends it is swallowed.
fire("pointerdown", button, { pointerType: "touch" });
timers.shift()();
assert.ok(pressTip.classes.has(OPEN), "the long press shows its tooltip");
fire("pointerup", button);
fire("click", button);
enter();
assert.ok(!infoTip.classes.has(OPEN), "Enter after a swallowed click pins nothing");

// A long press that ends with no click at all, as many phone browsers do: the swallow wears off.
timers.length = 0;
pressTip.classes.clear();
fire("pointerdown", button, { pointerType: "touch" });
timers.shift()();
fire("pointerup", button);
timers.shift()();
enter();
assert.ok(!infoTip.classes.has(OPEN), "Enter after a long press with no click pins nothing");

// A tap still opens and closes the tooltip.
fire("pointerdown", info, { pointerType: "touch" });
fire("click", info);
assert.ok(infoTip.classes.has(OPEN), "a tap opens it");
console.log("ok");
