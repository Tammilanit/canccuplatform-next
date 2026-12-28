// Studio → Moments shots of scripts/demo-screenshots.mjs (group `moments`; step 4 mockups 03, 04,
// 07, 08, 09 and 12), on the screens' fixture (the main and entrance zones): a crew spotlight of the
// standings, then one with a message that takes the hero from it, so On air shows one placed and
// one waiting with why; On air at both widths, the spotlight form with its photo picker (an image
// uploaded for it) at both widths, Priorities with its preview drawn, History at both widths, the
// sound desk's four sub-pages and one cue's form at both widths, Scenes with
// its band chart and Peak's editor, and the main hall's live view with "From the crew" and its
// cue's frame; then "Peak now" pressed, on On air and the main hall. Then an emergency:
// On air and the main hall under it. Screen places a zone's claims, and reports where, only while
// a screen of it is connected, so a screen is paired into each zone and its stream kept open while
// the shots run. Every moment and screen started here ends afterwards.
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import {
  DEMO_HOST,
  SCREEN,
  SESSION,
} from "../modules/screen/test/stack/client.mjs";
import { poster } from "../modules/screen/test/stack/content-fixture.mjs";
import { DESK, PHONE, firstLine } from "./demo-screenshots-shot.mjs";

const SCREEN_VIEW = { width: 1920, height: 1080 };
const PLACED_MS = 30_000;

/** A call to Moments through Caddy (SCREEN is Caddy's address here), with a fresh key. */
export function moments(method, path, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = request(
      {
        ...SCREEN,
        method,
        path,
        timeout: 10_000,
        headers: {
          host: DEMO_HOST,
          cookie: SESSION,
          "idempotency-key": randomBytes(12).toString("base64url"),
          ...(payload === undefined
            ? {}
            : { "content-type": "application/json" }),
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (text += c));
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            body: text ? JSON.parse(text) : null,
          }),
        );
      },
    );
    req.on("timeout", () =>
      req.destroy(new Error(`${method} ${path} timed out`)),
    );
    req.on("error", reject);
    req.end(payload);
  });
}

async function start(path, body) {
  const r = await moments("POST", path, body);
  if (r.status !== 201)
    throw new Error(`${path}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.id;
}

/** On air draws what Screen reported: wait until every zone of the moment `id` has its place. */
export async function placed(id, zones) {
  const until = Date.now() + PLACED_MS;
  while (Date.now() < until) {
    const r = await moments("GET", "/api/moments/moments");
    const m = r.body?.moments?.find((x) => x.id === id);
    const here = new Set((m?.placements ?? []).map((p) => p.zone_key));
    if (zones.every((z) => here.has(z))) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(
    `Screen did not place ${id} on ${zones.join(", ")} within ${PLACED_MS / 1000} s${await heldBy(zones)}`,
  );
}

/**
 * What holds each of `zones` in Moments' queue, so a wait that ran out names its cause; nothing
 * when the read fails, which would otherwise replace the timeout it explains.
 */
export async function heldBy(zones, call = moments) {
  let body;
  try {
    ({ body } = await call("GET", "/api/moments/moments"));
  } catch {
    return "";
  }
  const held = zones.flatMap((zone) => {
    const holder = body?.queues?.find((q) => q.zone_key === zone)?.holder;
    if (!holder) return [];
    const m = body?.moments?.find((x) => x.id === holder);
    return [
      `${zone} held by ${m ? `"${m.content?.title ?? m.kind}" (${m.class})` : holder}`,
    ];
  });
  return held.length > 0 ? `: ${held.join(", ")}` : "";
}

/**
 * Nothing on air, for shots that wait for what they start to take a zone: a moment an earlier
 * group left behind (an end it lost, #845) would hold the hero for its whole time. Each ends as
 * the crew ends it: an emergency through Emergency, a rule's moment zone by zone.
 */
export async function clearAir(call = moments) {
  const { body } = await call("GET", "/api/moments/moments");
  for (const m of body?.moments ?? []) {
    const end = `/api/moments/moments/${m.id}/end`;
    const calls =
      m.class === "emergency"
        ? [["/api/moments/emergency/end", { all_clear: false }]]
        : m.origin === "crew"
          ? [[end, {}]]
          : (m.zones.length > 0 ? m.zones : body.zones).map((zone) => [
              end,
              { zone_key: zone },
            ]);
    for (const [path, payload] of calls) {
      const r = await call("POST", path, payload);
      // 409: it ended meanwhile, or with its zone before. 400 on one zone: the moment is not on
      // it (it left that zone, or the zone was removed), so there is nothing to end there.
      const gone = r.status === 409 || (r.status === 400 && payload.zone_key !== undefined);
      if (r.status >= 300 && !gone)
        throw new Error(
          `ending ${m.id}: HTTP ${r.status} ${JSON.stringify(r.body)}`,
        );
    }
  }
}

/** The moment `id` waits in `zone`'s queue (#777): another holds its hero. */
export async function waiting(id, zone) {
  const until = Date.now() + PLACED_MS;
  while (Date.now() < until) {
    const r = await moments("GET", "/api/moments/moments");
    const q = r.body?.queues?.find((x) => x.zone_key === zone);
    if (q?.waiting?.some((w) => w.moment_id === id)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(
    `${id} did not wait in ${zone}'s queue within ${PLACED_MS / 1000} s`,
  );
}

const shows = (text) => async (page) => {
  await page.getByText(text).first().waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1500);
};
const previewed = async (page) => {
  await page.click("[data-preview-run]");
  await page
    .frameLocator("iframe[data-preview]")
    .getByText("Pizza is here")
    .first()
    .waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1500);
};

export const MOMENTS_PAGES = [
  ["moments-on-air", "/moments/on-air", DESK],
  ["moments-on-air-phone", "/moments/on-air", PHONE, { touch: true }],
  // The Emergency page alone, which stays open while Moments is switched off (#745).
  ["moments-emergency", "/moments/emergency", DESK],
  ["moments-emergency-phone", "/moments/emergency", PHONE, { touch: true }],
  // The spotlight with the photo picker's thumbnails (mockup 04; #624).
  ["moments-spotlight", "/moments/spotlight", DESK],
  ["moments-spotlight-phone", "/moments/spotlight", PHONE, { touch: true }],
  ["moments-priorities", "/moments/priorities", DESK, { ready: previewed }],
  ["moments-priorities-phone", "/moments/priorities", PHONE, { touch: true }],
  ["moments-history", "/moments/history?zone=main", DESK],
  [
    "moments-history-phone",
    "/moments/history?zone=main",
    PHONE,
    { touch: true },
  ],
  // The sound desk (#626, the step 4 polish sheets 01–04) after the two spotlights' cues: its four
  // sub-pages and the cue editor, each at both widths.
  ["moments-cues", "/moments/cues", DESK],
  ["moments-cues-phone", "/moments/cues", PHONE, { touch: true }],
  ["moments-cues-library", "/moments/cues/library", DESK],
  [
    "moments-cues-library-phone",
    "/moments/cues/library",
    PHONE,
    { touch: true },
  ],
  ["moments-cues-limits", "/moments/cues/limits", DESK],
  ["moments-cues-limits-phone", "/moments/cues/limits", PHONE, { touch: true }],
  ["moments-cues-log", "/moments/cues/log", DESK],
  ["moments-cues-log-phone", "/moments/cues/log", PHONE, { touch: true }],
  ["moments-cue-edit", "/moments/cues/edit/tournament.start", DESK],
  [
    "moments-cue-edit-phone",
    "/moments/cues/edit/tournament.start",
    PHONE,
    { touch: true },
  ],
  // A cue with a window before the start says where it measures from (#657).
  ["moments-cue-edit-window", "/moments/cues/edit/tournament.pre", DESK],
  [
    "moments-cue-edit-window-phone",
    "/moments/cues/edit/tournament.pre",
    PHONE,
    { touch: true },
  ],
  ["moments-scenes", "/moments/scenes", DESK],
  ["moments-scenes-phone", "/moments/scenes", PHONE, { touch: true }],
  ["moments-scenes-edit", "/moments/scenes?edit=peak", DESK],
  [
    "moments-scenes-edit-phone",
    "/moments/scenes?edit=peak",
    PHONE,
    { touch: true },
  ],
  [
    "moments-screen-spotlight",
    "/screen/zones/main",
    SCREEN_VIEW,
    { fullPage: false, ready: shows("From the crew") },
  ],
  // The hero rule at 4K (#625; docs/briefs/step-4-polish, sheet 10).
  [
    "moments-screen-spotlight-4k",
    "/screen/zones/main",
    { width: 3840, height: 2160 },
    { fullPage: false, ready: shows("From the crew") },
  ],
];
/** With the crew's "Peak now" pressed (mockup 14): On air's scene card and the main hall. */
export const PEAK_PAGES = [
  ["moments-on-air-peak-phone", "/moments/on-air", PHONE, { touch: true }],
  [
    "moments-screen-peak",
    "/screen/zones/main",
    SCREEN_VIEW,
    { fullPage: false, ready: shows("From the crew") },
  ],
];
export const EMERGENCY_PAGES = [
  ["moments-on-air-emergency", "/moments/on-air", DESK],
  ["moments-on-air-emergency-phone", "/moments/on-air", PHONE, { touch: true }],
  [
    "moments-screen-emergency",
    "/screen/zones/main",
    SCREEN_VIEW,
    { fullPage: false, ready: shows("Please leave the hall") },
  ],
];

/** The dry run's lines of Studio → Moments. */
export function momentsListed(at) {
  return [
    ...MOMENTS_PAGES.map(([name, path, { width, height }]) => [
      name,
      path,
      width,
      height,
      "two crew spotlights",
    ]),
    ...PEAK_PAGES.map(([name, path, { width, height }]) => [
      name,
      path,
      width,
      height,
      "Peak now pressed",
    ]),
    ...EMERGENCY_PAGES.map(([name, path, { width, height }]) => [
      name,
      path,
      width,
      height,
      "an emergency",
    ]),
  ].map(
    ([name, path, w, h, how]) =>
      `  ${name}.png  ${at(path)}  (${w}×${h}, ${how})`,
  );
}

/** An image for the spotlight's photo picker, uploaded as Studio uploads it. */
export async function image(demo) {
  const boundary = "lanstage-moments-shot";
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="poster-final.png"\r\n` +
        "content-type: application/octet-stream\r\n\r\n",
    ),
    poster(),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const type = `multipart/form-data; boundary=${boundary}`;
  const r = await demo.call("POST", "/api/screen/assets", { body, type });
  if (r.status !== 201)
    throw new Error(
      `uploading an image: HTTP ${r.status} ${JSON.stringify(r.body)}`,
    );
  return r.body;
}

export async function momentsShots({ demo, shot, fail }) {
  const ids = [];
  const screens = [];
  const images = [];
  let emergency = false;
  let peak = false;
  try {
    // The spotlights wait to be placed: nothing an earlier group left may hold a zone (#845).
    await clearAir();
    for (const zone of ["main", "entrance"]) {
      const paired = await demo.pair(`Moments shots ${zone}`, zone);
      const sse = demo.stream(paired.cookie);
      screens.push({ paired, sse });
      await sse.opened;
    }
    ids.push(
      await start("/api/moments/spotlight", {
        show: "standings",
        zones: ["main"],
      }),
    );
    ids.push(
      await start("/api/moments/spotlight", {
        show: "message",
        title: "Pizza is here",
        body: "Pick up at the café",
        zones: ["main", "entrance"],
        qr: { path: "/notify/", label: "Scan for the hub" },
      }),
    );
    // The second crew spotlight is a person's new action: it cuts in on main (#777, rule 1),
    // and the first waits in main's queue, which On air lists.
    await placed(ids[1], ["main", "entrance"]);
    await waiting(ids[0], "main");
    images.push((await image(demo)).id);
    for (const [name, path, viewport, o] of MOMENTS_PAGES) {
      await shot(name, path, viewport, SESSION, o);
    }
    const press = await moments("POST", "/api/moments/scenes/peak/take", {});
    if (press.status !== 200)
      throw new Error(
        `Peak now: HTTP ${press.status} ${JSON.stringify(press.body)}`,
      );
    peak = true;
    for (const [name, path, viewport, o] of PEAK_PAGES) {
      await shot(name, path, viewport, SESSION, o);
    }
    const id = await start("/api/moments/emergency", {});
    emergency = true;
    await placed(id, ["main", "entrance"]);
    for (const [name, path, viewport, o] of EMERGENCY_PAGES) {
      await shot(name, path, viewport, SESSION, o);
    }
  } catch (err) {
    fail(`moments: ${firstLine(err)}`);
  } finally {
    try {
      if (emergency)
        await moments("POST", "/api/moments/emergency/end", {
          all_clear: false,
        });
      // A second press of the same button takes the scene off (E7).
      if (peak) await moments("POST", "/api/moments/scenes/peak/take", {});
      for (const id of ids)
        await moments("POST", `/api/moments/moments/${id}/end`, {});
      for (const id of images)
        await demo.call("DELETE", `/api/screen/assets/${id}`);
      for (const { paired, sse } of screens) {
        sse.close();
        await demo.revoke(paired.id);
      }
    } catch (err) {
      fail(`moments cleanup: ${firstLine(err)}`);
    }
  }
}
