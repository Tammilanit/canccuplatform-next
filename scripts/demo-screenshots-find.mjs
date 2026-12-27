// Finding a page or a setting by its name (#1605), beside find-390.png: shots of
// scripts/demo-screenshots.mjs in the pages' OTHERS, on the control center's shell. `/` on a PC
// moves to the side menu's field, a phone opens More; a word that finds a page and settings, then
// one that finds nothing, which leaves the menu's pages in view.
import { DESK, PHONE } from "./demo-screenshots-shot.mjs";

const finding = (typed, phone) => async (page) => {
  if (phone) await page.locator('.lanstage-tabbar [popovertarget="lanstage-menu"]').click();
  else await page.keyboard.press("/");
  await page.locator(".lanstage-find__input").fill(typed);
  const shown = typed === "zzqx" ? ".lanstage-find__none" : ".lanstage-find__list li";
  await page.locator(shown).first().waitFor({ timeout: 5000 });
  if (typed !== "zzqx" && !(await page.getByText("Ticker speed", { exact: true }).count()))
    throw new Error(`the find lists no "Ticker speed" for "${typed}"`);
  await page.waitForTimeout(300);
};
export const FIND_SHOTS = [
  ["find", "/admin/", DESK, { fullPage: false, ready: finding("ticker") }],
  ["find-phone", "/admin/", PHONE, { fullPage: false, ready: finding("ticker", true) }],
  ["find-nothing", "/admin/", DESK, { fullPage: false, ready: finding("zzqx") }],
  [
    "find-nothing-phone",
    "/admin/",
    PHONE,
    { fullPage: false, ready: finding("zzqx", true) },
  ],
];
