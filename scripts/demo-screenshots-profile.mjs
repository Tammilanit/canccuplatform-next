// The Event profile beside the admin control room brief's sheet 09 (#748, #1520, U8 A), at 1440
// and 390 px: the question before a load that replaces several parts (another event's time zone,
// two parts' settings and its look) and before starting from the demo (C), the page with two
// copies saved before a load, and the page with its three actions and the History after a start
// from the demo (A and B). The questions are only checks, which change nothing; the copies come
// from loading today's own profile and the History's start from the demo event's, which the stack
// seeded, so the setup stays as it was. scripts/demo-screenshots-pages.mjs shoots these with its
// other pages.
import { readFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import { PHONE, WIDE } from "./demo-screenshots-shot.mjs";

const LOGO = new URL("../events/demo/assets/logo.svg", import.meta.url);
// Not the demo event's: its own zone, Screens' and Food's settings, colours and logo.
const PROFILE = `schema_version: 1
name: Last event
modules: [screen, pizza, admin]
settings:
  admin:
    timezone: America/New_York
  screen:
    offline_after_seconds: 90
    rotation_seconds: 20
  pizza:
    ordering_open: true
    settle_to_payer: false
theme:
  colors:
    primary: "#ff7a59"
    accent: "#ffd36d"
logos:
  main: assets/logo.svg
`;
// 1 Jan 2026 in the zip's DOS date: a valid date, which some readers check.
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

/** A zip of `files` (name → Buffer), stored uncompressed: as Upload takes a downloaded profile. */
export function storedZip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const path = Buffer.from(name);
    const crc = crc32(data) >>> 0;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(DOS_DATE, 12);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(path.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(DOS_DATE, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(path.length, 28);
    entry.writeUInt32LE(offset, 42);
    local.push(head, path, data);
    central.push(entry, path);
    offset += head.length + path.length + data.length;
  }
  const size = central.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

const REPLACES = (page) => page.getByText("It replaces these parts of the setup:");

/** Upload's page, `zip` chosen and checked: the question, with nothing loaded yet. `shown` is
 * what it waits for: today's own profile replaces nothing, so its question lacks the list. */
async function asked(page, zip, shown = REPLACES) {
  await page.setInputFiles("#lanstage-field-profile", {
    name: "profile.zip",
    mimeType: "application/zip",
    buffer: zip,
  });
  await page.locator("button", { hasText: "Check the file" }).click();
  await shown(page).waitFor({ timeout: 15000 });
}

const anotherEvent = (page) => {
  // Other bytes than the demo's logo, so the look's row names the logo too.
  const logo = Buffer.concat([readFileSync(LOGO), Buffer.from("<!-- Last event -->\n")]);
  const files = { "profile.yaml": Buffer.from(PROFILE), "assets/logo.svg": logo };
  return asked(page, storedZip(files));
};

const COPIES = "#lanstage-copies + .lanstage-card .lanstage-list__row";

/** Today's profile zip, fetched by the page itself: `page.request` resolves the event's host name
 * through Node, which can't always resolve `demo.localhost`, while the browser maps it. */
async function todaysProfile(page) {
  const today = await page.evaluate(async () => {
    const answer = await fetch("/api/admin/profile");
    if (!answer.ok) return { status: answer.status };
    const bytes = new Uint8Array(await answer.arrayBuffer());
    let text = "";
    for (let at = 0; at < bytes.length; at += 0x8000)
      text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return { status: answer.status, base64: btoa(text) };
  });
  if (today.base64 === undefined) throw new Error(`the profile's download answered ${today.status}`);
  return Buffer.from(today.base64, "base64");
}

/** Loads today's own profile until the page lists two copies saved before a load. */
const twoCopies = async (page) => {
  for (let n = 0; n < 2 && (await page.locator(COPIES).count()) < 2; n += 1) {
    const today = await todaysProfile(page);
    await page.goto(new URL("/admin/profile/upload", page.url()).href);
    await asked(page, today, (p) => p.locator("#lanstage-ask"));
    await page.getByRole("button", { name: "Load and replace" }).click();
    await page.waitForURL(/\/admin\/profile\?message=/);
  }
  if ((await page.locator(COPIES).count()) < 2)
    throw new Error("the page lists fewer than two copies");
};

/** The event's settings, fetched by the page for the same reason as `todaysProfile`. */
async function theEvent(page) {
  const event = await page.evaluate(async () => {
    const answer = await fetch("/api/tenants/current");
    return { status: answer.status, body: answer.ok ? await answer.json() : undefined };
  });
  if (event.body === undefined) throw new Error(`the event's settings answered ${event.status}`);
  return event.body;
}

/** Starts from the demo once, so the History has a line of each kind the stack can make. */
const fromTheDemo = async (page) => {
  const started = page.locator("#lanstage-history ~ * td", { hasText: "Started from the demo" });
  if ((await started.count()) > 0) return;
  const zone = (await theEvent(page)).time_zone;
  await page.goto(new URL("/admin/profile/demo", page.url()).href);
  await page.getByRole("button", { name: "Load and replace" }).click();
  await page.waitForURL(/\/admin\/profile\?message=Started/);
  if ((await started.count()) === 0) throw new Error("the History has no start from the demo");
  // The demo's own zone came with it: the event's goes back, as the same person set it, so the
  // groups that follow keep the day the CI stack picked (demo-screenshots-zone.mjs).
  const { revision } = await theEvent(page);
  const status = await page.evaluate(
    async (body) =>
      (
        await fetch("/api/tenants/current", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        })
      ).status,
    { time_zone: zone, revision },
  );
  if (status >= 300) throw new Error(`the event's zone ${zone} back: HTTP ${status}`);
};

export const PROFILE_SHOTS = [
  ["profile-demo-ask-wide", "/admin/profile/demo", WIDE, {}],
  ["profile-demo-ask-phone", "/admin/profile/demo", PHONE, {}],
  ["profile-replace-ask-wide", "/admin/profile/upload", WIDE, { ready: anotherEvent }],
  ["profile-replace-ask-phone", "/admin/profile/upload", PHONE, { ready: anotherEvent }],
  ["profile-copies-wide", "/admin/profile", WIDE, { ready: twoCopies }],
  ["profile-copies-phone", "/admin/profile", PHONE, { ready: twoCopies }],
  ["profile-history-wide", "/admin/profile", WIDE, { ready: fromTheDemo }],
  ["profile-history-phone", "/admin/profile", PHONE, { ready: fromTheDemo }],
];
