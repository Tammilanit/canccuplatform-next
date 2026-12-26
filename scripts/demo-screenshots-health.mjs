// Health for event crew beside its plan frames (#1302: sheets 02 and 03, plan-alert-settings; #1303:
// plan-alert-settings with Where alerts go filled in), a
// pass of scripts/demo-screenshots (group `admin`) after scripts/demo-screenshots-health.sql gave
// the demo event the incidents sheet 02 draws: one Down not acked, one Stuck acked, one muted
// subject and three that fixed themselves today, which no API of the CI stack makes. Each shot is
// named for its frame, `pvb-health-<frame>-<width>`, so a reviewer holds it against the frame;
// `health` keeps them apart from the control room's `pvb-02` and `pvb-03` (#744). The
// platform down state (sheet 13) and Stack health (plan-stack-health) are the trouble pass's
// (demo-screenshots-pages.mjs), which holds notify stopped. `--gave-up` takes frame 07 C (#1304),
// an auto-fix that gave up on the demo event's bot, after scripts/demo-screenshots-fixes.sql
// opened that incident once the trouble pass was done, so no other Health shot shows it.
// Usage: node demo-screenshots-health.mjs [--dry-run] [--base BASE_URL] [--out DIR] [--groups LIST]
//          [--check] [--gave-up]   (the groups and the check as in demo-screenshots.mjs)
import { mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  DEMO_HOST,
  SCREEN,
  SESSION,
} from "../modules/screen/test/stack/client.mjs";
import { GROUPS, pickGroups } from "./demo-screenshots-groups.mjs";
import { DESK, PHONE, firstLine, shooter } from "./demo-screenshots-shot.mjs";

const { values: opts } = parseArgs({
  options: {
    "dry-run": { type: "boolean", default: false },
    base: { type: "string", default: "http://127.0.0.1" },
    out: { type: "string", default: "screenshots" },
    groups: { type: "string", default: GROUPS.join(",") },
    check: { type: "boolean", default: false },
    "gave-up": { type: "boolean", default: false },
  },
});
const base = new URL(opts.base);
const port = base.port ? `:${base.port}` : "";
const at = (path) => `http://${DEMO_HOST}${port}${path}`;

const INCIDENT = "/admin/health-view/incidents/inc_demo_dark";
/** What each view must say, so a shot of the wrong state fails instead of passing quietly. */
const says =
  (...texts) =>
  async (page) => {
    await page
      .waitForLoadState("networkidle", { timeout: 5000 })
      .catch(() => undefined);
    const shown = await page.evaluate(() => document.body.innerText);
    for (const t of texts)
      if (!shown.includes(t)) throw new Error(`does not say "${t}"`);
  };
const NOW = says(
  "Main hall screen 2 is dark",
  "Lobby screen 3 shows nothing",
  "PC moved",
);
// Where alerts go filled in (#1303): the demo event's alerts channel and role on the fake Discord's
// guild (the front pass's; made here if that pass made none) and a webhook set as the frame draws
// it, ending in k9Qe, through the page's own form.
const WEBHOOK = `https://discord.com/api/webhooks/100000000000000555/${"x".repeat(60)}k9Qe`;
const WHERE = says(
  "#crew-alerts",
  "@Crew on duty",
  "…k9Qe",
  "From the bot's binding",
);
const whereAlertsGo = async (page) => {
  const made = await page.evaluate(
    async () =>
      (
        await fetch("/api/bot/guild/purposes/create-missing", {
          method: "POST",
        })
      ).status,
  );
  if (made !== 200)
    throw new Error(`the bot's create-missing answered ${made}`);
  await page.fill("#lanstage-alert-webhook", WEBHOOK);
  await Promise.all([
    page.waitForURL(/webhook=saved/),
    page.press("#lanstage-alert-webhook", "Enter"),
  ]);
  await page.goto(at("/admin/health-view/alerts"));
  await WHERE(page);
};
const LISTED = [
  ["pvb-health-02-1280", "/admin/health-view", DESK, NOW],
  ["pvb-health-02-390", "/admin/health-view", PHONE, NOW],
  ["pvb-health-03a-1280", INCIDENT, DESK, says("What happened", "What to check")],
  ["pvb-health-03b-390", INCIDENT, PHONE, says("What to check")],
  ["pvb-health-03c-1280", `${INCIDENT}/mute`, DESK, says("Mute Main hall screen 2", "never for ever", "Mute for 1 hour")],
  ["pvb-health-03c-390", `${INCIDENT}/mute`, PHONE, says("Until the event ends")],
  ["pvb-health-03d-1280", "/admin/health-view/history", DESK, says("incidents today", "Kept for")],
  ["pvb-health-03d-390", "/admin/health-view/history", PHONE, says("incidents today")],
  ["pvb-plan-alert-settings-1280", "/admin/health-view/alerts", DESK, says("A screen is dark")],
  ["pvb-plan-alert-settings-390", "/admin/health-view/alerts", PHONE, says("Reminders")],
  ["pvb-plan-alert-settings-where-1280", "/admin/health-view/alerts", DESK, whereAlertsGo],
  ["pvb-plan-alert-settings-where-390", "/admin/health-view/alerts", PHONE, WHERE],
];
const GAVE_UP = [
  [
    "pvb-07c-390",
    "/admin/health-view/incidents/inc_demo_gave_up",
    PHONE,
    says("Fix gave up", "Auto-fix gave up", "token refused"),
  ],
];
const admin = pickGroups(opts.groups).has("admin");
const SHOTS = !admin ? [] : opts["gave-up"] ? GAVE_UP : LISTED;

if (opts["dry-run"]) {
  if (SHOTS.length === 0) process.exit(0);
  console.log(
    `dry run, would ${opts.check ? "check, writing no PNG of a page" : `screenshot into ${opts.out}/`}, after scripts/demo-screenshots-health.sql seeds the demo event's incidents:`,
  );
  for (const [name, path, { width, height }] of SHOTS)
    console.log(
      `  ${name}.png  ${at(path)}  (${width}×${height}, the seeded incidents)`,
    );
  if (admin && !opts["gave-up"]) {
    console.log(
      "then, after scripts/demo-screenshots-fixes.sql opens the bot's gave-up incident:",
    );
    for (const [name, path, { width, height }] of GAVE_UP)
      console.log(
        `  ${name}.png  ${at(path)}  (${width}×${height}, --gave-up)`,
      );
  }
  process.exit(0);
}
if (SHOTS.length === 0) process.exit(0);

Object.assign(SCREEN, { host: base.hostname, port: Number(base.port || 80) });
const { chromium } = await import("playwright-core");
mkdirSync(opts.out, { recursive: true });
const failures = [];
let count = 0;
const browser = await chromium.launch();
const shot = shooter({
  browser,
  at,
  out: opts.out,
  check: opts.check,
  fail: (what) => {
    failures.push(what);
    console.log(`FAIL ${what}`);
  },
  ok: (what) => {
    console.log(`ok   ${what}`);
    count++;
  },
});
try {
  for (const [name, path, viewport, ready] of SHOTS)
    await shot(name, path, viewport, SESSION, {
      ready,
      touch: viewport === PHONE,
    });
} catch (err) {
  failures.push(`health: ${firstLine(err)}`);
  console.log(`FAIL health: ${firstLine(err)}`);
} finally {
  await browser.close();
}
if (failures.length) {
  console.log(`demo-screenshots-health: ${failures.length} failed`);
  process.exit(1);
}
console.log(`demo-screenshots-health: ${count} views in ${opts.out}/`);
