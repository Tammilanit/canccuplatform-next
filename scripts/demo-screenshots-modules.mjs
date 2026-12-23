// The Event page's Modules card (#745, sheet 04) at the issue's widths: as it is, with Games
// switched off (its row dimmed; switched on again after the shot), and switching Food off, the
// confirm that says what happens. The confirm with live work, the warning notice, is shot by the
// Food group while its order is open (scripts/demo-screenshots-pizza.mjs). Nothing else is saved.
// scripts/demo-screenshots-pages.mjs shoots these with its other pages (group admin).
// As the event admin: demo-ci lacks `tenants.flags.write`, so it would see "On" where the switches are.
import { PHONE, WIDE } from "./demo-screenshots-shot.mjs";

export const EVENT_ADMIN = "lanstage_session=demo-event-admin";

const save = (page) =>
  Promise.all([
    page.waitForNavigation(),
    page.locator("#modules form button[type=submit]").first().click(),
  ]);

/**
 * The card in view; with `asked`, that part's switch turned off and its confirm shown, and with
 * `live` the confirm's warning that names the part's live work.
 */
export const modulesCard =
  ({ asked, live = false } = {}) =>
  async (page) => {
    await page.locator("#modules").scrollIntoViewIfNeeded();
    if (asked) {
      await page.uncheck(`#mod-${asked}`);
      await save(page);
      await page.locator("#modules-title", { hasText: " off?" }).waitFor({ timeout: 15000 });
      if (live) await page.locator("#modules .lanstage-notice--warn").waitFor({ timeout: 15000 });
    }
    await page.locator("#modules").evaluate((s) => s.scrollIntoView());
  };

/** Games switched off through the confirm, so its row shows as an off part's. */
const gamesOff = async (page) => {
  await modulesCard({ asked: "games" })(page);
  await save(page);
  await page.locator("#modules", { hasText: "Off · not used at this event" }).waitFor({ timeout: 15000 });
  await page.locator("#modules").evaluate((s) => s.scrollIntoView());
};

/** Games on again (switching on needs no confirm), so the shots after see every part on. */
const gamesOn = async (page) => {
  await page.check("#mod-games");
  await save(page);
};

const card = { cookie: EVENT_ADMIN, fullPage: false, ready: modulesCard() };
const off = { cookie: EVENT_ADMIN, fullPage: false, ready: gamesOff, after: gamesOn };
const confirm = { cookie: EVENT_ADMIN, fullPage: false, ready: modulesCard({ asked: "pizza" }) };

export const MODULE_SHOTS = [
  ["admin-event-modules", "/admin/event", WIDE, card],
  ["admin-event-modules-phone", "/admin/event", PHONE, card],
  ["admin-event-modules-off", "/admin/event", WIDE, off],
  ["admin-event-modules-off-phone", "/admin/event", PHONE, off],
  ["admin-event-modules-confirm", "/admin/event", WIDE, confirm],
  ["admin-event-modules-confirm-phone", "/admin/event", PHONE, confirm],
];
