// Runs shell.js against a stand-in page (test_menu_scroll.py): the side menu, taller than the
// window, opens with the open page's item in view above its foot; one already in view stays put.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const [shellJs, at] = process.argv.slice(2);
const item = { offsetTop: Number(at), offsetHeight: 40 };
const foot = { offsetHeight: 110 };
const menu = {
  scrollHeight: 900,
  clientHeight: 700,
  scrollTop: 0,
  querySelector: (sel) =>
    sel.includes('aria-current="page"') ? item : sel.includes("foot") ? foot : null,
};
const page = new EventTarget();
Object.assign(page, {
  visibilityState: "hidden",
  querySelector: (sel) => (sel === ".canccu-menu" ? menu : null),
  querySelectorAll: () => [],
});
globalThis.document = page;
globalThis.window = { addEventListener() {} };
Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });

await import(pathToFileURL(shellJs).href);
// The item's end, then the room the foot takes from the menu's 700 px.
const expected = item.offsetTop + 40 > 700 - 110 ? item.offsetTop + 40 - (700 - 110) + 8 : 0;
assert.equal(menu.scrollTop, expected);
console.log(String(menu.scrollTop));
