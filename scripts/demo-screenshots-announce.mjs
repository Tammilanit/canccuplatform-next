// Run the event → Announcements shots of scripts/demo-screenshots.mjs (group `moments`; step 4
// mockups 05 and 06, #115), on the screens' fixture: the composer with a template's preview drawn
// in the real player, on a desk and a phone; then on the main hall an info card in the rail with its
// ticker line, the same card edited ("Updated"), an urgent one with its ticker line and a
// full-screen one. The entrance's rail is hidden for the run, so there the card degrades to the
// ticker on one line, its title and its ticker line (L4, #668); it is shown again afterwards; Studio's
// Ticker page says the crew's line shows after them, and an Important card in the hero leaves the
// ticker to the crew's line (#899). A
// scheduled one waits in the list with its text filled (#668). Last, a withdrawn one opened from
// its Edit link: read-only (#603), on a desk and a phone.
// Every announcement sent here is withdrawn and every screen revoked.
import { SESSION } from "../modules/screen/test/stack/client.mjs";
import { cleanUp } from "../modules/screen/test/stack/cleanup.mjs";
import { saveZone } from "../modules/screen/test/stack/fixture.mjs";
import { clearAir, moments, placed } from "./demo-screenshots-moments.mjs";
import { DESK, PHONE, firstLine } from "./demo-screenshots-shot.mjs";

const SCREEN_VIEW = { width: 1920, height: 1080 };

const shows = (text) => async (page) => {
  await page.getByText(text).first().waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1500);
};

/** The composer as an organiser uses it: a template's variable filled, then Preview. */
const previewed = async (page) => {
  await page.fill("input[name=var_place]", "the café");
  await page.check("input[name=ch_ticker]");
  await page.click("button[value=preview]");
  await page
    .frameLocator("iframe[data-announce-preview]")
    .getByText("Food is here")
    .first()
    .waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1500);
};

const screen = (name, zone, text, viewport = SCREEN_VIEW) => [
  name,
  `/screen/zones/${zone}`,
  viewport,
  { fullPage: false, ready: shows(text) },
];
/** The hero rule at 4K (#625; docs/briefs/step-4-polish, sheet 10): every size doubles. */
const SCREEN_4K = { width: 3840, height: 2160 };

export const ANNOUNCE_PAGES = [
  [
    "announce-composer",
    "/moments/announce?template=food",
    DESK,
    { ready: previewed },
  ],
  ["announce-composer-phone", "/moments/announce", PHONE, { touch: true }],
  // The preview's screen card: its title over its body (#668, O13).
  [
    "announce-composer-preview-phone",
    "/moments/announce?template=food",
    PHONE,
    { touch: true, ready: previewed },
  ],
  screen("announce-screen-info", "main", "Pizza is here"),
  screen("announce-screen-info-4k", "main", "Pizza is here", SCREEN_4K),
  screen("announce-screen-both-lines", "entrance", "Pizza is here"),
];
/** The fixture's crew line (fixture.mjs, TICKER), one part of it: the ticker may break the line. */
const CREW_PART = "Lost and found at the info desk";
/**
 * Studio's Ticker page while the info card's line holds main's ticker and the card itself the
 * entrance's (#899): the crew's line shows after it, never "on every screen".
 */
export const HELD_PAGES = [
  ["announce-studio-ticker-held", "/admin/screen/ticker", DESK, { ready: shows("holds the ticker") }],
  ["announce-studio-ticker-held-phone", "/admin/screen/ticker", PHONE, { touch: true, ready: shows("holds the ticker") }],
]; // prettier-ignore
/**
 * An Important card in the hero is in no other place (#899): main draws it in the hero and the
 * crew's line in the ticker, not the card's own line.
 */
export const HERO_PAGES = [
  [
    "announce-screen-hero-crew-ticker",
    "/screen/zones/main",
    SCREEN_VIEW,
    {
      fullPage: false,
      ready: async (page) => {
        await shows("Finals start")(page);
        await shows(CREW_PART)(page);
      },
    },
  ],
];
const HERO = {
  title: "Finals start",
  body: "Team Alpha vs Team Gamma on the main stage",
  level: "important",
  placement: "hero",
  icon: "trophy",
  channels: { screen: true, ticker: true },
};
export const UPDATED_PAGES = [
  screen("announce-screen-updated", "main", "Updated"),
];
/** The urgent announcement's body: the ticker may break the joined line, so the shot waits for this part. */
const URGENT_LINE = "Players to the stage now";
export const URGENT_PAGES = [
  screen("announce-screen-urgent", "main", "Semis in 15 min"),
  screen("announce-screen-urgent-4k", "main", "Semis in 15 min", SCREEN_4K),
  // In portrait with its ticker line (#638, V5; #646): the frame, and the line under its "Urgent"
  // label in the warning colour, so the shot waits for the line, not the card.
  [
    "announce-screen-urgent-portrait",
    "/screen/zones/main?orientation=portrait",
    { width: 1080, height: 1920 },
    { fullPage: false, ready: shows(URGENT_LINE) },
  ],
];
export const FULL_PAGES = [
  screen("announce-screen-full", "main", "Doors close at 23:00"),
];
/** Important picked: the placement follows to Hero and Push turns on at once (#780, D17). */
const important = async (page) => {
  await page.check("input[name=level][value=important]");
  await page
    .locator("input[name=placement][value=hero]:checked")
    .waitFor({ timeout: 5000 });
  await page.waitForTimeout(300);
};
export const LEVEL_PAGES = [
  [
    "announce-composer-important",
    "/moments/announce",
    DESK,
    { ready: important },
  ],
  [
    "announce-composer-important-phone",
    "/moments/announce",
    PHONE,
    { touch: true, ready: important },
  ],
];
/** The front door with one live announcement of each level (#780, sheet 6), phone and desk. */
export const FRONT_PAGES = [
  ["announce-front-door-levels-phone", "/", PHONE, { touch: true, ready: shows("Stays here until the crew lifts it") }],
  ["announce-front-door-levels", "/", DESK, { ready: shows("Stays here until the crew lifts it") }],
]; // prettier-ignore
/** One of each level, live together: the front door draws all three looks. */
const LEVELS = [
  { title: "The raffle at 21", body: "Tickets at the info desk", level: "info", icon: "megaphone" },
  { title: "Finals start", body: "Team Alpha vs Team Gamma on the main stage", level: "important", icon: "trophy" },
  { title: "Semis in 15 min", body: "Players to the stage now", level: "urgent" },
]; // prettier-ignore

/** Its path ends in the withdrawn announcement's id, known only once it is sent. */
export const WITHDRAWN_PAGES = [
  [
    "announce-withdrawn",
    "/moments/announce?edit=",
    DESK,
    { ready: shows("can no longer be changed") },
  ],
  [
    "announce-withdrawn-phone",
    "/moments/announce?edit=",
    PHONE,
    { touch: true, ready: shows("can no longer be changed") },
  ],
];

/** The dry run's lines. */
export function announceListed(at) {
  return [
    [ANNOUNCE_PAGES, "an info announcement with its ticker line"],
    [HELD_PAGES, "Studio's Ticker page while that line holds the ticker"],
    [UPDATED_PAGES, "the same, edited"],
    [URGENT_PAGES, "an urgent announcement with its ticker line"],
    [FULL_PAGES, "a full-screen announcement"],
    [HERO_PAGES, "an Important card in the hero, the crew's line in the ticker"],
    [LEVEL_PAGES, "the composer with Important picked"],
    [FRONT_PAGES, "the front door with one of each level"],
    [WITHDRAWN_PAGES, "the last one withdrawn, opened read-only"],
  ].flatMap(([pages, how]) =>
    pages.map(
      ([name, path, { width, height }]) =>
        `  ${name}.png  ${at(path)}  (${width}×${height}, ${how})`,
    ),
  );
}

/** Withdrawn, or the run fails here: one left on air holds its zones' hero for its 15 minutes, and
 * the shots after it wait on a zone it holds (#845). */
async function withdraw(id) {
  const r = await moments(
    "POST",
    `/api/moments/announcements/${id}/withdraw`,
    {},
  );
  if (r.status !== 200)
    throw new Error(
      `withdrawing ${id}: HTTP ${r.status} ${JSON.stringify(r.body)}`,
    );
}

/** Withdraws `ids` in order; each leaves the list only once it is off air, for the cleanup. */
export async function withdrawAll(ids, off = withdraw) {
  while (ids.length > 0) {
    await off(ids[0]);
    ids.shift();
  }
}

/**
 * The run's cleanup: every announcement still listed withdrawn, the entrance's rail as it was, the
 * screens closed and revoked. Each step runs also after one fails (cleanUp), as one left on air or
 * one screen left paired holds the zones for the groups after this one.
 */
export function announceCleanup({ sent, hidden, screens, demo, off = withdraw }) {
  return cleanUp([
    ...sent.map((id) => () => off(id)),
    () => hidden && saveZone(demo, "entrance", { regions: hidden.regions }),
    ...screens.map(({ paired, sse }) => async () => {
      sse.close();
      await demo.revoke(paired.id);
    }),
  ]);
}

async function send(body) {
  const r = await moments("POST", "/api/moments/announcements", body);
  if (r.status !== 201)
    throw new Error(`announce: HTTP ${r.status} ${JSON.stringify(r.body)}`);
  await placed(r.body.moments.card, ["main", "entrance"]);
  return r.body.id;
}

export async function announceShots({ demo, shot, fail }) {
  const sent = [];
  const screens = [];
  let hidden = false;
  try {
    // Each one sent waits to be placed: nothing an earlier group left may hold a zone (#845).
    await clearAir();
    for (const zone of ["main", "entrance"]) {
      const paired = await demo.pair(`Announcement shots ${zone}`, zone);
      const sse = demo.stream(paired.cookie);
      screens.push({ paired, sse });
      await sse.opened;
    }
    const entrance = await demo.call("GET", "/api/screen/zones/entrance");
    await saveZone(demo, "entrance", {
      regions: { ...entrance.body.regions, rail: { hidden: true } },
    });
    hidden = entrance.body;
    const info = {
      title: "Pizza is here",
      body: "Pick up at {place}",
      variables: { place: "the café" },
      level: "info",
      channels: { screen: true, ticker: true },
      duration_seconds: 900,
    };
    const first = await send(info);
    sent.push(first);
    // Scheduled in two hours: the list shows "Prize draw at the stage", not its template (#668).
    const later = await moments("POST", "/api/moments/announcements", {
      title: "Prize draw at {place}",
      body: "Bring your ticket",
      variables: { place: "the stage" },
      level: "info",
      channels: { screen: true },
      duration_seconds: 300,
      when: {
        mode: "at",
        at: new Date(Date.now() + 2 * 3_600_000).toISOString(),
      },
    });
    if (later.status !== 201)
      throw new Error(
        `schedule: HTTP ${later.status} ${JSON.stringify(later.body)}`,
      );
    sent.push(later.body.id);
    const pages = [
      [ANNOUNCE_PAGES, null],
      [HELD_PAGES, null],
      [
        UPDATED_PAGES,
        {
          title: info.title,
          body: "Now at {place}",
          variables: { place: "the info desk" },
        },
      ],
    ];
    for (const [list, edit] of pages) {
      if (edit !== null) {
        const r = await moments(
          "PATCH",
          `/api/moments/announcements/${first}`,
          edit,
        );
        if (r.status !== 200) throw new Error(`edit: HTTP ${r.status}`);
      }
      for (const [name, path, viewport, o] of list)
        await shot(name, path, viewport, SESSION, o);
    }
    for (const [list, body] of [
      [
        URGENT_PAGES,
        {
          title: "Semis in 15 min",
          body: "Players to the stage now",
          level: "urgent",
          channels: { screen: true, ticker: true },
        },
      ],
      [
        FULL_PAGES,
        {
          title: "Doors close at 23:00",
          body: "Thanks for coming",
          level: "info",
          full_screen: true,
        },
      ],
    ]) {
      await withdrawAll(sent);
      sent.push(await send({ ...body, duration_seconds: 900 }));
      for (const [name, path, viewport, o] of list)
        await shot(name, path, viewport, SESSION, o);
    }
    await withdrawAll(sent);
    sent.push(await send({ ...HERO, duration_seconds: 900 }));
    for (const [name, path, viewport, o] of HERO_PAGES)
      await shot(name, path, viewport, SESSION, o);
    for (const [name, path, viewport, o] of LEVEL_PAGES)
      await shot(name, path, viewport, SESSION, o);
    await withdrawAll(sent);
    for (const body of LEVELS)
      sent.push(
        await send({
          ...body,
          channels: { screen: true },
          duration_seconds: 900,
        }),
      );
    for (const [name, path, viewport, o] of FRONT_PAGES)
      await shot(name, path, viewport, SESSION, o);
    const last = [...sent];
    await withdrawAll(sent);
    for (const [name, path, viewport, o] of WITHDRAWN_PAGES)
      await shot(name, `${path}${last[0]}`, viewport, SESSION, o);
  } catch (err) {
    fail(`announce: ${firstLine(err)}`);
  } finally {
    await announceCleanup({ sent, hidden, screens, demo }).catch((err) =>
      fail(`announce cleanup: ${firstLine(err)}`),
    );
  }
}
