// What the screen shots wait for and check on the page before each shot (screens.mjs).
import { turnsSettled } from "./dashboard.mjs";

/** The layout of the screen's orientation is on the page (the heartbeat tells the server). */
export async function layout(page, [width, height]) {
  await page.waitForFunction(
    (portrait) => {
      const el = document.querySelector(".lanstage-layout");
      const ratio = Number(el?.style.getPropertyValue("--lanstage-layout-ratio"));
      return el !== null && ratio > 0 && ratio < 1 === portrait;
    },
    height > width,
    { timeout: 30_000 },
  );
}

/**
 * The rail is a pool box (#923 D4): it picks from the zone's pool, 40 s a turn (D13), so which
 * widget it shows at a moment depends on the clock. The shot waits for a filled rail, any pool
 * widget and not its idle logo. In the Hero layout the band shows that logo while the hero holds
 * the run of show (hero-rail.ts), so the `hero` shot waits that turn out on purpose: the pinned
 * view `hero-run-of-show` (hero-run-of-show.mjs) shoots and measures that page every run.
 */
const RAIL_FILLED =
  ".lanstage-region--rail > .lanstage-widget.lanstage-is-active:not(.lanstage-widget--logo)";

/** The rail's widget type, or null while it shows none. */
const railShows = (page) =>
  page
    .$eval(RAIL_FILLED, (el) => /lanstage-widget--[a-z_]+/.exec(el.className)?.[0] ?? null)
    .catch(() => null);

/**
 * The built-in ticker is never cut off (#442): every line that says it fits does, so one measured
 * off the page cannot pass. With `crawls`, where the demo's ticker is wider than its box, the line
 * crawls. A theme's own ticker template draws no built-in line and is left alone.
 */
export async function tickerFitted(page, crawls) {
  const sel = ".lanstage-widget--ticker .lanstage-widget__line";
  await page.waitForFunction(
    (lines) => [...document.querySelectorAll(lines)].every((el) => el.dataset.fit !== undefined),
    sel,
    { timeout: 10_000 },
  );
  const lines = await page.$$eval(sel, (els) =>
    els.map((el) => ({ fit: el.dataset.fit, cut: el.scrollWidth > el.clientWidth + 1 })),
  );
  if (lines.some((line) => line.fit === "fits" && line.cut))
    throw new Error("the ticker's line is cut off: it was measured as fitting");
  if (crawls && !lines.some((line) => line.fit === "crawl"))
    throw new Error("the demo's long ticker does not crawl");
}

/**
 * An emergency wears its fixed red (claims.css) whatever the layout does to its cards, and in the
 * hero no theme band paints the theme's glows over it (stage.css).
 */
export async function emergencyIsRed(page, region) {
  const sel = `.lanstage-region--${region} > .lanstage-widget--announcement`;
  await page.waitForSelector(sel, { timeout: 30_000 });
  const { background, band } = await page.$eval(sel, (card) => {
    const theme = card.querySelector(".lanstage-widget__band--theme");
    return {
      background: getComputedStyle(card).backgroundColor,
      band: theme === null ? "none" : getComputedStyle(theme).display,
    };
  });
  if (background !== "rgb(185, 28, 28)")
    throw new Error(`the emergency in the ${region} region is ${background}, not its fixed red`);
  if (band !== "none")
    throw new Error(`the emergency in the ${region} region shows the theme's band`);
}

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
  await page.waitForSelector(".lanstage-region--rail > .lanstage-widget--logo.lanstage-is-active", {
    timeout: 40_000,
  });
  if ((await page.$(".lanstage-region--rail .lanstage-widget--agenda_now")) !== null)
    throw new Error("the rail drew its run of show without a row");
  if ((await page.$(".lanstage-region--rail .lanstage-widget__zone")) !== null)
    throw new Error("the rail's logo names the zone: a second header, not the event's card");
  // One logo box at most besides the header's (#984): another box with nothing to show gives its
  // cells away (contracts/screen.md, Waiting boxes).
  const logos = await page.$$eval(
    '.lanstage-region:not([data-role="header"]) > .lanstage-widget--logo.lanstage-is-active',
    (els) => els.map((el) => el.parentElement?.className ?? ""),
  );
  if (logos.length > 1) throw new Error(`${logos.length} boxes show the logo: ${logos.join(", ")}`);
}

/** The pairing code's expiry is the frame's last line, under the instruction (mockup 05, sheet 9). */
export async function expiryLast(page) {
  const [foot, lines] = await Promise.all(
    [".lanstage-frame__foot", ".lanstage-frame--pairing .lanstage-frame__bottom"].map((sel) =>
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
