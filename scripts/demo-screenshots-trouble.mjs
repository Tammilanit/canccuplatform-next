// The pages of scripts/demo-screenshots.mjs's second and third passes, `--trouble` and
// `--agenda-down`: Health with a part down, Stack health and Fixes on the superadmin hostname, and
// the menu's Health note on other modules' shells. Their group is the one their path names
// (scripts/demo-screenshots-groups.mjs); apart from demo-screenshots-pages.mjs for its size.
import { writeFileSync } from "node:fs";
import { DESK, PHONE } from "./demo-screenshots-shot.mjs";

// Health with a part down, and the menu saying so: the second pass, `--trouble`, which
// scripts/demo-screenshots runs while it holds notify stopped. An event's crew see the platform as
// one word (#1302, D18), so the page says "Down" for the platform, not notify by name; every part
// by name is Stack health's, on the superadmin hostname. On the desktop shot the page follows a
// check (health.js): the run fails if the page reloads instead of swapping its live parts in.
const LIVE_PARTS = '[data-lanstage-live="parts"]';
const followsACheck = async (page) => {
  // Gone with the document if the page reloads; the mark goes with the part when it is swapped.
  await page.evaluate((sel) => {
    window.lanstageSameDocument = true;
    document.querySelector(sel).dataset.lanstageBefore = "1";
  }, LIVE_PARTS);
  await page.waitForFunction(
    (sel) => !document.querySelector(`${sel}[data-lanstage-before]`),
    LIVE_PARTS,
    { timeout: 30000 },
  );
  if (!(await page.evaluate(() => window.lanstageSameDocument === true)))
    throw new Error("Health reloaded the page instead of swapping the check");
  if (!(await page.getByText("Platform: down. The platform team is on it.").count()))
    throw new Error("Health does not say the platform is down while notify is stopped");
  if (!(await page.locator(".lanstage-incident").count()))
    throw new Error("Health shows no incident card while the seeded incidents are open");
};
// Last, the page asks scripts/demo-screenshots to start notify again (a file in the work
// directory, which it watches) and must clear the menu's "1 down" from a check, not a reload.
const HEALTH_NOTE = 'a.lanstage-menu__item[href$="/health-view"] .lanstage-badge';
const followsRecovery = async (page) => {
  if (!(await page.locator(HEALTH_NOTE).count()))
    throw new Error("the menu's Health item has no note while notify is down");
  await page.evaluate(() => (window.lanstageSameDocument = true));
  writeFileSync("start-notify", "");
  await page.waitForFunction(
    (sel) => !document.querySelector(sel),
    HEALTH_NOTE,
    { timeout: 90000 },
  );
  if (!(await page.evaluate(() => window.lanstageSameDocument === true)))
    throw new Error("Health reloaded the page instead of swapping the check");
};
// Every module's shell says so too (#478): its menu's note comes from admin after the page loads
// (admin's shell.js), and the shot waits for it.
const noted = async (page) => {
  await page.locator(HEALTH_NOTE).waitFor({ timeout: 30000 });
};
// Stack health on the superadmin hostname (plan-stack-health), as the CI stack's superadmin
// (scripts/demo-screenshots-health.sql seeds the session): it waits for notify's incident, which
// opens once three checks in a row agree (contracts/admin.md), and health.js swaps it in.
const SUPERADMIN = "superadmin.localhost";
const AS_SUPERADMIN = { host: SUPERADMIN, cookie: "lanstage_session=demo-superadmin" };
const notifyIncident = async (page) => {
  await page.waitForFunction(
    () => document.querySelector('[data-lanstage-live="needs"] .lanstage-incident'),
    null,
    { timeout: 90000 },
  );
};
// The Fixes page must show the seeded log, each result kind, not an empty one.
const LOGGED = ["Back in 14 s", "Gave up after 3 tries", "Refused token", "Waited: takeover on"];
const seededLog = async (page) => {
  const shown = await page.evaluate(() => document.body.innerText);
  for (const t of LOGGED) if (!shown.includes(t)) throw new Error(`the log does not say "${t}"`);
};
// Health while the platform is down (sheet 13): the red band and tile over the seeded incidents
// (scripts/demo-screenshots-health.sql), named for their frames as the health pass's are.
export const TROUBLE = [
  ["pvb-13-1280", "/admin/health-view", DESK, { ready: followsACheck }],
  ["pvb-13-390", "/admin/health-view", PHONE, {}],
  [
    "pvb-plan-stack-health-1280",
    "/admin/stack",
    DESK,
    { ...AS_SUPERADMIN, ready: notifyIncident },
  ],
  ["pvb-plan-stack-health-390", "/admin/stack", PHONE, { ...AS_SUPERADMIN, touch: true }],
  // The dialog's backdrop is fixed to the window: shot as tall as the page, it covers all of it
  // (a full-page capture leaves it where the first window ended, #1591).
  ["pvb-plan-stack-health-b-1280", "/admin/stack/alerts", DESK, { ...AS_SUPERADMIN, tall: true }],
  ["pvb-plan-stack-health-b-390", "/admin/stack/alerts", PHONE, { ...AS_SUPERADMIN, touch: true }],
  // Fixes (#1304, sheets 06 and 07): the restart dialog over Stack health, a part's last lines
  // (read through the ops sidecar from the CI stack's own containers, frame 07 B) and the Fixes
  // page over the log demo-screenshots-health.sql seeds (frame 07 A); 07 C is the health pass's.
  ["fixes-restart-1280", "/admin/stack/parts/agenda/restart", DESK, AS_SUPERADMIN],
  ["fixes-restart-390", "/admin/stack/parts/agenda/restart", PHONE, { ...AS_SUPERADMIN, touch: true }],
  ["pvb-07b-1280", "/admin/stack/parts/agenda/logs", DESK, AS_SUPERADMIN],
  ["pvb-07b-390", "/admin/stack/parts/agenda/logs", PHONE, { ...AS_SUPERADMIN, touch: true }],
  ["pvb-07a-1280", "/admin/fixes", DESK, { ...AS_SUPERADMIN, ready: seededLog }],
  ["pvb-07a-390", "/admin/fixes", PHONE, { ...AS_SUPERADMIN, touch: true, ready: seededLog }],
  ["agenda-trouble", "/agenda/", DESK, { ready: noted }],
  ["screen-devices-trouble", "/admin/screen/devices", DESK, { ready: noted }],
  [
    "health-view-recovered",
    "/admin/health-view",
    DESK,
    { ready: followsRecovery },
  ],
];
// Notify's own page can't be shot while notify is down: the third pass, `--agenda-down`, which
// scripts/demo-screenshots runs while it holds the run of show stopped.
export const AGENDA_DOWN = [
  ["notify-topics-trouble", "/notify/admin/topics", DESK, { ready: noted }],
];
/** The dry run's lines of the trouble and agenda-down passes. */
export function troubleListed(at) {
  const listed = (list, pass) =>
    list.map(
      ([name, path, { width, height }, o]) =>
        `  ${name}.png  ${o?.host ? at(path).replace(/\/\/[^/:]+/, `//${o.host}`) : at(path)}  (${width}×${height}, ${pass})`,
    );
  return [
    ...listed(TROUBLE, "--trouble"),
    ...listed(AGENDA_DOWN, "--agenda-down"),
  ];
}
