// The Event page's Modules card (#745, sheet 04) at the issue's widths, and switching Food off: the
// confirm that says what happens and names live work. Nothing is saved: the confirm is only shown.
// scripts/demo-screenshots-pages.mjs shoots them with its other pages (group admin).
import { PHONE, WIDE } from "./demo-screenshots-shot.mjs";

const modulesCard =
  ({ foodOff = false } = {}) =>
  async (page) => {
    await page.locator("#modules").scrollIntoViewIfNeeded();
    if (foodOff) {
      await page.uncheck("#mod-pizza");
      await page.locator("#modules form button[type=submit]").first().click();
      await page.getByText("Switch Food off?").waitFor({ timeout: 15000 });
    }
    await page.locator("#modules").evaluate((s) => s.scrollIntoView());
  };

export const MODULE_SHOTS = [
  ["admin-event-modules", "/admin/event", WIDE, { fullPage: false, ready: modulesCard() }],
  ["admin-event-modules-phone", "/admin/event", PHONE, { fullPage: false, ready: modulesCard() }],
  [
    "admin-event-modules-confirm",
    "/admin/event",
    WIDE,
    { fullPage: false, ready: modulesCard({ foodOff: true }) },
  ],
  [
    "admin-event-modules-confirm-phone",
    "/admin/event",
    PHONE,
    { fullPage: false, ready: modulesCard({ foodOff: true }) },
  ],
];
