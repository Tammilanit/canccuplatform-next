// Loaded by every signed-in organiser page (lanstage_kit.ui, packages/ui shell.ts): registers
// the hostname's one service worker, which Notify serves and which imports admin's sw.js for the
// offline page (D22 A of the App track's plan: a second worker at scope `/` would replace the
// first, so the hub's pages register the same file), and on that page reloads once the phone is back
// online ("It loads by itself", sheet 8). It also keeps the menu's Health note ("Health 1 down",
// sheet 2) on every module's shell, from admin's note (contracts/admin.md, Health note): only
// admin knows the checks, and the other modules' pages are drawn without them.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker
    .register("/notify/sw.js", { scope: "/" })
    .catch(() => undefined);
}
if (document.querySelector("[data-lanstage-offline]")) {
  window.addEventListener("online", () => window.location.reload());
}

// The side menu scrolls on its own when it is taller than the window (ui.css), and an archived
// event's banner takes more of the window from it: it opens with the open page's item in view,
// above its foot (profile and Sign out), which lies over the menu's end (O8 of the step 6 book).
// On a phone the menu is More's closed sheet, which has no height, so nothing moves. It scrolls
// only as far as the item needs, measured where the sticky foot really sits (part of it lies
// below the menu's edge), so the first heading stays in view whenever it can; a little room
// below the item is added only when that keeps the heading too (#888).
const MENU_ROOM_PX = 8;
function showOpenItem() {
  const menu = document.querySelector(".lanstage-menu");
  const item = menu?.querySelector('.lanstage-menu__item[aria-current="page"]');
  if (!item || menu.scrollHeight <= menu.clientHeight) return;
  const box = menu.getBoundingClientRect();
  const end = menu.querySelector(".lanstage-menu__foot")?.getBoundingClientRect().top ?? box.bottom;
  const below = item.getBoundingClientRect().bottom - end;
  if (below <= 0) return;
  const heading = menu.querySelector(".lanstage-menu__label");
  // The find field sticks at the menu's top (#1671): a heading scrolled under it is out of sight.
  const top = menu.querySelector(".lanstage-find")?.getBoundingClientRect().bottom ?? box.top;
  const headroom = heading ? heading.getBoundingClientRect().top - top : 0;
  menu.scrollTop += below + MENU_ROOM_PX <= headroom ? below + MENU_ROOM_PX : below;
}
showOpenItem();

// The watch checks every 10 s (admin's health.py); the note follows at the same pace.
const NOTE_EVERY_MS = 10000;
// The shell's one menu is both the desktop menu and the phone's More sheet; the item is there
// only for someone who may open Health, so no one else ever asks.
const HEALTH_ITEM = 'a.lanstage-menu__item[href="/admin/health-view"]';
const NOTE_STATUSES = new Set(["degraded", "down"]);
let noteTimer;
// One read at a time: two open at once could answer out of order and draw the older note.
let noteReading = false;
let noteAgain = false;

function drawNote(item, { status, text }) {
  item.querySelector(".lanstage-badge")?.remove();
  if (!text || !NOTE_STATUSES.has(status)) return;
  const badge = document.createElement("span");
  badge.className = `lanstage-badge lanstage-badge--${status}`;
  badge.textContent = text;
  item.append(badge);
}

async function readNote() {
  const item = document.querySelector(HEALTH_ITEM);
  if (!item || noteReading || document.visibilityState !== "visible") return;
  noteReading = true;
  try {
    const res = await fetch("/api/admin/health/note");
    // Signed out or refused: keep what the page has; its next load says why.
    if (res.ok) drawNote(item, await res.json());
  } catch {
    // Admin didn't answer: the last note stays.
  } finally {
    noteReading = false;
    if (noteAgain) {
      noteAgain = false;
      readNote();
    }
  }
}

function followNote() {
  clearInterval(noteTimer);
  if (!document.querySelector(HEALTH_ITEM)) return;
  if (document.visibilityState === "visible") {
    readNote();
    noteTimer = setInterval(readNote, NOTE_EVERY_MS);
  }
}

document.addEventListener("visibilitychange", followNote);
// The Health page swapped in a newer check (health.js): the note follows at once, or right after
// a read that is open, since that one may answer with the older check.
document.addEventListener("lanstage-health-swapped", () => {
  if (noteReading) noteAgain = true;
  else readNote();
});
followNote();

// Tooltips (#782, packages/ui tip.ts): ui.css shows them on hover and keyboard focus. A phone has
// neither, so a tap on an info button or a chip opens its tooltip and a tap elsewhere closes it
// (only a tap: a click or Enter on a PC would leave it fixed over the form, #1343);
// an icon button acts on a tap, so only a press of LONG_PRESS_MS shows its tooltip, and the click
// that ends that press is swallowed. Esc hides every shown tooltip until it is left, or until its
// trigger is clicked or pressed again.
const LONG_PRESS_MS = 500;
// A finger drifts a few pixels while it holds still; a scroll moves further and is no press.
const PRESS_SLOP_PX = 10;
// The click that ends a long press follows its pointerup at once; a press that ends without one
// (the browser's own long-press menu) must not swallow a later click.
const SWALLOW_MS = 400;
const OPEN = "lanstage-tip--open";
const HUSHED = "lanstage-tip--hushed";
const PLACED = "lanstage-tip__text--placed";
// Triggers that act on a tap, so their tooltip waits for a long press.
const PRESSED = ".lanstage-tip > .lanstage-button--icon, .lanstage-tip > .lanstage-stepper__button";
const EDGE_PX = 8;
const GAP_PX = 6;
let pressTimer;
let pressFrom;
let swallowClick = false;
// The pointer of the press that the next click ends; a keyboard click has none.
let tapped = false;

/** Fixed on the screen, above its trigger or below when there is no room, inside the screen's
 * edges: a card that clips its overflow (lanstage-card--flush) never cuts it. */
function place(tip) {
  const text = tip.querySelector(":scope > .lanstage-tip__text");
  if (!text) return;
  const at = tip.getBoundingClientRect();
  const { width, height } = text.getBoundingClientRect();
  const right = document.documentElement.clientWidth - EDGE_PX - width;
  const left = Math.max(EDGE_PX, Math.min(at.left + at.width / 2 - width / 2, right));
  const above = at.top - GAP_PX - height;
  text.classList.add(PLACED);
  text.style.left = `${left}px`;
  text.style.top = `${above >= EDGE_PX ? above : at.bottom + GAP_PX}px`;
}

function placeShown() {
  for (const tip of document.querySelectorAll(
    `.lanstage-tip:hover, .lanstage-tip:focus-within, .${OPEN}`,
  )) {
    place(tip);
  }
}

for (const name of ["pointerover", "focusin"]) {
  document.addEventListener(name, (e) => {
    const tip = e.target.closest?.(".lanstage-tip");
    if (tip) place(tip);
  });
}
document.addEventListener("scroll", placeShown, { capture: true, passive: true });
window.addEventListener("resize", placeShown);

function closeTips(except) {
  for (const tip of document.querySelectorAll(`.${OPEN}`)) {
    if (tip !== except) tip.classList.remove(OPEN);
  }
}

document.addEventListener(
  "click",
  (e) => {
    if (swallowClick) {
      swallowClick = false;
      tapped = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const tap = tapped;
    tapped = false;
    const trigger = e.target.closest?.(".lanstage-tip > .lanstage-tip__info, .lanstage-tip > .lanstage-badge");
    const tip = trigger?.parentElement;
    closeTips(tip);
    if (tip) {
      place(tip);
      tip.classList.remove(HUSHED);
      if (tap) tip.classList.toggle(OPEN);
    }
  },
  true,
);

document.addEventListener("pointerdown", (e) => {
  const button = e.target.closest?.(PRESSED);
  swallowClick = false;
  tapped = e.pointerType !== "mouse";
  if (!button || e.pointerType !== "touch") return;
  clearTimeout(pressTimer);
  pressFrom = { x: e.clientX, y: e.clientY };
  pressTimer = setTimeout(() => {
    closeTips(button.parentElement);
    place(button.parentElement);
    button.parentElement.classList.remove(HUSHED);
    button.parentElement.classList.add(OPEN);
    swallowClick = true;
  }, LONG_PRESS_MS);
});
document.addEventListener("pointermove", (e) => {
  if (pressFrom && Math.hypot(e.clientX - pressFrom.x, e.clientY - pressFrom.y) > PRESS_SLOP_PX) {
    clearTimeout(pressTimer);
  }
});
for (const name of ["pointerup", "pointercancel"]) {
  document.addEventListener(name, () => {
    // A cancelled touch (a scroll), or a long press that many phone browsers end with no click,
    // leaves no click to take its tap: a later Enter must not. A long press's click, if it
    // comes, is swallowed anyway.
    if (name === "pointercancel" || swallowClick) tapped = false;
    clearTimeout(pressTimer);
    pressFrom = undefined;
    if (swallowClick) setTimeout(() => (swallowClick = false), SWALLOW_MS);
  });
}
document.addEventListener("contextmenu", (e) => {
  if (e.target.closest?.(PRESSED)) e.preventDefault();
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const shown = new Set(document.querySelectorAll(`.lanstage-tip:hover, .${OPEN}`));
  const focused = document.activeElement?.closest?.(".lanstage-tip");
  if (focused) shown.add(focused);
  closeTips();
  for (const tip of shown) tip.classList.add(HUSHED);
});
for (const name of ["focusout", "pointerleave"]) {
  document.addEventListener(
    name,
    (e) => {
      // Leaving the icon for its button's own padding is no leaving (#1343).
      const tip = e.target.closest?.(".lanstage-tip");
      if (tip && !tip.contains(e.relatedTarget)) tip.classList.remove(HUSHED);
    },
    true,
  );
}

// A page's tabs on a phone (#1671): as many as fit the row, the open one always, in their order;
// the rest behind "N more". The server shows three (packages/ui shell.ts, lanstage_kit.ui), which
// stands without this script, but labels and the theme's font decide what fits: a fixed three cut
// "Settings" in half. A PC shows every tab (ui.css), so only a phone's width is fitted.
const PHONE = window.matchMedia?.("(max-width: 40rem)");
const EXTRA = "lanstage-tabs__extra";

function tabsMore(nav) {
  let more = nav.querySelector(":scope > .lanstage-tabs__more");
  if (!more) {
    more = document.createElement("button");
    more.className = "lanstage-tabs__more";
    more.type = "button";
    more.setAttribute("popovertarget", "lanstage-tabs-more");
    const menu = document.createElement("div");
    menu.className = "lanstage-tabs__menu";
    menu.id = "lanstage-tabs-more";
    menu.setAttribute("popover", "");
    nav.append(more, menu);
  }
  return { more, menu: nav.querySelector(":scope > .lanstage-tabs__menu") };
}

function fitTabs() {
  const nav = document.querySelector(".lanstage-tabs");
  if (!nav || !PHONE?.matches) return;
  const links = [...nav.querySelectorAll(":scope > a")];
  const { more, menu } = tabsMore(nav);
  for (const a of links) a.classList.remove(EXTRA);
  // Measured at its widest count, so the count it ends with never needs more room.
  more.style.display = "";
  more.textContent = `${links.length - 1} more`;
  const style = getComputedStyle(nav);
  const room = nav.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const gap = parseFloat(style.columnGap) || 0;
  const width = links.map((a) => a.getBoundingClientRect().width);
  const all = width.reduce((sum, w) => sum + w + gap, -gap);
  const here = links.findIndex((a) => a.getAttribute("aria-current") === "page");
  const shown = new Set(links.keys());
  if (all > room) {
    shown.clear();
    let used = more.getBoundingClientRect().width;
    if (here >= 0) {
      shown.add(here);
      used += width[here] + gap;
    }
    // In their order, up to the first that no longer fits: never a later one in its place.
    for (const [i, w] of width.entries()) {
      if (i === here) continue;
      if (used + w + gap > room) break;
      shown.add(i);
      used += w + gap;
    }
  }
  links.forEach((a, i) => a.classList.toggle(EXTRA, !shown.has(i)));
  const rest = links.filter((_, i) => !shown.has(i));
  menu.replaceChildren(
    ...rest.map((a) => {
      const copy = a.cloneNode(true);
      copy.removeAttribute("class");
      return copy;
    }),
  );
  more.textContent = `${rest.length} more`;
  // ui.css shows the count on a phone; with nothing behind it, it goes.
  more.style.display = rest.length === 0 ? "none" : "";
}

fitTabs();
window.addEventListener("resize", fitTabs);
// The theme's font may come after the first fit and be wider.
document.fonts?.ready.then(fitTabs);
