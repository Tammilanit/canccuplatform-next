// What the screen shots wait for and check on the page before each shot (screens.mjs).
import { turnsSettled } from "./dashboard.mjs";

/** The layout of the screen's orientation is on the page (the heartbeat tells the server). */
export async function layout(page, [width, height]) {
  await page.waitForFunction(
    (portrait) => {
      const el = document.querySelector(".canccu-layout");
      const ratio = Number(el?.style.getPropertyValue("--canccu-layout-ratio"));
      return el !== null && ratio > 0 && ratio < 1 === portrait;
    },
    height > width,
    { timeout: 30_000 },
  );
}

/**
 * The rail is a pool box (#923 D4): it picks from the zone's pool, 40 s a turn (D13), so which
 * widget it shows at a moment depends on the clock. The shot waits for a filled rail, any pool
 * widget and not its idle logo.
 */
const RAIL_FILLED =
  ".canccu-region--rail > .canccu-widget.canccu-is-active:not(.canccu-widget--logo)";

/** The rail's widget type, or null while it shows none. */
const railShows = (page) =>
  page
    .$eval(RAIL_FILLED, (el) => /canccu-widget--[a-z_]+/.exec(el.className)?.[0] ?? null)
    .catch(() => null);

/**
 * The rail filled once the page has settled. `settle` may wait up to 10 s, in which the rail can
 * turn, so it is looked for again after it: the same widget, or a new turn waited out.
 */
export async function railSettled(page) {
  for (let turn = 0; turn < 3; turn++) {
    await page.waitForSelector(RAIL_FILLED, { timeout: 40_000 });
    const before = await railShows(page);
    await settle(page);
    if (before !== null && (await railShows(page)) === before) return;
  }
  throw new Error("the rail turned each time the page settled");
}

/** The rail shows its idle choice, on both of its turns: never the emptied run of show. */
export async function railShowsIdle(page) {
  await page.waitForSelector(".canccu-region--rail > .canccu-widget--logo.canccu-is-active", {
    timeout: 40_000,
  });
  if ((await page.$(".canccu-region--rail .canccu-widget--agenda_now")) !== null)
    throw new Error("the rail drew its run of show without a row");
  if ((await page.$(".canccu-region--rail .canccu-widget__zone")) !== null)
    throw new Error("the rail's logo names the zone: a second header, not the event's card");
}

/** The pairing code's expiry is the frame's last line, under the instruction (mockup 05, sheet 9). */
export async function expiryLast(page) {
  const [foot, lines] = await Promise.all(
    [".canccu-frame__foot", ".canccu-frame--pairing .canccu-frame__bottom"].map((sel) =>
      page.$eval(sel, (node) => node.getBoundingClientRect().toJSON()),
    ),
  );
  if (foot.top < lines.bottom)
    throw new Error("the pairing frame's expiry sits above its instruction");
}

/** Fonts and images loaded, the entry fade done, and no turn caught mid-crossfade (#535). */
export async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500);
  await turnsSettled(page);
}
