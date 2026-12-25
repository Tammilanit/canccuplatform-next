// The views scripts/demo-screenshots takes (#376), in one Chromium: every user-facing surface of
// the demo event, signed in with the CI session stub's cookie (deploy/compose.ci.yml), and the
// screens of every demo theme with their readability check (#191,
// modules/screen/test/stack/screens.mjs). A user-visible PR's reviewer holds them against the
// mockups (AGENTS.md, A package run). A page that does not answer its own status or whose API
// reads are refused, a screen that does not draw the event, or a screen whose text does not read
// from across a hall fails the run, so a screenshot of an error never passes for a real one. Runs
// in Caddy's network namespace (scripts/demo-screenshots says why).
// The lists live by group, next to what they need: demo-screenshots-pages.mjs (one URL each),
// -agenda.mjs, -theming.mjs, -moments.mjs, -announce.mjs, -stories.mjs, and the screens' and Screen studio's in
// modules/screen/test/stack/.
// This file picks the groups and keeps the order, which the shots depend on.
// Usage: node demo-screenshots.mjs [--dry-run] [--base BASE_URL] [--out DIR] [--groups LIST] [--check]
//          [--themes LIST] [--strips] [--book] [--shots LIST] [--part I/N]
//   --groups  only these screenshot groups (scripts/demo-screenshots-groups.mjs; default all): a
//             shard of CI's demo stack, or a module PR's surfaces (docs/ci.md#tiers).
//   --check   the merge queue's pass: every check, no PNG of a page.
//   The screens' choice (modules/screen/test/stack/screen-views.mjs `chosen`; docs/ci.md#tiers):
//   every view at 1920×1080 in every theme, without the frame strips, unless
//   --themes  only these demo themes (a comma list; the layout guard's and the fit sweep's too),
//   --strips  with the frame strips,
//   --book    the screenshot book: portrait 1080×1920 and one 4K shot per layout too, and the
//             pages' screens at 4K and in portrait (BOOK_ONLY),
//   --shots   only the views that take these screen shots (a comma list of names: a package's
//             affected views, or the local per-shot run, scripts/shots-local.sh),
//   --part    the I-th of N cuts of the rest (a screens shard), and of the layout guard's themes.
//   Every other group runs whole.
import { mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  DEMO_HOST,
  SCREEN,
  SESSION,
  event,
  expect,
} from "../modules/screen/test/stack/client.mjs";
import { guestReads, publishTheme, saveZone, seedScreens } from "../modules/screen/test/stack/fixture.mjs";
import {
  THEMES,
  screenShots,
} from "../modules/screen/test/stack/screens.mjs";
import {
  attemptOf,
  chosen,
  guardThemes,
} from "../modules/screen/test/stack/screen-views.mjs";
import {
  PLAYLIST_PAGES,
  LAYOUT_PAGES,
  SCHEDULE_PAGES,
  STUDIO_PAGES,
  FROZEN_PAGES,
  studioShots,
} from "../modules/screen/test/stack/studio-shots.mjs";
import { PAIRED_PAGES } from "../modules/screen/test/stack/paired-shots.mjs";
import { holdStoriesOff, storiesHeld } from "../modules/screen/test/stack/stories.mjs";
import { PREVIEW_PAGES } from "../modules/screen/test/stack/preview-shots.mjs";
import { EDITOR_PAGES } from "../modules/screen/test/stack/editor-shots.mjs";
import {
  CANCELLED,
  DAY_VIEW,
  ITEM_PAGES,
  agendaListed,
  dayShots,
  itemShots,
  removeMade,
} from "./demo-screenshots-agenda.mjs";
import { GROUPS, groupOf, pickGroups } from "./demo-screenshots-groups.mjs";
import {
  MOMENTS_PAGES,
  momentsListed,
  momentsShots,
} from "./demo-screenshots-moments.mjs";
import {
  ANNOUNCE_PAGES,
  URGENT_PAGES,
  announceListed,
  announceShots,
} from "./demo-screenshots-announce.mjs";
import { PHOTO_PAGES, SEQUENCES, storiesListed } from "./demo-screenshots-stories-pages.mjs";
import { storiesShots } from "./demo-screenshots-stories.mjs";
import { gridsListed, gridsShots } from "./demo-screenshots-grids.mjs";
import { pizzaListed, pizzaShots } from "./demo-screenshots-pizza.mjs";
import { tournamentListed, tournamentShots } from "./demo-screenshots-tournament.mjs";
import { notifyListed, notifyShots } from "./demo-screenshots-alerts.mjs";
import { DEVICE_PAGES, devicesShots } from "../modules/screen/test/stack/devices-shots.mjs";
import {
  AGENDA_DOWN,
  CHECK_IN,
  OTHERS,
  PAGES,
  SETTINGS_STATES,
  TROUBLE,
  pageShots,
  pagesListed,
  troubleListed,
} from "./demo-screenshots-pages.mjs";
// prettier-ignore
import { bookOnly, cookieOn, firstLine, sequencer, shooter } from "./demo-screenshots-shot.mjs";
import { guardListed, guardRun } from "../modules/screen/test/stack/guard.mjs";
import {
  DRAFT,
  LIGHT,
  PLATES,
  STUDIO,
  brandKitShots,
  draftShots,
  themingListed,
} from "./demo-screenshots-theming.mjs";
import { PRESET_LOOKS, presetsListed } from "./demo-screenshots-presets.mjs";
import { LOOK_SHOTS, lookShots, looksListed } from "./demo-screenshots-looks.mjs";
import { shellLookShots, shellLooksListed } from "./demo-screenshots-shell-looks.mjs";
import { CHIP_SHOTS, STILL_SHOTS, chipsListed } from "./demo-screenshots-chips.mjs";

const { values: opts } = parseArgs({
  options: {
    "dry-run": { type: "boolean", default: false },
    base: { type: "string", default: "http://127.0.0.1" },
    out: { type: "string", default: "screenshots" },
    trouble: { type: "boolean", default: false },
    "agenda-down": { type: "boolean", default: false },
    groups: { type: "string", default: GROUPS.join(",") },
    check: { type: "boolean", default: false },
    themes: { type: "string" },
    strips: { type: "boolean", default: false },
    book: { type: "boolean", default: false },
    shots: { type: "string" },
    part: { type: "string" },
  },
});
const list = (value) => value?.split(",").filter(Boolean);
const part = opts.part && /^(\d+)\/(\d+)$/.exec(opts.part)?.slice(1).map(Number);
if (opts.part && !part) {
  console.error(`demo-screenshots: --part ${opts.part}: want I/N`);
  process.exit(2);
}
// The screen shots this run takes, and the views that take them (screen-views.mjs `attemptOf`).
const screenNames = chosen({
  themes: list(opts.themes),
  strips: opts.strips,
  book: opts.book,
  shots: list(opts.shots),
  part,
});
const attempts = new Set(screenNames.map(attemptOf));
const wanted = pickGroups(opts.groups);
const want = (group) => wanted.has(group);
const base = new URL(opts.base);
const port = base.port ? `:${base.port}` : "";
// Chromium resolves `*.localhost` to the loopback itself, so the event's hostname reaches Caddy.
const at = (path) => `http://${DEMO_HOST}${port}${path}`;

// Only the groups this run takes (--groups): a shard, or a module PR's surfaces.
const only = (list, group) =>
  list.splice(0, list.length, ...list.filter((entry) => want(group(entry))));
// The Health shots are admin's; the other pages' shots, their own module's.
only(TROUBLE, ([, path]) => groupOf(path));
only(AGENDA_DOWN, ([, path]) => groupOf(path));
only(PAGES, ([, path]) => groupOf(path === CHECK_IN ? "/notify/" : path));
only(SETTINGS_STATES, () => "admin");
only(OTHERS, ([, path]) => groupOf(path));
for (const list of [STUDIO, DRAFT, LIGHT, PLATES, PRESET_LOOKS, LOOK_SHOTS, CHIP_SHOTS, STILL_SHOTS])
  only(list, () => "theming");
for (const list of [DAY_VIEW, ITEM_PAGES, CANCELLED])
  only(list, () => "agenda");
// The pages' screens at 4K and in portrait are the book's (#835), as the screens' own sizes are.
const BOOK_ONLY = [MOMENTS_PAGES, ANNOUNCE_PAGES, URGENT_PAGES, PHOTO_PAGES, SEQUENCES, LOOK_SHOTS];
if (!opts.book)
  for (const entries of BOOK_ONLY)
    entries.splice(
      0,
      entries.length,
      // The Dashboard look's 2K and 4K zone shots stay in the tier (#918's Done when).
      ...entries.filter(([, , size, o]) => !bookOnly(size) || o?.layout === "dashboard"),
    );
// The Screen studio's lists are studio-shots.mjs's own, and taken all or none.
const studio = (list) => (want("screen-studio") ? list : []);

if (opts["dry-run"]) {
  const would = opts.check
    ? "check, writing no PNG of a page"
    : `screenshot into ${opts.out}/`;
  const lines = [
    `dry run, would ${would}:`,
    ...troubleListed(at),
    ...pagesListed(at),
    ...themingListed(at),
    ...presetsListed(at),
    ...looksListed(at),
    ...shellLooksListed(at, want),
    ...chipsListed(at),
    ...agendaListed(at),
    ...(want("moments")
      ? [
          ...momentsListed(at),
          ...announceListed(at),
          ...storiesListed(at),
          ...gridsListed(at),
        ]
      : []),
    ...(want("pizza") ? pizzaListed(at) : []), ...(want("tournament") ? tournamentListed(at) : []), ...(want("notify") ? notifyListed(at) : []), // prettier-ignore
    ...(want("guard") ? guardListed(guardThemes(part, list(opts.themes))) : []), ...(want("fit") ? guardListed(guardThemes(null, list(opts.themes)), true) : []), // prettier-ignore
  ];
  for (const name of want("screens") ? screenNames : []) {
    lines.push(`  ${name}.png  ${at("/screen/")}  (a paired screen)`);
  }
  const studioLists = [
    [STUDIO_PAGES, "while two screens play"],
    [PAIRED_PAGES, "a screen just paired, and a wrong code"],
    [PREVIEW_PAGES, "while a preview on a screen runs"],
    [FROZEN_PAGES, "while frozen"],
    [PLAYLIST_PAGES, "with a playlist and its push"],
    [LAYOUT_PAGES, "the box editor, unsaved"],
    [EDITOR_PAGES, "the editors' refusals, focus and a missing layout"],
    [SCHEDULE_PAGES, "on windows made for it"],
    [DEVICE_PAGES, "on screens paired for it"],
  ];
  for (const [list, how] of studioLists)
    for (const [name, path, { width, height }] of studio(list))
      lines.push(`  ${name}.png  ${at(path)}  (${width}×${height}, ${how})`);
  console.log(lines.join("\n"));
  process.exit(0);
}

// client.mjs calls screen in its own namespace; here every call goes through Caddy, which routes
// each module's API by its path prefix, and the screen's calls then come from the loopback too.
Object.assign(SCREEN, { host: base.hostname, port: Number(base.port || 80) });
const demo = event(DEMO_HOST);
const { chromium } = await import("playwright-core");
mkdirSync(opts.out, { recursive: true });

const failures = [];
const fail = (what) => {
  failures.push(what);
  console.log(`FAIL ${what}`);
};
let count = 0;
const ok = (what) => {
  console.log(`ok   ${what}`);
  count++;
};

const browser = await chromium.launch();
const shot = shooter({
  browser,
  at,
  out: opts.out,
  check: opts.check,
  book: opts.book,
  fail,
  ok,
});
const sequence = sequencer({
  browser,
  at,
  out: opts.out,
  check: opts.check,
  book: opts.book,
  fail,
  ok,
});
const run = { demo, at, shot, sequence, fail };
let releaseStories = async () => undefined;

if (opts.trouble || opts["agenda-down"]) {
  for (const [name, path, viewport, how] of opts.trouble
    ? TROUBLE
    : AGENDA_DOWN) {
    await shot(name, path, viewport, how.cookie ?? SESSION, how);
  }
  await browser.close();
  if (failures.length) process.exit(1);
  console.log(`demo-screenshots: ${count} views in ${opts.out}/`);
  process.exit(0);
}

try {
  // The groups draw the main zone on the Pulse they were made against, not living (#1496).
  await saveZone(demo, "main", { layout_id: "pulse" }).catch((err) => fail(`the main zone on the Pulse: ${firstLine(err)}`)); // prettier-ignore
  await pageShots({ ...run, admin: want("admin") });
  if (want("agenda")) await itemShots(run);
  // Gone before the fixture: it finds its run of show by title and would take these.
  await removeMade(demo, fail);

  // The fixture's run of show, ticker and zones, which the day view and the studios draw (the
  // screens seed it themselves).
  if (
    want("agenda") ||
    want("theming") ||
    want("screen-studio") ||
    want("moments")
  ) {
    try {
      await seedScreens(demo);
      await dayShots(run);
    } catch (err) {
      fail(`the run of show's day: ${firstLine(err)}`);
    }
  }

  // A guest who never checked in reads every public page; the screens play without it too.
  try {
    await guestReads(demo);
  } catch (err) {
    fail(`guest: ${firstLine(err)}`);
  }
  if (storiesHeld(want)) releaseStories = await holdStoriesOff(demo, fail).catch((err) => (fail(`stories off: ${firstLine(err)}`), releaseStories)); // prettier-ignore
  if (want("screens")) {
    try {
      await screenShots({
        browser,
        demo,
        at,
        out: opts.out,
        cookieOn,
        fail,
        ok,
        only: attempts,
      });
    } catch (err) {
      fail(`screens: ${firstLine(err)}`);
    }
  } else if (want("theming") || want("screen-studio")) {
    // Without the screens, the themes they publish in their order: the studios' look and history.
    try {
      for (const theme of THEMES) await publishTheme(demo, theme);
    } catch (err) {
      fail(`the screens' themes: ${firstLine(err)}`);
    }
  }
  // Each theme's layout (its `--part` share, #1093), then the fit sweep (#1007, #1088).
  if (want("guard")) await guardRun({ browser, demo, at, cookieOn, fail, ok, themes: guardThemes(part, list(opts.themes)) }).catch((err) => fail(`guard: ${firstLine(err)}`)); // prettier-ignore
  if (want("fit")) await guardRun({ browser, demo, at, cookieOn, fail, ok, themes: guardThemes(null, list(opts.themes)), sweep: true }).catch((err) => fail(`fit: ${firstLine(err)}`)); // prettier-ignore
  await brandKitShots(run);
  if (want("theming")) {
    // After the screens, so the zone plays the fixture's run of show.
    try {
      await draftShots(run);
    } catch (err) {
      fail(`studio draft: ${firstLine(err)}`);
    }
    // The main zone in three looks beside the Studio's preview of each (#900).
    try {
      await lookShots({ ...run, out: opts.check ? null : opts.out });
    } catch (err) {
      fail(`the looks: ${firstLine(err)}`);
    }
  }
  if (want("screen-studio")) {
    // The Screen studio, on the screens' fixture and the theme last published above: THEMES'
    // last after the screens, the themes loop or the fit sweep, but after the guard alone with
    // `--part` its share's last, a middle theme for 1/2, so the studio's look follows the cut.
    try {
      await studioShots({
        browser,
        demo,
        at,
        cookieOn,
        // A screen's own view (the preview's mark) is shot with its device cookie.
        shot: (name, path, viewport, o) =>
          shot(name, path, viewport, o?.cookie ?? SESSION, o),
      });
    } catch (err) {
      fail(`studio: ${firstLine(err)}`);
    }
    await devicesShots(run);
  }
  await releaseStories();
  if (want("moments")) {
    // Studio → Moments, on the fixture's zones; it ends every moment it starts.
    await momentsShots(run);
    // Run the event → Announcements (#115), after them: it hides the entrance's rail a while.
    await announceShots(run);
    await storiesShots(run);
    await gridsShots(run);
  }
  // The Food pages (step 5), on an order they take from open to done.
  if (want("pizza")) await pizzaShots(run);
  if (want("tournament")) await tournamentShots(run);
  if (want("notify")) await notifyShots({ ...run, browser });
  // The organiser pages in each look (#1600), last: the orders and the run of show are there.
  await shellLookShots({ ...run, want });
} finally {
  await releaseStories();
  await browser.close();
  await removeMade(demo, fail);
  // The pairing frame leaves an open code of the 3 the loopback may hold (contracts/screen.md,
  // Pairing); the screens revoke their own devices.
  try {
    expect(
      await demo.call("DELETE", "/api/screen/pairing"),
      204,
      "clearing open pairing codes",
    );
  } catch (err) {
    fail(`cleanup: ${firstLine(err)}`);
  }
}

if (failures.length) {
  console.log(`demo-screenshots: ${failures.length} failed`);
  process.exit(1);
}
console.log(`demo-screenshots: ${count} views in ${opts.out}/`);
