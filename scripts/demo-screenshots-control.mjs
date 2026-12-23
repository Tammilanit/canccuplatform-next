// The control center and the crew desk beside their plan frames (#744; the admin control room
// brief, sheets 02 and 03), a pass of scripts/demo-screenshots (group `admin`) after
// scripts/demo-screenshots-control.sql gave the demo event the screens, food orders, arrivals and
// phones the frames show, and after Health's pass, whose open incidents are the frames' screen rows
// of "Needs you". It first makes the frames' live day through the agenda's API, relative to now:
// the tournament's group stage running with a food order beside it, Dinner and the Raffle next,
// and takes out the day's other items, which earlier passes made; at the end it removes its own.
// Each shot is named for its frame, `pvb-<frame>-<width>`, `c` for the frame's third view: the
// control center as the organiser (demo-ci) and the crew desk as Sami, the Food crew member of
// sheet 03 (deploy/compose.ci.yml's demo-food-crew), with the delay sheet open on a phone.
// Usage: node demo-screenshots-control.mjs [--dry-run] [--base BASE_URL] [--out DIR]
//          [--groups LIST] [--check]   (the groups and the check as in demo-screenshots.mjs)
import { mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  DEMO_HOST,
  SCREEN,
  SESSION,
  event,
  expect,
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
  },
});
const base = new URL(opts.base);
const port = base.port ? `:${base.port}` : "";
const at = (path) => `http://${DEMO_HOST}${port}${path}`;

const FOOD_CREW = "lanstage_session=demo-food-crew";
const MIN = 60_000;
// Sheet 03's day at 18:12, as minutes from now: [title, kind, start, end, location, more].
const DAY = [
  ["Doors open", "doors", -132, null, "Main entrance", {}],
  [
    "Tournament: group stage",
    "tournament",
    -72,
    48,
    "Main hall",
    { description: "Round 3 of 4" },
  ],
  [
    "Pizza order",
    "meal",
    -12,
    18,
    "Food table",
    { description: "2 orders open" },
  ],
  ["Dinner", "meal", 78, 138, "Food table", {}],
  [
    "Raffle",
    "ceremony",
    168,
    null,
    "Main stage",
    { links: { moment_id: "m-demo-raffle" } },
  ],
  ["Night pizza order", "meal", 288, 318, "Food table", {}],
];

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
const scrolledTo =
  (selector, ...texts) =>
  async (page) => {
    await says(...texts)(page);
    await page
      .locator(selector)
      .evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(300);
  };
const CENTER = says(
  "Control center",
  "Tournament: group stage",
  "Needs you",
  "7 of 8",
  "84 here",
);
const DESK_SAYS = says(
  "Crew desk",
  "is not called in yet",
  "Raffle",
  "Fire now",
);
// The delay sheet's path needs the Raffle's id, which the run of show gives once made; the desk's
// path its day (see deskPath).
const LISTED = [
  ["pvb-02-1280", "/admin/", DESK, SESSION, { ready: CENTER }],
  ["pvb-02-390", "/admin/", PHONE, SESSION, { ready: CENTER, touch: true }],
  [
    "pvb-02c-390",
    "/admin/",
    PHONE,
    SESSION,
    { ready: scrolledTo("#home-parts", "212"), touch: true, fullPage: false },
  ],
  ["pvb-03-1280", "raffle-day", DESK, FOOD_CREW, { ready: DESK_SAYS }],
  [
    "pvb-03-390",
    "raffle-day",
    PHONE,
    FOOD_CREW,
    { ready: DESK_SAYS, touch: true },
  ],
  [
    "pvb-03c-390",
    "raffle-delay",
    PHONE,
    FOOD_CREW,
    {
      ready: says("Delay Raffle", "New start", "+15 min"),
      touch: true,
      fullPage: false,
    },
  ],
];
const SHOTS = pickGroups(opts.groups).has("admin") ? LISTED : [];

if (opts["dry-run"]) {
  if (SHOTS.length === 0) process.exit(0);
  console.log(
    `dry run, would ${opts.check ? "check, writing no PNG of a page" : `screenshot into ${opts.out}/`}, after scripts/demo-screenshots-control.sql seeds the frames' screens, orders and people and this pass the run of show:`,
  );
  for (const [name, path, { width, height }, cookie] of SHOTS) {
    const shown =
      path === "raffle-delay"
        ? "/admin/desk?delay=<the Raffle>&minutes=15"
        : path === "raffle-day"
          ? "/admin/ (or /admin/desk?day=<the Raffle's day> late in the evening)"
          : path;
    const who = cookie === SESSION ? "the organiser" : "Food crew";
    console.log(`  ${name}.png  ${at(shown)}  (${width}×${height}, ${who})`);
  }
  process.exit(0);
}
if (SHOTS.length === 0) process.exit(0);

Object.assign(SCREEN, { host: base.hostname, port: Number(base.port || 80) });
const demo = event(DEMO_HOST);

/** Takes out the day's items earlier passes made (a session's item is the tournament's), then
 * makes sheet 03's; answers the made items' ids by title. */
async function makeDay() {
  const now = Date.now();
  const from = new Date(now - 12 * 60 * MIN).toISOString();
  const to = new Date(now + 12 * 60 * MIN).toISOString();
  const listed = expect(
    await demo.call("GET", `/api/agenda/items?from=${from}&to=${to}`),
    200,
    "the run of show",
  ).body.items;
  for (const item of listed.filter((i) => !i.managed_by)) {
    const gone = await demo.call(
      "DELETE",
      `/api/agenda/items/${item.id}?revision=${item.revision}`,
    );
    expect(gone, 204, `removing ${item.title}`);
  }
  const made = {};
  for (const [title, kind, start, end, location, more] of DAY) {
    const body = {
      title,
      kind,
      starts_at: new Date(now + start * MIN).toISOString(),
      ends_at: end === null ? null : new Date(now + end * MIN).toISOString(),
      location,
      visibility: "public",
      // Nothing of the pass may reach a phone or Discord.
      notify: [],
      reminder_leads_minutes: [],
      ...more,
    };
    const added = expect(
      await demo.call("POST", "/api/agenda/items", { body }),
      201,
      title,
    );
    made[title] = added.body;
  }
  return made;
}

/** The desk lists one local day. From about 21:10 in the event's zone the Raffle, 168 minutes on,
 * starts after midnight, so the desk opens on the Raffle's day (the demo event runs today and
 * tomorrow) instead of failing on a shot that cannot say "Raffle". */
async function deskPath(raffle) {
  const zone = expect(
    await demo.call("GET", "/api/tenants/current"),
    200,
    "the event",
  ).body.time_zone;
  // en-CA writes a date as YYYY-MM-DD, the desk's `day`.
  const dayOf = (at) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date(at));
  const day = dayOf(raffle.starts_at);
  return day === dayOf(Date.now()) ? "/admin/" : `/admin/desk?day=${day}`;
}

async function removeDay(made) {
  for (const item of Object.values(made)) {
    const now = await demo.call("GET", `/api/agenda/items/${item.id}`);
    if (now.status !== 200) continue;
    await demo.call(
      "DELETE",
      `/api/agenda/items/${item.id}?revision=${now.body.revision}`,
    );
  }
}

const { chromium } = await import("playwright-core");
mkdirSync(opts.out, { recursive: true });
const failures = [];
let count = 0;
const fail = (what) => {
  failures.push(what);
  console.log(`FAIL ${what}`);
};
const browser = await chromium.launch();
const shot = shooter({
  browser,
  at,
  out: opts.out,
  check: opts.check,
  fail,
  ok: (what) => {
    console.log(`ok   ${what}`);
    count++;
  },
});
let made = {};
try {
  made = await makeDay();
  const raffle = made.Raffle.id;
  const desk = await deskPath(made.Raffle);
  for (const [name, path, viewport, cookie, o] of SHOTS) {
    const shown =
      path === "raffle-delay"
        ? `/admin/desk?delay=${raffle}&minutes=15#desk-delay`
        : path === "raffle-day"
          ? desk
          : path;
    await shot(name, shown, viewport, cookie, o);
  }
} catch (err) {
  fail(`control: ${firstLine(err)}`);
} finally {
  await removeDay(made).catch((err) =>
    fail(`control: removing the day: ${firstLine(err)}`),
  );
  await browser.close();
}
if (failures.length) {
  console.log(`demo-screenshots-control: ${failures.length} failed`);
  process.exit(1);
}
console.log(`demo-screenshots-control: ${count} views in ${opts.out}/`);
