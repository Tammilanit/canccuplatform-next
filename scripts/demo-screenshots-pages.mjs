// The pages of scripts/demo-screenshots.mjs that open at one URL each: the organiser shell, a part's
// Settings in each state of its save bar, Health with a part down (the `--trouble` pass), the
// menu's Health note on other modules' shells (`--trouble` and `--agenda-down`), and the front door
// and error family. Their group is the one their path names
// (scripts/demo-screenshots-groups.mjs). A new page joins here.
import { writeFileSync } from "node:fs";
import { SESSION, expect } from "../modules/screen/test/stack/client.mjs";
import { MODULE_SHOTS } from "./demo-screenshots-modules.mjs";
import { PROFILE_SHOTS } from "./demo-screenshots-profile.mjs";
import { FIND_SHOTS } from "./demo-screenshots-find.mjs";
import { DESK, FI, PHONE, WIDE, cutWords, firstLine } from "./demo-screenshots-shot.mjs";

export const CHECK_IN = "@check-in";
// Each surface people use, at the width they use it at, full page. A new page joins here. The
// organiser shell's pages are shot at both widths: on a phone the menu becomes the bottom bar.
const SHELL = [
  // The admin home: the organiser's control center (#744); the crew desk as an organiser opens
  // it; and the Event page with every base setting (#782).
  ["admin-home", "/admin/"],
  ["admin-desk", "/admin/desk"],
  ["admin-event", "/admin/event"],
  // "How do I get a bucket?" under the Storage section's bucket choice (#949).
  ["admin-event-storage-help", "/admin/event/storage/help"],
  ["settings", "/admin/settings"],
  ["health-view", "/admin/health-view"],
  // Health's History and Alert settings with the window's line (#1302).
  ["health-history", "/admin/health-view/history"],
  ["health-alerts", "/admin/health-view/alerts"],
  ["profile", "/admin/profile"],
  ["people", "/admin/people"],
  ["notify-topics", "/notify/admin/topics"],
  // Notifications' Advanced view, grouped, with choices and a tooltip on each control (#782).
  ["notify-topics-advanced", "/notify/admin/topics/advanced"],
];
export const PAGES = [
  ...SHELL.flatMap(([name, path]) => [
    [name, path, DESK],
    [`${name}-phone`, path, PHONE],
  ]),
  ["settings-wide", "/admin/settings", WIDE],
  // Beside the admin control room brief's sheets 07 and 09 at 1440 px (#748): the Event page with
  // its language and look, and what a profile load replaces.
  ["admin-event-wide", "/admin/event", WIDE],
  ["profile-load-ask-wide", "/admin/profile/load", WIDE],
  // Every part's Settings form at both widths (#732): each kind of control is in one of them.
  // Screen's desktop form is SETTINGS_STATES' first shot. Food's is its own Settings tab (#747),
  // which the pizza group shoots.
  ...["admin", "agenda", "bot", "games", "notify", "screen"].flatMap(
    (part) => [
      ...(part === "screen"
        ? []
        : [[`settings-${part}`, `/admin/settings/${part}`, DESK]]),
      [`settings-${part}-phone`, `/admin/settings/${part}`, PHONE],
    ],
  ),
  ["studio-history", "/theming/studio/history", DESK], ["studio-history-phone", "/theming/studio/history", PHONE],
  ["hub-preview-phone", "/theming/studio/preview/hub", PHONE],
  // Before the fixture fills the run of show, so its empty state stays checked.
  ["agenda-empty", "/agenda/", DESK],
  ["agenda-new-item", "/agenda/items/new", DESK],
  // The zone picker of the item and template forms at both widths (#1698).
  ["agenda-new-item-phone", "/agenda/items/new", PHONE],
  ["agenda-template-new", "/agenda/templates/new", DESK],
  ["agenda-template-new-phone", "/agenda/templates/new", PHONE],
  ["agenda-quick-add-phone", "/agenda/add", PHONE],
  ["notify-new-topic", "/notify/admin/topics/new", DESK],
  ["check-in-phone", CHECK_IN, PHONE],
  // Event profile (sheet 4): Load and Upload ask first; Load names what it replaces (#748).
  ["profile-load-ask", "/admin/profile/load", DESK],
  ["profile-load-ask-phone", "/admin/profile/load", PHONE],
  ["profile-upload-ask", "/admin/profile/upload", DESK],
  ["profile-upload-ask-phone", "/admin/profile/upload", PHONE],
];
// A part's Settings (sheet 4): its groups, then each state of the save bar, shot as the window
// shows it, so the bar sits at the foot. The changed field is scrolled to the middle, clear of the
// bar, so its "Was 45." shows; the shot waits out the bar's step aside on a phone, which the scroll
// starts. "Couldn't save" is a save that never reaches the platform.
const SETTINGS_FORM = "/admin/settings/screen";
const OFFLINE = "#lanstage-field-offline_after_seconds";
const typed = (value) => async (page) => {
  await page.fill(OFFLINE, value);
  await page
    .locator(OFFLINE)
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(900);
};
const unanswered = async (page) => {
  await page.route(`**${SETTINGS_FORM}`, (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await typed("30")(page);
  await page.click("[data-lanstage-save]");
  await page.locator("[data-lanstage-unanswered]:not([hidden])").waitFor();
};
// The stand-in picture's picker (#1707): a dialog on a PC, a sheet from the foot on a phone.
const picker = async (page) => {
  await page.locator("[data-lanstage-picture-open]").scrollIntoViewIfNeeded();
  await page.click("[data-lanstage-picture-open]");
  await page.locator("dialog[data-lanstage-picker][open]").waitFor();
  await page.waitForTimeout(400);
};
export const SETTINGS_STATES = [
  ["settings-screen", DESK, {}],
  // The screens' times (#1486) at the width the issue asks for; settings-screen-phone is PAGES'.
  ["settings-screen-1440", { width: 1440, height: 900 }, {}],
  ["settings-screen-change", DESK, { ready: typed("30"), fullPage: false }],
  [
    "settings-screen-change-phone",
    PHONE,
    { ready: typed("30"), fullPage: false },
  ],
  ["settings-screen-invalid", DESK, { ready: typed("3"), fullPage: false }],
  ["settings-screen-failed", DESK, { ready: unanswered, fullPage: false }],
  ["settings-screen-picker", DESK, { ready: picker, fullPage: false }],
  ["settings-screen-picker-phone", PHONE, { ready: picker, fullPage: false }],
];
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
// The front door, signed out, and one page of the error family (an item that does not exist),
// each at both widths. The error page must answer its own status, not 200.
const SIGN_IN = "/admin/sign-in";
const CREW = "lanstage_session=demo-crew";
const TOURNAMENT_CREW = "lanstage_session=demo-tournament-crew";
async function typeNight(page) {
  await page.fill('input[name="at"]', "00:30");
  await page.waitForTimeout(200);
}
/** The sign-in card in Finnish, every word whole (Finnish is often a third longer). */
async function saysFinnish(page) {
  const html = await page.content();
  for (const w of ['<html lang="fi">', "Järjestäjät ja tiimi", "Tietosuoja"])
    if (!html.includes(w)) throw new Error(`the Finnish sign-in page does not show ${w}`);
  const cut = await cutWords(page);
  if (cut.length) throw new Error(`the Finnish sign-in page cuts words: ${cut.slice(0, 3).join("; ")}`);
}
const MISSING = "/agenda/items/00000000-0000-0000-0000-000000000000/delay";
// A kind's switch saves at once (topics.js) and the notice offers Undo (#782, sheet 01): the
// first shot switches Schedule off, the next one undoes it, so the event ends as it began.
const switchKind = (selector, says) => async (page) => {
  // With a script the switch saves at once, so no Save button may show beside it.
  if (await page.locator(".lanstage-notify-save").first().isVisible()) {
    throw new Error("the Save button is visible beside a switch");
  }
  await Promise.all([page.waitForNavigation(), page.click(selector)]);
  await page.getByText(says).waitFor({ timeout: 10000 });
};
// The Event page's Storage section with the bucket chosen (#949): its fields open, Save waiting
// for a test. On the desktop a test of an address that does not resolve answers in place. The
// demo event stays on the platform: nothing is saved.
const bucketChosen =
  ({ test = false } = {}) =>
  async (page) => {
    await page.locator("#storage").scrollIntoViewIfNeeded();
    await page.check("#ev-storage-s3");
    await page.fill("#ev-endpoint", "https://s3.bucket.invalid");
    await page.fill("#ev-region", "eu-demo-1");
    await page.fill("#ev-bucket", "demo-files");
    await page.fill("#ev-access_key_id", "AKDEMO");
    if (test) {
      await page.fill("#ev-secret", "not-a-real-secret");
      await page.click("[data-lanstage-storage-test]");
      await page.getByText("Test failed").waitFor({ timeout: 15000 });
    }
    await page.locator("#storage").evaluate((s) => s.scrollIntoView());
  };
export const OTHERS = [
  ...MODULE_SHOTS,
  ...FIND_SHOTS,
  [
    "admin-event-storage",
    "/admin/event",
    DESK,
    { fullPage: false, ready: bucketChosen({ test: true }) },
  ],
  [
    "admin-event-storage-phone",
    "/admin/event",
    PHONE,
    { fullPage: false, ready: bucketChosen() },
  ],
  [
    "notify-topics-switched",
    "/notify/admin/topics",
    DESK,
    {
      ready: switchKind(
        "#schedule input[name=enabled]",
        "Schedule is now off for everyone",
      ),
    },
  ],
  [
    "notify-topics-undone-phone",
    "/notify/admin/topics?switched=schedule",
    PHONE,
    {
      ready: switchKind(
        ".lanstage-notify-undo button",
        "Schedule is now on",
      ),
    },
  ],
  // /admin by role (#744): an event's crew get the whole crew desk, a part's crew the desk cut to
  // their part's items, with a link to its page (deploy/compose.ci.yml's stub sessions).
  ...[
    ["admin-crew", CREW],
    ["admin-tournament-crew", TOURNAMENT_CREW],
  ].flatMap(([name, cookie]) => [
    [name, "/admin/", DESK, { cookie }],
    [`${name}-phone`, "/admin/", PHONE, { cookie }],
  ]),
  ["sign-in", SIGN_IN, DESK, { cookie: null }],
  ["sign-in-phone", SIGN_IN, PHONE, { cookie: null }],
  // The sign-in page visitors meet, as a visitor who chose Finnish under More (#1655).
  ["sign-in-fi", SIGN_IN, DESK, { cookie: FI, ready: saysFinnish }],
  ["sign-in-fi-phone", SIGN_IN, PHONE, { cookie: FI, ready: saysFinnish }],
  ["error-not-found", MISSING, DESK, { status: 404 }],
  ["error-not-found-phone", MISSING, PHONE, { status: 404 }],
  // A mistyped organiser address draws the module's page, not the kit's JSON (#556).
  ["error-mistyped", "/admin/setings", DESK, { status: 404 }],
  // Quick add with a time after midnight typed: the next day picked, said why, and the button
  // repeating day and time (#434).
  ["agenda-quick-add-night-phone", "/agenda/add", PHONE, { ready: typeNight }],
  // Last: the copies' shots load a profile (today's own, so the setup stays as it was) (#748).
  ...PROFILE_SHOTS,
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

/** The dry run's lines of the first pass's pages, in the order they are shot. */
export function pagesListed(at) {
  const lines = [];
  for (const [name, path, { width, height }] of PAGES) {
    const shown =
      path === CHECK_IN ? "/notify/check-in?p=arrival&c=<a fresh code>" : path;
    lines.push(`  ${name}.png  ${at(shown)}  (${width}×${height})`);
  }
  for (const [name, { width, height }] of SETTINGS_STATES) {
    lines.push(`  ${name}.png  ${at(SETTINGS_FORM)}  (${width}×${height})`);
  }
  for (const [name, path, { width, height }, o] of OTHERS) {
    const how =
      o.cookie === null
        ? ", signed out"
        : o.cookie
          ? `, as ${o.cookie.split("=")[1]}`
          : o.status
          ? `, answering ${o.status}`
          : "";
    lines.push(`  ${name}.png  ${at(path)}  (${width}×${height}${how})`);
  }
  return lines;
}

// Saved changes, so Settings shows when its parts last changed and what changed.
async function changeSettings(demo, module, values) {
  const now = expect(
    await demo.call("GET", `/api/admin/settings/${module}`),
    200,
    `the ${module} settings`,
  ).body;
  const body = {
    settings_version: now.settings_version,
    values: { ...now.values, ...values(now.values) },
  };
  const put = await demo.call("PUT", `/api/admin/settings/${module}`, { body });
  expect(put, 200, `a change to the ${module} settings`);
}

/** The first pass's pages: Settings first changed when admin's shots are taken. */
export async function pageShots({ demo, at, shot, fail, admin }) {
  if (admin) {
    try {
      await changeSettings(demo, "screen", (v) => ({
        offline_after_seconds: v.offline_after_seconds === 60 ? 45 : 60,
      }));
      // The time zone stays the event's own (#891): another one would move the demo's times.
      await changeSettings(demo, "admin", () => ({ language: "en" }));
    } catch (err) {
      fail(`settings changes: ${firstLine(err)}`);
    }
  }
  for (const [name, page, viewport] of PAGES) {
    let path = page;
    if (path === CHECK_IN) {
      // The code rotates (contracts/notify.md, Check-in), so it is fetched right before its shot.
      try {
        const code = await demo.call(
          "GET",
          "/api/notify/check-in/code?purpose=arrival",
        );
        const url = new URL(
          expect(code, 200, "the check-in code").body.url,
          at("/"),
        );
        path = url.pathname + url.search;
      } catch (err) {
        fail(`${name}: ${firstLine(err)}`);
        continue;
      }
    }
    await shot(name, path, viewport, SESSION);
  }
  for (const [name, viewport, o] of SETTINGS_STATES) {
    await shot(name, SETTINGS_FORM, viewport, SESSION, o);
  }
  for (const [name, path, viewport, o] of OTHERS) {
    // A shot's own session (the crew desk's crew, #744), else the organiser's; null signed out.
    await shot(name, path, viewport, o.cookie === undefined ? SESSION : o.cookie, o);
  }
}
