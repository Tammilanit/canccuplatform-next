// Schedule and Now (group `notify`; #1556 and #1557, the App track's drawings sched-390, item-390,
// sched-1280, now-390, guest-390 and now-1280) for scripts/demo-screenshots.mjs: items made for the
// run beside the fixture's run of show (one that is over, one running now, one moved by 15 minutes,
// one cancelled, two still ahead), two of them followed by the CI session; then the list and the
// moved item's page for a member and the list for a guest, and Now for a member, for a guest and
// with More's sheet open, at phone and desk width, in the default look and in Synthwave, the
// drawings' theme. Now opens on the main hall, as its screens' code leads there, with the crew's
// message, an open order and a hot game seeded beside it (demo-screenshots-now-seed.mjs). The first visit of a guest is weighed too, of each page: at most 150 KB over
// the wire, and the second at most 20 KB (O1). The app on the phone (#1559, drawings ios-390 and
// more-390; its words #1582): Add a shortcut, with the iPhone's steps too, More's sheet with Add a
// shortcut, the offer on Now (on a PC: to your desktop), and Privacy with alerts off and on in this
// browser (#1708). Then Now, Schedule, the shortcut and Privacy in Finnish, and Language (#1601).
import { SESSION, expect } from "../modules/screen/test/stack/client.mjs";
import { FINNISH, asFinnishEvent } from "./demo-screenshots-finnish-event.mjs";
import { seedNow } from "./demo-screenshots-now-seed.mjs";
import { ALERTS_ON, alertsOff, alertsOn } from "./demo-screenshots-privacy.mjs";
import { DESK, PHONE, firstLine } from "./demo-screenshots-shot.mjs";

/** O1 of the App track's plan: the first visit of a hub page, everything it loads, compressed. */
export const FIRST_VISIT_MAX = 150 * 1024;
/** O1 again: the same page opened again in the same browser. */
export const SECOND_VISIT_MAX = 20 * 1024;
const MOVED = "<the moved item>";
export const LOOKS = [
  ["", null],
  ["-synthwave", ["synthwave", "sunset"]],
];
/** Now as the main hall's screen code opens it. */
const NOW = "/?zone=main";
/** What the seed adds to Now, for a member and a guest alike. */
const SEEDED = ['data-box="message"', 'data-box="pizza"', 'data-box="hot"', "On the big screen"];
/** [name, path, viewport, cookie, the words the page must show]; a phone shot gets its desk twin. */
const LISTED = [
  ["schedule-phone", "/notify/schedule", PHONE, SESSION, ["+15 min", 'aria-pressed="true"']],
  ["schedule-item-phone", `/notify/schedule/${MOVED}`, PHONE, SESSION, ["Following"]],
  ["schedule-guest-phone", "/notify/schedule", PHONE, null, ["/admin/sign-in?next="]],
  // Now (#1557): what runs now and the moved semis next; For you holds the followed items and
  // the session's pizza; then the crew's message, the order, the hot game and the big screen.
  ["now-phone", NOW, PHONE, SESSION, ['data-box="now"', "+15 min", 'data-box="for-you"', "Your pizza", ...SEEDED]], // prettier-ignore
  ["now-guest-phone", NOW, PHONE, null, ['data-box="next"', "Dinner", ...SEEDED]],
  ["now-more-phone", NOW, PHONE, SESSION, ["lanstage-hubmore__state", "Crew only", "Order open", 'data-hub="app"', "Add a shortcut"]],
  // The offer of the shortcut (#1559, #1582) on a second visit where the browser can install,
  // which the shots' headless browser never says (offerShown): its desk twin is the offer on a PC.
  ["now-offer-phone", NOW, PHONE, null, ["data-app-offer"]],
  // The app on the phone (#1559): the steps an iPhone that asks for alerts gets (ios-390), asked
  // for by name, as the shot's browser is no iPhone; and Privacy's part for this browser.
  ["app-phone", "/notify/app?for=alerts&on=iphone", PHONE, null, ["Alerts on an iPhone", "Tap Turn on alerts"]],
  ["app-shortcut-phone", "/notify/app", PHONE, null, ["Add a shortcut", "This is a web page, not an app from a store."]],
  // Privacy (#1708, drawings priv-390 and priv-1280): alerts off in this browser, and on.
  ["privacy-phone", "/notify/privacy", PHONE, null, ["What the event keeps about you, and for how long.", "What this browser has given us"]], // prettier-ignore
  ["privacy-on-phone", "/notify/privacy", PHONE, null, ["Alerts are on here.", "Delete it all"]],
];
/** The same pages in Finnish (#1601; drawings hubfi-390 and lang-390 of the step 14 brief), as a
 * visitor who chose it under More (its cookie), on the demo event made Finnish (#1604), and
 * Language itself in both languages. */
const FI = "lanstage_lang=fi";
const MINE_FI = `${SESSION}; ${FI}`;
LISTED.push(
  ["now-fi-phone", NOW, PHONE, MINE_FI, ['<html lang="fi">', "Sinulle", "Seuraavaksi", "<span>Lisää</span>", "Illallinen", "Palkintoarvonta lavalla", "Pääsali"]], // prettier-ignore
  ["now-guest-fi-phone", NOW, PHONE, FI, ['<html lang="fi">', "Seuraavaksi", "Pizzatilaus on auki"]], // prettier-ignore
  ["schedule-fi-phone", "/notify/schedule", PHONE, MINE_FI, ['<html lang="fi">', "Seuratut", "+15 min", "Demo Game Cup, välierät", "Ruokailu"]], // prettier-ignore
  ["schedule-item-fi-phone", `/notify/schedule/${MOVED}`, PHONE, MINE_FI, ["Seuraat", "piti olla"]], // prettier-ignore
  ["app-shortcut-fi-phone", "/notify/app", PHONE, FI, ['<html lang="fi">', "Lisää pikakuvake"]],
  ["privacy-fi-phone", "/notify/privacy", PHONE, FI, ["Tietosuoja", "Mitä tapahtuma säilyttää sinusta ja kuinka kauan.", "Mitä tämä selain on antanut meille"]], // prettier-ignore
  ["privacy-on-fi-phone", "/notify/privacy", PHONE, FI, ["Ilmoitukset ovat päällä.", "Poista kaikki"]], // prettier-ignore
  ["language-fi-phone", "/notify/language", PHONE, FI, ['<html lang="fi">', "Seuraa tapahtumaa", 'value="fi" checked']], // prettier-ignore
  ["language-phone", "/notify/language", PHONE, SESSION, ["Follow the event", 'value="follow" checked']], // prettier-ignore
);
/** The pages a guest's first visit is weighed on. */
const WEIGHED = ["/notify/schedule", "/"];
export const SHOTS = LOOKS.flatMap(([look, preset]) =>
  LISTED.flatMap((s) => [s, [s[0].replace(/-phone$/, ""), s[1], DESK, ...s.slice(3)]]).map(
    ([name, ...rest]) => [name.replace(/^(schedule|now|app|privacy|language)/, `$1${look}`), ...rest, preset], // prettier-ignore
  ),
);

export function scheduleListed(at) {
  const lines = SHOTS.map(
    ([name, path, { width, height }]) => `  ${name}.png  ${at(path)}  (${width}×${height})`,
  );
  for (const path of WEIGHED)
    lines.push(`  (no PNG)  ${at(path)}  a guest's first visit, at most ${FIRST_VISIT_MAX} bytes, the second ${SECOND_VISIT_MAX}`); // prettier-ignore
  return lines;
}

/** Now as app.js offers the shortcut, by its own rules: a second visit (a new browser session,
 * so counted again), the alerts card put off for today ("Not now", alerts.js), and the browser's
 * install prompt, which only a browser that can install fires. The offer must be seen, not only
 * be in the page: the words for the other width are in it too, hidden. */
async function offerShown(page, phone) {
  await page.evaluate(() => {
    sessionStorage.removeItem("lanstage-visit");
    localStorage.setItem("lanstage-alerts-later", new Date().toISOString().slice(0, 10));
  });
  await page.reload();
  await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => undefined);
  await page.evaluate(() => {
    const asked = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(asked, { prompt: async () => undefined, userChoice: Promise.resolve({ outcome: "dismissed" }) }); // prettier-ignore
    window.dispatchEvent(asked);
  });
  const offer = page.locator("[data-app-offer]");
  await offer.waitFor({ state: "visible", timeout: 5000 });
  const seen = await offer.innerText();
  const title = `Add Demo Event to your ${phone ? "home screen" : "desktop"}`;
  for (const w of [title, "Add", "Not now"]) if (!seen.includes(w)) throw new Error(`the offer does not show ${w}: ${seen}`); // prettier-ignore
  const other = phone ? "desktop" : "home screen";
  if (seen.includes(other)) throw new Error(`the offer shows "${other}" too: ${seen}`);
}

const time = (m) => new Date(Date.now() + m * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");

/**
 * The run's items, [title, kind, start in minutes from now, minutes long, more]: one over, one
 * running, the semis that moves by MOVED_BY, the walk that is cancelled, the final, and one more
 * ahead. All on the event's day (scripts/demo-event-clock.test.mjs).
 */
export const ITEMS = [
  ["Board games corner", "activity", -150, 60, { location: "Lounge" }],
  ["Dinner", "meal", -30, 120, { location: "Café" }],
  ["Demo Game Cup, semis", "tournament", 90, 60, { location: "Stage", description: "Best of three. Watch it at the stage or on the main hall screen." }], // prettier-ignore
  // Cancelled, so the Finnish event cannot edit it: its Finnish twin stands in for the Finnish shots.
  ["Cosplay", "activity", 105, 30, {}],
  ["Demo Game Cup, final", "tournament", 180, 60, { location: "Stage" }],
  ["Movie night", "activity", 240, 120, { location: "Lounge" }],
];
export const MOVED_BY = 15;

/** The run's items; each is removed after the shots. */
async function makeItems(demo, made) {
  for (const [title, kind, from, minutes, extra] of ITEMS) {
    const body = { title, kind, starts_at: time(from), ends_at: time(from + minutes), visibility: "public", ...extra }; // prettier-ignore
    made.push(expect(await demo.call("POST", "/api/agenda/items", { body }), 201, `adding ${title}`).body); // prettier-ignore
  }
  const [, , moved, walk, final] = made;
  // Quietly, so the run tells no phone and no Discord channel of it.
  const delay = { revision: moved.revision, minutes: MOVED_BY, following: false, announce: false };
  const delayed = await demo.call("POST", `/api/agenda/items/${moved.id}/delay`, { body: delay });
  const movedNow = expect(delayed, 200, "moving the semis").body.items[0];
  Object.assign(moved, { revision: movedNow.revision, starts_at: movedNow.starts_at });
  const cancel = await demo.call("POST", `/api/agenda/items/${walk.id}/cancel`, { body: { revision: walk.revision } }); // prettier-ignore
  walk.revision = expect(cancel, 200, "cancelling the walk").body.revision;
  for (const item of [moved, final]) {
    const path = `/api/notify/me/follows/schedule/${item.id}`;
    const r = await demo.call("PUT", path);
    if (r.status !== 201 && r.status !== 200) throw new Error(`following ${item.title}: HTTP ${r.status}`);
  }
  return moved;
}

/**
 * The cancelled item as `title` (#1604): cancelling is final, so the one there is removed and
 * `title` is added and cancelled in its place, at the same times; `walk` then names the new one,
 * which the run removes at its end.
 */
async function cancelledAs(demo, walk, title) {
  const { revision } = expect(await demo.call("GET", `/api/agenda/items/${walk.id}`), 200, "the cancelled item").body; // prettier-ignore
  expect(await demo.call("DELETE", `/api/agenda/items/${walk.id}?revision=${revision}`), 204, `removing ${walk.title}`); // prettier-ignore
  const body = { title, kind: walk.kind, starts_at: walk.starts_at, ends_at: walk.ends_at, visibility: "public" }; // prettier-ignore
  const added = expect(await demo.call("POST", "/api/agenda/items", { body }), 201, `adding ${title}`).body; // prettier-ignore
  const cancel = await demo.call("POST", `/api/agenda/items/${added.id}/cancel`, { body: { revision: added.revision } }); // prettier-ignore
  Object.assign(walk, added, { revision: expect(cancel, 200, `cancelling ${title}`).body.revision });
}

/** `fn` with the cancelled item in Finnish, put back in English after, also when `fn` throws. */
async function withFinnishWalk(demo, walk, fn) {
  if (walk === undefined) return fn();
  const english = walk.title;
  await cancelledAs(demo, walk, FINNISH.get(english) ?? english);
  try {
    return await fn();
  } finally {
    await cancelledAs(demo, walk, english);
  }
}

/** The list shows one local day. From about 22:15 in the event's zone the semis, 105 minutes on,
 * start after midnight, so the list asks for their day instead of failing on "+15 min". */
async function listQuery(demo, moved) {
  const zone = expect(await demo.call("GET", "/api/tenants/current"), 200, "the event").body.time_zone;
  // en-CA writes a date as YYYY-MM-DD, the list's `day`.
  const dayOf = (at) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date(at));
  const day = dayOf(moved.starts_at);
  return day === dayOf(Date.now()) ? "" : `?day=${day}`;
}

/**
 * D6 A: shown again, the page reads itself again, and every read of an unchanged schedule is a
 * 304, the first after the load too: the page carries its answer's ETag, and the first read sends
 * it. Then the page is as it was. Now's "On the big screen" line follows the screen's turns
 * (now_views.screen_line), so on Now (`turns`) a turn between two reads may make one a 200; the
 * reads then go on until two in a row are 304s.
 */
export async function readsAgain(page, turns = false) {
  const path = new URL(page.url()).pathname;
  const drawn = await page.locator("main[data-etag]").first().getAttribute("data-etag");
  const reads = [];
  const settled = () => reads.length >= 2 && reads.slice(-2).every((r) => r.status === 304);
  while (!settled() && reads.length < (turns ? 4 : 2)) {
    const answer = page.waitForResponse((r) => new URL(r.url()).pathname === path && r.request().method() === "GET", { timeout: 5000 }); // prettier-ignore
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const res = await answer;
    reads.push({ status: res.status(), sent: res.request().headers()["if-none-match"] });
  }
  const said = reads.map((r) => r.status).join(", then ");
  if (reads[0].sent !== drawn) throw new Error(`read again: sent ${reads[0].sent}, not the page's tag ${drawn}`); // prettier-ignore
  if (!settled() || reads.some((r) => r.status !== 304 && r.status !== 200) || reads.filter((r) => r.status === 200).length > 1) // prettier-ignore
    throw new Error(`read again: answered ${said}, not 304${turns ? " after at most one turn" : ""}`);
}

/** Publishes the draft; answers the new current revision. */
async function publish(demo, version, what) {
  const published = await demo.call("POST", "/api/theming/draft/publish", { body: { draft_version: version } }); // prettier-ignore
  expect(published, 201, `publishing ${what}`);
  return expect(await demo.call("GET", "/api/theming/current"), 200, "the theme").body;
}

/**
 * Publishes a look, or nothing for the event's own; returns how to put the event's back. An event
 * with no published theme (revision 0, as a fresh stack's) has no revision to restore: its look
 * is published first, from the current one, so the run ends in the look it started in.
 */
export async function wear(demo, preset) {
  if (preset === null) return async () => undefined;
  let current = expect(await demo.call("GET", "/api/theming/current"), 200, "the theme").body;
  let draft = await demo.call("GET", "/api/theming/draft");
  if (current.revision === 0 && draft.status !== 200) {
    const made = expect(await demo.call("POST", "/api/theming/draft", { body: { from: "current" } }), 201, "a draft of the event's look"); // prettier-ignore
    current = await publish(demo, made.body.draft_version, "the event's look");
    draft = await demo.call("GET", "/api/theming/draft");
  }
  const body = { preset: preset[0], scheme: preset[1] };
  if (draft.status === 200) body.draft_version = draft.body.draft_version;
  const put = expect(await demo.call("PUT", "/api/theming/draft/preset", { body }), 200, "the look as the draft"); // prettier-ignore
  await publish(demo, put.body.draft_version, preset.join(" · "));
  return async () => {
    const now = expect(await demo.call("GET", "/api/theming/current"), 200, "the theme").body;
    if (now.revision === current.revision) return;
    const back = await demo.call("POST", `/api/theming/revisions/${current.revision}/restore`, { body: { current_revision: now.revision } }); // prettier-ignore
    expect(back, 201, "the theme put back");
  };
}

/** How long an answer's sizes may take before its own headers stand in (wireBytes). */
const SIZES_WAIT_MS = 5000;

/**
 * One answer's bytes over the wire, headers included; 0 for one the worker gave the page, as its
 * own fetch is counted. Playwright's sizes() waits, with no timeout, for the raw headers Chromium
 * sends aside, and for a worker's own fetch, which has no page to close, they may never come: a
 * run hung there for ten minutes. After SIZES_WAIT_MS the answer's content-length and headers as
 * the browser gave them stand in.
 */
export async function wireBytes(request) {
  let timer;
  const late = new Promise((resolve) => (timer = setTimeout(resolve, SIZES_WAIT_MS, null)));
  try {
    const response = await Promise.race([request.response().catch(() => null), late]);
    if (!response || response.fromServiceWorker()) return 0;
    const sizes = await Promise.race([request.sizes().catch(() => null), late]);
    if (sizes) return sizes.responseBodySize + sizes.responseHeadersSize;
    const headers = Object.entries(response.headers());
    const head = headers.reduce((n, [name, value]) => n + name.length + value.length + 4, 0);
    return head + (Number(response.headers()["content-length"]) || 0);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A guest's first visit in a fresh browser, then the second in the same one: every answer's bytes
 * as they came over the wire, headers included, once the page and what it loads have settled. The
 * context's answers count the hostname's worker's own (#1559); an answer the worker gave the page
 * is counted once, as the worker's.
 */
async function visits(browser, url) {
  const context = await browser.newContext({ viewport: PHONE });
  try {
    let answers = [];
    context.on("requestfinished", (request) => answers.push(request));
    const weigh = async () => {
      const page = await context.newPage();
      const res = await page.goto(url);
      if (res?.status() !== 200) throw new Error(`answered HTTP ${res?.status()}`);
      await page.waitForLoadState("networkidle", { timeout: 10_000 });
      await page.waitForTimeout(500); // the worker's install, after the load
      const files = answers.splice(0);
      const bytes = (await Promise.all(files.map(wireBytes))).reduce((a, b) => a + b, 0);
      await page.close();
      return { bytes, files: files.length };
    };
    const first = await weigh();
    answers = [];
    return { first, second: await weigh() };
  } finally {
    await context.close();
  }
}


/** The schedule group's shots in one look, in order. */
async function takeSchedule({ shot, moved, query }, list) {
  for (const [name, listed, viewport, cookie, words] of list) {
    if (moved === undefined) break;
    const path = listed.includes(MOVED) ? listed.replace(MOVED, moved.id) : listed.startsWith("/notify/schedule") ? listed + query : listed; // prettier-ignore
    await shot(name, path, viewport, cookie, {
      ready: async (page) => {
        await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => undefined);
        // More's sheet open (more-390): the words beside its entries.
        if (name.startsWith("now") && name.includes("-more")) {
          await page.click('.lanstage-hubbar [data-hub="more"]');
          await page.waitForSelector(".lanstage-hubmore:popover-open");
        }
        if (name.startsWith("now") && name.includes("-offer")) await offerShown(page, viewport === PHONE); // prettier-ignore
        if (ALERTS_ON.test(name)) await alertsOn(page);
        const html = await page.content();
        for (const w of words) if (!html.includes(w)) throw new Error(`${name} does not show ${w}`);
        if (name === "schedule-phone" || name === "now-phone") await readsAgain(page, name === "now-phone"); // prettier-ignore
      },
      after: ALERTS_ON.test(name) ? alertsOff : undefined,
    });
  }
}

export async function scheduleShots({ demo, shot, fail, browser, at }) {
  const made = [];
  let moved;
  let query = "";
  let unseed = async () => undefined;
  try {
    moved = await makeItems(demo, made);
    query = await listQuery(demo, moved);
    unseed = await seedNow(demo);
  } catch (err) {
    fail(`schedule: the items for the shots: ${firstLine(err)}`);
  }
  try {
    for (const [, preset] of LOOKS) {
      let putBack = async () => undefined;
      try {
        putBack = await wear(demo, preset);
        const mine = SHOTS.filter((s) => s[5] === preset);
        const take = (list) => takeSchedule({ shot, moved, query }, list);
        const finnish = (s) => (s[3] ?? "").includes(FI);
        await take(mine.filter((s) => !finnish(s)));
        // The Finnish shots on the demo event made Finnish (#1604).
        await asFinnishEvent(demo, () => withFinnishWalk(demo, made[3], () => take(mine.filter(finnish)))); // prettier-ignore
        const look = preset ? preset[0] : "the event's look";
        for (const path of WEIGHED) {
          const { first, second } = await visits(browser, at(path));
          for (const [which, weighed, max] of [["first", first, FIRST_VISIT_MAX], ["second", second, SECOND_VISIT_MAX]]) { // prettier-ignore
            if (weighed.bytes > max)
              fail(`${path}: a ${which} visit in ${look} is ${weighed.bytes} bytes over ${weighed.files} files, over ${max}`); // prettier-ignore
            else console.log(`ok   ${path}: a ${which} visit in ${look} is ${weighed.bytes} bytes over ${weighed.files} files`); // prettier-ignore
          }
        }
      } catch (err) {
        fail(`schedule${preset ? ` in ${preset[0]}` : ""}: ${firstLine(err)}`);
      } finally {
        await putBack().catch((err) => fail(`schedule: ${firstLine(err)}`));
      }
    }
  } finally {
    await unseed().catch((err) => fail(`schedule: Now's seed: ${firstLine(err)}`));
    for (const { id, title } of made.splice(0)) {
      // The Finnish event's edits moved the revision on (demo-screenshots-finnish-event.mjs).
      const { revision } = (await demo.call("GET", `/api/agenda/items/${id}`)).body ?? {};
      const gone = await demo.call("DELETE", `/api/agenda/items/${id}?revision=${revision}`);
      if (gone.status !== 204) fail(`schedule: removing ${title}: HTTP ${gone.status}`);
    }
  }
}
