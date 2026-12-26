// The organiser's Games page (#1266, mockups plan-organiser-games and the Games pack's 06 and 10),
// a pass of scripts/demo-screenshots (group `games`) after the hub's Games pass
// (demo-screenshots-games.mjs, #1267), whose states before anyone plays it would spoil, and after
// scripts/demo-screenshots-games-crew.sql gave the demo event the play time the plan draws: hours
// here per game, players this minute and a day of minute counts with three surges, which no API of
// the CI stack makes. Main games, art for them, an ignored game, the wiki and a game's note
// are set here through the games API as the CI session (an event admin), over what the hub's pass
// left; then the page, its Links and notes dialog, the Hot games tab, the merge ask and an
// ignore's Undo, each at phone and desktop width (amendment 5).
// Usage: node demo-screenshots-games-crew.mjs [--dry-run] [--base BASE_URL] [--out DIR] [--groups LIST]
//          [--check]   (the groups and the check as in demo-screenshots.mjs)
import { mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import { deflateSync, crc32 } from "node:zlib";
import { DEMO_HOST, SCREEN, SESSION } from "../modules/screen/test/stack/client.mjs";
import { KART_NOTE, RACING_NOTE } from "./demo-screenshots-finnish-event.mjs";
import { GROUPS, pickGroups } from "./demo-screenshots-groups.mjs";
import { api, putPhoto } from "./demo-screenshots-tournament-http.mjs";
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

// The demo's stand-in for Discord's list (events/demo/games-list.json); the SQL seed's games.
const RACING = "g_100000000000000001";
const PILOTS = "g_100000000000000002";
const BLOCKS = "g_100000000000000003";
const ARENA = "g_100000000000000004";
const KART = "g_100000000000000005";
const PAINTER = "g_100000000000000006";

const LISTED = [
  ["games-crew-phone", "/games/crew", PHONE],
  ["games-links-phone", `/games/crew/games/${RACING}`, PHONE],
  ["games-hot-phone", "/games/crew/hot", PHONE],
  ["games-merge-phone", `/games/crew/games/${KART}/merge?into=${ARENA}`, PHONE],
  // An ignore acts at once and lands here with Undo (#1603); the seed's ignored tool stands in.
  ["games-ignored-undo-phone", `/games/crew?ignored=${PAINTER}`, PHONE],
];
/** Every page at both widths: a phone shot gets its desk twin next. */
const SHOTS = pickGroups(opts.groups).has("games")
  ? LISTED.flatMap((s) => [s, [s[0].replace(/-phone$/, ""), s[1], DESK]])
  : [];

if (opts["dry-run"]) {
  if (SHOTS.length === 0) process.exit(0);
  console.log(
    `dry run, would ${opts.check ? "check, writing no PNG of a page" : `screenshot into ${opts.out}/`}, after scripts/demo-screenshots-games-crew.sql seeds play time:`,
  );
  for (const [name, path, { width, height }] of SHOTS)
    console.log(`  ${name}.png  ${at(path)}  (${width}×${height}, the demo's games)`);
  process.exit(0);
}
if (SHOTS.length === 0) process.exit(0);

/**
 * Abstract art (the plan's: a gradient, a sun, a hill), 640×360, in the game's own hue. The page
 * draws a game's square icon, else its large picture cut to the square, so the upload stands for
 * the art order's copy, which a stand-in stack never fetches (contracts/games.md, Art).
 */
function artPng(hue) {
  const w = 640;
  const h = 360;
  const hsl = (H, s, l) => {
    const k = (n) => (n + H / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
  };
  const row = (y) => {
    const out = [0];
    for (let x = 0; x < w; x += 1) {
      const t = (x / w + y / h) / 2;
      let px = hsl(hue + 50 * t, 0.7, 0.45 + 0.15 * (1 - t));
      if ((x - 0.62 * w) ** 2 + (y - 0.38 * h) ** 2 < (0.16 * h) ** 2) px = hsl(hue + 30, 0.9, 0.82);
      if (y > h * (0.72 + 0.12 * Math.sin(x / 90))) px = hsl(hue - 20, 0.6, 0.28);
      out.push(...px);
    }
    return Buffer.from(out);
  };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.concat(Array.from({ length: h }, (_, y) => row(y)));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const must = async (what, call) => {
  const r = await call;
  if (r.status >= 400) throw new Error(`${what}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};

async function seed() {
  await must("main games", api("PUT", "/api/games/featured", { game_ids: [RACING, PILOTS, BLOCKS, ARENA] }));
  await must("the ignored tool", api("PUT", `/api/games/catalogue/${PAINTER}/ignored`));
  // Art for the main games. The ignored tool and Rhythm Rush have none on the demo's list, so two
  // games in the lists wear their generated art (#1590).
  const hues = [[RACING, 290], [PILOTS, 195], [BLOCKS, 110], [ARENA, 5]];
  for (const [id, hue] of hues) {
    const status = await putPhoto(null, null, artPng(hue), { path: `/api/games/catalogue/${id}/cover` });
    if (status >= 400) throw new Error(`${id}'s art: HTTP ${status}`);
  }
  await must("a note", api("PUT", `/api/games/catalogue/${RACING}/note`, { note: RACING_NOTE.en }));
  // A game entered by its note: Most played here ranks it by its hours, after the main games.
  await must("Kart Party's note", api("PUT", `/api/games/catalogue/${KART}/note`, { note: KART_NOTE.en }));
  const wiki = await must("the wiki read", api("GET", "/api/games/wiki"));
  await must("the wiki", api("PUT", "/api/games/wiki", {
    revision: wiki.revision,
    main_url: "https://wiki.example.org/",
    example_url: "https://wiki.example.org/wiki/Racing_League",
    example_game_id: RACING,
  }));
}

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
  await seed();
  for (const [name, path, viewport] of SHOTS)
    await shot(name, path, viewport, SESSION, { touch: viewport === PHONE });
} catch (err) {
  failures.push(`games crew: ${firstLine(err)}`);
  console.log(`FAIL games crew: ${firstLine(err)}`);
} finally {
  await browser.close();
}
if (failures.length) {
  console.log(`demo-screenshots-games-crew: ${failures.length} failed`);
  process.exit(1);
}
console.log(`demo-screenshots-games-crew: ${count} views in ${opts.out}/`);
