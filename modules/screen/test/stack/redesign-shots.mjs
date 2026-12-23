// The redesign's frames that no other view draws (#1088, plan Task 9; docs/design/screen-redesign/
// README.md), for the lead's plan-vs-build check: the run of show on its Next and Hours pages
// (frames 10a and 10b) and the header with two schedule chips due. Handed on the Dashboard
// (pool-shots.mjs); the run of show's pages turn on the zone's clock, so each shot waits for its
// page and takes it while that page still holds.

/** The rail on each page of the run of show (player/src/run-of-show.ts), and the header's chips. */
export const REDESIGN_DRAWN = {
  "dashboard-run-of-show-next":
    ".lanstage-region--rail > .lanstage-widget--agenda_now.lanstage-is-active",
  "dashboard-run-of-show-hours":
    ".lanstage-region--rail > .lanstage-widget--agenda_timeline.lanstage-is-active",
  "dashboard-header-chips":
    ".lanstage-widget--clock > .lanstage-widget__chip:not([data-chip-away])",
};

/** Next holds 12 s and Hours 10 s: a page found again after the cross-fade holds for the shot. */
const FADE_MS = 1200;

/** Waits until `selector` has held for a cross-fade, on one of the next three turns. */
export async function held(page, selector) {
  for (let turn = 0; turn < 3; turn++) {
    await page.waitForSelector(selector, { timeout: 30_000 });
    await page.waitForTimeout(FADE_MS);
    if ((await page.$(selector)) === null) continue;
    // A theme's slower fade: the page at full strength, not caught half way.
    const full = await page
      .waitForFunction(
        (sel) => {
          const e = document.querySelector(sel);
          return e !== null && getComputedStyle(e).opacity === "1";
        },
        selector,
        { timeout: 5000 },
      ) // prettier-ignore
      .then(
        () => true,
        () => false,
      );
    if (full) return;
  }
  throw new Error(`${selector} never held for ${String(FADE_MS)} ms`);
}

/**
 * Themes whose chip may be too wide for the Dashboard's half header beside the date and time, even
 * lean (Daylight at 1920 × 1080 and 2560 × 1440, Cozy LAN at 2560 but not 1920, at every minute of
 * the day, #1161), where the header then shows none (header-chips.ts, short of room) and says so.
 * Synthwave's room turns on the date's width in its display face: none on some dates at both sizes
 * ("Mon 20 Sept"), and at 2560 on more ("Sun 20 Dec", "Wed 23 Dec"), whose text, its glyphs
 * rounded to whole pixels, grows more than the box (#1535).
 */
const NARROW_CHIP_ROOM = ["daylight", "cozy-lan", "synthwave"];

/**
 * What the chips view has drawn in `theme`: a chip, or where one may not fit, the header's none.
 * Not a chip alone there: the chip shows in the fallback face until the theme's arrives and the
 * header is fitted again, so a wait for it passed only when it caught that second (#1161).
 */
export const chipsDrawn = (theme) => {
  const drawn = REDESIGN_DRAWN["dashboard-header-chips"];
  const none = ".lanstage-widget--clock[data-chips-none]";
  return NARROW_CHIP_ROOM.includes(theme) ? `${drawn}, ${none}` : drawn;
};

/**
 * A chip beside the date and time, none over the clock (contracts/screen.md, `clock`): the
 * Dashboard's clock box, half the header, holds one at a time, turning (header-chips.ts).
 */
async function chipsBeside(page, theme) {
  await page.waitForSelector(chipsDrawn(theme), { timeout: 30_000 });
  const over = await page.$eval(".lanstage-widget--clock", (clock) => {
    const time = clock.querySelector(":scope > .lanstage-widget__big")?.getBoundingClientRect();
    if (time === undefined) return "no time drawn";
    const chips = [...clock.querySelectorAll(":scope > .lanstage-widget__chip")];
    const hit = chips.find((c) => {
      const r = c.getBoundingClientRect();
      return r.width > 0 && r.right > time.left && r.left < time.right && r.bottom > time.top && r.top < time.bottom; // prettier-ignore
    });
    return hit === undefined ? null : `a chip over the time: ${hit.textContent ?? ""}`;
  });
  if (over !== null) throw new Error(over);
}

/** What each view checks once it has settled, before its shot (screens.mjs, EXTRA_CHECKS). */
export const REDESIGN_CHECKS = {
  "dashboard-run-of-show-next": (page) => held(page, REDESIGN_DRAWN["dashboard-run-of-show-next"]),
  "dashboard-run-of-show-hours": (page) =>
    held(page, REDESIGN_DRAWN["dashboard-run-of-show-hours"]),
  "dashboard-header-chips": chipsBeside,
};

/**
 * The header's clock with two chips due (compose/chips.ts): a pizza order closing in 12 minutes
 * and the quiet hours in 25, nearest first, as compose words them.
 */
export function withChips(s) {
  const now = Date.now();
  const iso = (min) => new Date(now + min * 60_000).toISOString();
  const hhmm = (min) => new Intl.DateTimeFormat("en-GB", { timeZone: s.tenant.time_zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now + min * 60_000); // prettier-ignore
  const chips = [
    { kind: "food", label: "Food", text: "Pizza order 2", time: `closes ${hhmm(12)}`, detail: "Demo Pizzeria", at: iso(12) }, // prettier-ignore
    { kind: "quiet_hours", label: "Quiet", text: "Quiet hours", time: `from ${hhmm(25)}`, detail: null, at: iso(25) }, // prettier-ignore
  ];
  const clock = (w) => (w.widget === "clock" ? { ...w, view: { ...w.view, chips } } : w);
  return { ...s, regions: s.regions.map((r) => ({ ...r, widgets: r.widgets.map(clock) })) };
}
