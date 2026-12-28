// Runs shell.js against a stand-in page (test_menu_scroll.py): the side menu, taller than the
// window, opens with the open page's item in view above its foot, scrolled only as far as that
// needs, so the first heading stays when it fits; one already in view stays put.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const [shellJs, at, find] = process.argv.slice(2);
// The menu starts below the header at 100 px and shows 700 px. Its sticky foot is 110 px tall,
// 16 of them below the menu's edge (its padding, ui.css), so it covers the last 94 px.
const TOP = 100;
const menu = { scrollHeight: 900, clientHeight: 700, scrollTop: 0 };
const box = (offsetTop, height) => ({
  offsetTop,
  offsetHeight: height,
  getBoundingClientRect: () => {
    const top = TOP + offsetTop - menu.scrollTop;
    return { top, bottom: top + height };
  },
});
const item = box(Number(at), 40);
// With the find field (#1671) it sticks at the menu's top, its bottom 80 px down, and the first
// heading starts 8 px below it: scrolled under the field, the heading is out of sight.
const field = find ? { getBoundingClientRect: () => ({ top: TOP, bottom: TOP + 80 }) } : null;
const heading = box(find ? 88 : 16, 20);
const foot = {
  offsetHeight: 110,
  getBoundingClientRect: () => ({ top: TOP + 700 - 94, bottom: TOP + 700 + 16 }),
};
menu.getBoundingClientRect = () => ({ top: TOP, bottom: TOP + 700 });
menu.querySelector = (sel) =>
  sel.includes('aria-current="page"')
    ? item
    : sel.includes("foot")
      ? foot
      : sel.includes("label")
        ? heading
        : sel.includes("find")
          ? field
          : null;
const page = new EventTarget();
Object.assign(page, {
  visibilityState: "hidden",
  querySelector: (sel) => (sel === ".lanstage-menu" ? menu : null),
  querySelectorAll: () => [],
});
globalThis.document = page;
globalThis.window = { addEventListener() {} };
Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });

await import(pathToFileURL(shellJs).href);
const shown = item.getBoundingClientRect();
assert.ok(shown.bottom <= TOP + 700 - 94, "the item ends above the foot");
console.log(String(menu.scrollTop));
