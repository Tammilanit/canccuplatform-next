// The demo event's screen fixture for the screenshots (#375: "the demo event's fixture data"): a
// run of show around now over two days with a running and a delayed item (day.mjs), a ticker line, the main
// zone named as mockup 02 names it and an entrance zone with the check-in QR in its hero (mockup
// 03). The venue's Wi-Fi is seeded by deploy/compose.ci.yml, since the CI session holds no tenants
// right. A rerun on the same stack adds nothing twice, but keeps the first run's times, which drift
// from now: shots of the run of show around now need a fresh stack. Also the theme switch the
// screenshots of every demo theme need.
import { expect } from "./client.mjs";
import { placeDay } from "./day.mjs";

export const TICKER =
  "Pizza orders close at 20:00 · Lost and found at the info desk · Grand final on stage tonight";

/** The layout a portrait screen of a zone on the Pulse draws (src/compose/layouts.ts). */
const PORTRAIT = "pulse_portrait";

/** The event's time zone, which its run of show and the screens count days in (#891). */
export async function eventZone(demo) {
  return expect(await demo.call("GET", "/api/tenants/current"), 200, "the event").body.time_zone;
}

/**
 * The run of show, the ticker and the zones; with `portrait`, the zones' portrait layout set as their
 * own (`portraitLikeOwn`). Answers the step that puts the zones' portrait settings back.
 */
export async function seedScreens(demo, now = Date.now(), { portrait = false } = {}) {
  const zone = await eventZone(demo);
  const { items } = expect(
    await demo.call("GET", "/api/agenda/items"),
    200,
    "the run of show",
  ).body;
  for (const { delay, ...placed } of placeDay(now, zone)) {
    const { title } = placed;
    let item = items.find((i) => i.title === title);
    // Delayed once, when added: a rerun on the same stack would move it again.
    const added = item === undefined;
    if (added) {
      item = expect(
        await demo.call("POST", "/api/agenda/items", { body: { ...placed, visibility: "public" } }),
        201,
        `adding "${title}" to the run of show`,
      ).body;
    }
    if (delay > 0 && added) {
      expect(
        await demo.call("POST", `/api/agenda/items/${item.id}/delay`, {
          body: { revision: item.revision, minutes: delay },
        }),
        200,
        `delaying "${title}"`,
      );
    }
  }
  await demo.setTicker(TICKER);
  await saveZone(demo, "main", { name: "Main hall" });
  await saveZone(demo, "entrance", {
    name: "Entrance",
    regions: { hero: { widgets: [{ widget: "checkin_qr" }], idle: "next" } },
  });
  return portrait ? portraitLikeOwn(demo) : async () => undefined;
}

/** A zone with these fields: a new one, or the one saved before with them changed. */
export async function saveZone(demo, key, fields) {
  const before = await demo.call("GET", `/api/screen/zones/${key}`);
  const answer =
    before.status === 200
      ? await demo.call("PUT", `/api/screen/zones/${key}`, { body: { ...before.body, ...fields } })
      : await demo.call("POST", "/api/screen/zones", { body: { key, ...fields } });
  if (answer.status !== 200 && answer.status !== 201) expect(answer, 200, `saving the zone ${key}`);
}

/**
 * `fn` run with the main zone's venue rail turning every 10 s (`Zone.regions.<id>.dwell_seconds`),
 * then its regions as they were. Since #787 D14 the rail turns with the hero (45 s) and gives the
 * hub QR a turn; its turns are anchored on the epoch, so the venue card can be off the screen for
 * 90 s, past the 30 s its check waits (clear.mjs, `venueOnOneLine`). At 10 s it is back within 20.
 * The portrait layout's rail too, while it has settings of its own (`portraitLikeOwn`).
 */
export async function withQuickVenueRail(demo, fn) {
  const zone = expect(await demo.call("GET", "/api/screen/zones/main"), 200, "the main zone").body;
  const { regions, regions_by_layout: byLayout = {} } = zone;
  const quick = (set) => ({ ...set, venue_rail: { ...set.venue_rail, dwell_seconds: 10 } });
  const portrait = byLayout[PORTRAIT];
  await saveZone(demo, "main", {
    regions: quick(regions),
    regions_by_layout: portrait ? { ...byLayout, [PORTRAIT]: quick(portrait) } : byLayout,
  });
  try {
    return await fn();
  } finally {
    await saveZone(demo, "main", { regions, regions_by_layout: byLayout });
  }
}

/**
 * The demo zones' portrait screens drawn with their own layout's box settings: since #923 D1 a
 * layout takes only its own (contracts/screen.md, Box settings per layout), so a portrait screen's
 * hero idles on the logo, not the next item, and the entrance's shows no check-in QR (#966). For
 * the screens' own shots only: the Studio's would show the portrait layout as set. Answers the step
 * that puts the zones back.
 */
export async function portraitLikeOwn(demo, keys = ["main", "entrance"]) {
  const before = [];
  const back = async () => {
    for (const [key, byLayout] of before)
      await saveZone(demo, key, { regions_by_layout: byLayout });
  };
  try {
    for (const key of keys) {
      const zone = expect(await demo.call("GET", `/api/screen/zones/${key}`), 200, `the zone ${key}`).body; // prettier-ignore
      const byLayout = zone.regions_by_layout ?? {};
      await saveZone(demo, key, { regions_by_layout: { ...byLayout, [PORTRAIT]: zone.regions } });
      before.push([key, byLayout]);
    }
  } catch (err) {
    // A zone refused: the ones already saved go back, or a kept stack (`--keep`) would take
    // their copy as their own on the next run and keep it for good (#1328).
    await back();
    throw err;
  }
  return back;
}

/** Publishes a demo theme as the Theme studio's starting points do (contracts/theming.md). */
export async function publishTheme(demo, theme) {
  const zip = expect(
    await demo.call("GET", `/theming/studio/starters/${theme}.zip`),
    200,
    `the ${theme} starting point`,
  ).bytes;
  const draft = await demo.call("GET", "/api/theming/draft");
  const query = draft.status === 200 ? `?draft_version=${draft.body.draft_version}` : "";
  const put = expect(
    await demo.call("PUT", `/api/theming/draft/package${query}`, {
      body: zip,
      type: "application/zip",
    }),
    200,
    `the ${theme} package as the draft`,
  );
  // An imported package waits for the Theme studio's fit check (theming.md, The theme package,
  // #1592); a shipped theme's is this run's own guard (guard.mjs), so the import counts as checked.
  expect(
    await demo.call("PUT", "/api/theming/draft/fit", {
      body: { draft_version: put.body.draft_version, problems: [] },
    }),
    200,
    `the ${theme} package's fit check`,
  );
  expect(
    await demo.call("POST", "/api/theming/draft/publish", {
      body: { draft_version: put.body.draft_version },
    }),
    201,
    `publishing ${theme}`,
  );
}

/**
 * Someone who never checks in still sees every public page and screen (0027; the notify plan's
 * Q4): the public reads answer a guest, with no session and no check-in.
 */
export async function guestReads(demo) {
  const paths = [
    "/api/agenda/now",
    "/api/screen/now?zone=main",
    "/api/theming/current",
    "/api/notify/topics",
  ];
  for (const path of paths)
    expect(await demo.call("GET", path, { cookie: "" }), 200, `a guest's ${path}`);
}

/**
 * The pairing frame leaves an open code of the 3 the loopback may hold (contracts/screen.md,
 * Pairing): cleared after the screenshots; the screens revoke their own devices.
 */
export async function clearPairing(demo) {
  expect(await demo.call("DELETE", "/api/screen/pairing"), 204, "clearing open pairing codes");
}
