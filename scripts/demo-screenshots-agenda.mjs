// The run of show's shots of scripts/demo-screenshots.mjs (group `agenda`): an item's own pages on
// items the run adds through the agenda's API and removes after, then the day view on the
// fixture's filled day.
import { SESSION, expect } from "../modules/screen/test/stack/client.mjs";
import { DESK, PHONE, WIDE, firstLine } from "./demo-screenshots-shot.mjs";

// The run of show's day view (sheet 5, #400) on the fixture's filled day: at both widths, at 1440 px
// with the item beside the list and the live miniature of the main zone, which the shot waits for,
// an item a row picks, over the day, and the delay confirm a chip opens over the day. `pick` and
// `delay` name the fixture's item.
const MINI = ".lanstage-agenda-mini iframe";
const miniDrawn = async (page) => {
  await page
    .frameLocator(MINI)
    // The rail picks from the zone's pool by the clock (#923): any widget but its idle logo.
    .locator(
      ".lanstage-region--rail > .lanstage-widget.lanstage-is-active:not(.lanstage-widget--logo)",
    )
    .waitFor({ timeout: 40000 });
  await page.waitForTimeout(1500);
};
// Adding an item where it goes (#429): the line between Dinner and the next item, pointed at on a
// desktop and long-pressed on a phone (a touch held through the DevTools protocol, which Playwright
// has no call for). The day's own add row ends the full-page shots above.
// The next gap, past the now line when it falls there (the gap comes after it, #480).
const gapAfter = (page, title) =>
  page
    .locator(".lanstage-agenda-row", { hasText: title })
    .locator(
      "xpath=../following-sibling::li[not(contains(@class, 'lanstage-agenda-nowline'))][1]",
    );
const pointGap = async (page) => {
  await gapAfter(page, "Dinner").locator("a").hover();
  await page.waitForTimeout(300);
};
const pressGap = async (page) => {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, points) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  // Clear of the bottom bar, which would take the touch.
  const press = async (el, at) => {
    await el.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const box = await el.boundingBox();
    const point = { x: box.x + box.width / 2, y: box.y + box.height * at };
    await touch("touchStart", [point]);
    await page.waitForTimeout(700);
    await touch("touchEnd", []);
  };
  // A press on a day's line, more than a row from any gap, shows none (#481).
  await press(page.locator(".lanstage-agenda-dayline").first(), 0.5);
  await page.waitForTimeout(300);
  if (await page.locator(".lanstage-agenda-gap.is-shown").count()) {
    throw new Error("a long press far from a gap showed one");
  }
  await press(gapAfter(page, "Dinner"), 0);
  await page.locator(".lanstage-agenda-gap.is-shown").waitFor({ timeout: 5000 });
  await page.waitForTimeout(300);
};
// Remove on the item's sheet: the row and the sheet hide, and the bar waits with Undo; the pointer
// on the bar stops its time. The request is held back by the route as well, and Undo after the
// shot drops it, so the fixture's item stays.
const REMOVE_HELD = {
  fullPage: false,
  ready: async (page) => {
    await page.route("**/agenda/items/*/remove", (route) => route.abort());
    await page.locator(".lanstage-agenda-side .lanstage-agenda-remove button").click();
    await page.locator(".lanstage-undo__button").hover();
    await page.waitForTimeout(300);
  },
  after: async (page) => {
    await page.locator(".lanstage-undo__button").click({ timeout: 5000 });
    await page.locator(".lanstage-agenda-side").waitFor({ timeout: 5000 });
  },
};
export const DAY_VIEW = [
  ["agenda", DESK, {}],
  ["agenda-gap", DESK, { ready: pointGap, fullPage: false }],
  ["agenda-gap-wide", WIDE, { ready: pointGap, fullPage: false }],
  [
    "agenda-gap-phone",
    PHONE,
    { ready: pressGap, fullPage: false, touch: true },
  ],
  ["agenda-wide", WIDE, { ready: miniDrawn }],
  ["agenda-phone", PHONE, {}],
  // The Now label scrolled under the phone's bottom bar stays under it (#1717).
  ["agenda-now-under-bar-phone", PHONE, { ready: nowUnderBar, fullPage: false }],
  ["agenda-item", DESK, { pick: "Demo Game Cup, semis", fullPage: false }],
  [
    "agenda-item-phone",
    PHONE,
    { pick: "Demo Game Cup, semis", fullPage: false },
  ],
  ["agenda-delay", DESK, { delay: "Demo Game Cup, semis", fullPage: false }],
  [
    "agenda-delay-phone",
    PHONE,
    { delay: "Demo Game Cup, semis", fullPage: false },
  ],
  // The whole event with the earlier items shown (#433), and on a phone the strip that keeps what
  // is on now in view once the hero has scrolled away.
  ["agenda-earlier", DESK, { query: "?earlier=1" }],
  ["agenda-strip-phone", PHONE, { ready: scrollPast, fullPage: false }],
  // The same long page scrolled to its end: the shell's menu stays in view, Profile and Sign out
  // at the window's foot (#731).
  [
    "agenda-earlier-end",
    DESK,
    { query: "?earlier=1", ready: menuFootAtEnd, fullPage: false },
  ],
  // The quiet Remove's undo bar (#1603, beside undo-390.png): last, so a failure leaves the
  // shots above on the fixture's day as it is.
  ["agenda-remove-undo", DESK, { pick: "Demo Game Cup, semis", ...REMOVE_HELD }],
  [
    "agenda-remove-undo-phone",
    PHONE,
    { pick: "Demo Game Cup, semis", ...REMOVE_HELD },
  ],
];
async function nowUnderBar(page) {
  const label = page.locator(".lanstage-agenda-nowline span");
  const bar = page.locator(".lanstage-tabbar");
  const middle = (box) => box.y + box.height / 2;
  const [l, b] = [await label.boundingBox(), await bar.boundingBox()];
  if (l === null || b === null) throw new Error("no Now label or no bottom bar");
  await page.evaluate((by) => window.scrollBy(0, by), middle(l) - middle(b));
  await page.waitForTimeout(300);
  // The label lets the pointer through (gap.css): let it take it to ask what is on top.
  const top = await label.evaluate((el) => {
    el.style.setProperty("pointer-events", "auto", "important");
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    el.style.removeProperty("pointer-events");
    const inBar = hit?.closest(".lanstage-tabbar") !== null;
    const what = hit === null ? "nothing" : `${hit.tagName.toLowerCase()} ${hit.className}`.trim();
    return { under: r.bottom > innerHeight - 80, inBar, hit: what };
  });
  if (!top.under) throw new Error("the Now label could not be scrolled under the bottom bar");
  if (!top.inBar) throw new Error(`the Now label lies on the bottom bar (${top.hit} on top)`);
}
async function menuFootAtEnd(page) {
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(300);
  const { scrolled, foot, height } = await page.evaluate(() => ({
    scrolled: window.scrollY,
    foot: document.querySelector(".lanstage-menu__foot")?.getBoundingClientRect(),
    height: window.innerHeight,
  }));
  if (scrolled === 0) throw new Error("the page is too short to scroll");
  if (!foot || foot.top < 0 || foot.bottom > height + 1)
    throw new Error("the menu's foot is out of view at the page's end");
}
async function scrollPast(page) {
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page
    .locator(".lanstage-agenda-strip.is-shown")
    .waitFor({ timeout: 5000 });
  await page.waitForTimeout(300);
}
const dayPath = (o, id) => {
  if (o.delay) return `/agenda/?delay=${id}&minutes=10`;
  if (o.query) return `/agenda/${o.query}`;
  return o.pick ? `/agenda/?item=${id}` : "/agenda/";
};
// The Delay page and Edit view of one item (#388), next to their mockups (docs/design/mockups.html):
// with the items after it, quiet, and the edit form. The items are made for the run.
// `chosen` is what the page's own form sends: then an unticked box means off.
export const ITEM_PAGES = [
  [
    "agenda-delay-following",
    "/delay?minutes=10&following=1&announce=1&chosen=1",
    DESK,
  ],
  ["agenda-delay-quiet", "/delay?minutes=10&chosen=1", DESK],
  // Only this item moves and it now runs into Board games corner: the confirm names the overlap
  // (#434).
  ["agenda-delay-overlap", "/delay?minutes=30&announce=1&chosen=1", DESK],
  ["agenda-edit", "/edit", DESK],
  ["agenda-edit-phone", "/edit", PHONE],
  ["agenda-cancel", "/cancel", DESK],
];
// A cancelled item comes back until the event ends (#434): its page after the cancel.
export const CANCELLED = [
  ["agenda-bring-back", DESK],
  ["agenda-bring-back-phone", PHONE],
];

/** The dry run's lines, in the dry run's order: the day, then the made items' pages. */
export function agendaListed(at) {
  const lines = [];
  for (const [name, { width, height }, o] of DAY_VIEW) {
    const path = dayPath(o, `<${o.pick ?? o.delay}>`);
    lines.push(
      `  ${name}.png  ${at(path)}  (${width}×${height}, the fixture's day)`,
    );
  }
  for (const [name, suffix, { width, height }] of ITEM_PAGES) {
    const path = `/agenda/items/<an item made for the run>${suffix}`;
    lines.push(`  ${name}.png  ${at(path)}  (${width}×${height})`);
  }
  for (const [name, { width, height }] of CANCELLED) {
    const path = "/agenda/items/<an item made for the run, cancelled>";
    lines.push(`  ${name}.png  ${at(path)}  (${width}×${height})`);
  }
  return lines;
}

/**
 * The items the item pages are shot on, [title, kind, start in minutes from now, minutes long]:
 * the semi-final whose pages are shot, two after it, and the Raffle that is cancelled. All on the
 * event's day (scripts/demo-event-clock.test.mjs).
 */
export const MADE_ITEMS = [
  ["Demo Game Cup: semi-final", "tournament", 60, 75],
  ["Board games corner", "activity", 150, 60],
  ["Quiz night", "activity", 240, 60],
];
export const CANCELLED_ITEM = ["Raffle", "activity", 300, 15];

// An item starting `from` minutes from now, through the agenda's API; the run removes it after.
const made = [];
async function addItem(demo, title, kind, from, minutes) {
  const time = (m) =>
    new Date(Date.now() + m * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const body = {
    title,
    kind,
    starts_at: time(from),
    ends_at: time(from + minutes),
    visibility: "public",
  };
  const res = await demo.call("POST", "/api/agenda/items", { body });
  const item = expect(res, 201, `adding ${title}`).body;
  made.push(item);
  return item;
}

/** Removes the items the run added; safe to call again. */
export async function removeMade(demo, fail) {
  for (const { id, title, revision } of made.splice(0)) {
    try {
      const path = `/api/agenda/items/${id}?revision=${revision}`;
      expect(await demo.call("DELETE", path), 204, `removing ${title}`);
    } catch (err) {
      fail(`cleanup: ${firstLine(err)}`);
    }
  }
}

/** An item's Delay, Edit and Cancel pages, and a cancelled item's, on items made for them. */
export async function itemShots({ demo, shot, fail }) {
  let item;
  try {
    const [first, ...others] = MADE_ITEMS;
    item = await addItem(demo, ...first);
    for (const row of others) await addItem(demo, ...row);
  } catch (err) {
    fail(`agenda items for the shots: ${firstLine(err)}`);
  }
  if (item) {
    for (const [name, suffix, viewport] of ITEM_PAGES) {
      await shot(name, `/agenda/items/${item.id}${suffix}`, viewport, SESSION);
    }
  }
  try {
    const raffle = await addItem(demo, ...CANCELLED_ITEM);
    const cancel = await demo.call(
      "POST",
      `/api/agenda/items/${raffle.id}/cancel`,
      { body: { revision: 1 } },
    );
    raffle.revision = expect(cancel, 200, "cancelling the raffle").body
      .revision;
    for (const [name, viewport] of CANCELLED) {
      await shot(name, `/agenda/items/${raffle.id}`, viewport, SESSION);
    }
  } catch (err) {
    fail(`a cancelled item: ${firstLine(err)}`);
  }
}

/** The day view on the fixture's run of show; throws when the fixture lacks an item it names. */
export async function dayShots({ demo, shot }) {
  const { items } = expect(
    await demo.call("GET", "/api/agenda/items"),
    200,
    "the run of show",
  ).body;
  for (const [name, viewport, o] of DAY_VIEW) {
    const title = o.pick ?? o.delay;
    const id = title && items.find((i) => i.title === title)?.id;
    if (title && !id) throw new Error(`the fixture has no "${title}"`);
    await shot(name, dayPath(o, id), viewport, SESSION, o);
  }
}
