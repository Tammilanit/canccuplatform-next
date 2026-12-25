// The hub's Games pages (group `games`; #1267, mockups plan-hub-games and the Games pack's 02, 03,
// 04 and 10), each at phone and desktop width (amendment 5), a pass of its own that
// scripts/demo-screenshots runs after demo-screenshots-games.sql gave the bot the hours played
// here (no API of the CI stack makes them), so no other shot sees them. The states before anyone
// plays (nothing yet, Games down, a refusal, Main games only, as with no Discord server, E7); then
// the event's last hours, counted (Players today), and the demo's recorded feed
// (events/demo/games-feed.json) make Space Pilots hot with several games played now and the art
// of the demo's list on most games (Tactical Arena has only a small icon, Rhythm Rush none): the
// list with the hot card for a member and a guest, the search over Discord's list, a follow of a
// game nobody plays here with "How you hear it" (and while Notify can't say), one game's page with
// its store button, wiki link and the crew's notes (and a guest's, without them), the small-icon
// game's page, an ignored game's "Not listed here", and Tournament's My sessions and session page
// with the same links and notes (Q5). A shard of its own: the surge reaches the screens.
//
// Usage: node demo-screenshots-games.mjs [--dry-run] [--check] [--groups LIST] [--base BASE_URL] [--out DIR]
import { mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import { readFile } from "node:fs/promises";
import { DEMO_HOST, SCREEN, SESSION, event } from "../modules/screen/test/stack/client.mjs";
import { sendAsBot } from "./demo-screenshots-bus.mjs";
import { GROUPS, pickGroups } from "./demo-screenshots-groups.mjs";
import { languagesListed, languagesShots } from "./demo-screenshots-languages.mjs";
import { DESK, PHONE, firstLine, shooter } from "./demo-screenshots-shot.mjs";
import { api, page } from "./demo-screenshots-tournament-http.mjs";

const PLAYER = "lanstage_session=demo-player-1";
const GUEST = null;
const TENANT = "demo";
const RACING = "g_100000000000000001";
const PILOTS = "g_100000000000000002";
const BLOCKS = "g_100000000000000003";
const KART = "g_100000000000000005";
const ARENA = "g_100000000000000004";
const PAINTER = "g_100000000000000006";
const DELVERS = "g_100000000000000007";
const SESSION_ID = "<session>";

/** [name, path, viewport, cookie, options]: before the feed, then after it; a phone shot gets its desk twin. */
const BEFORE = [
  ["games-empty-phone", "/games/", PHONE, SESSION],
  ["games-down-phone", "/games/?state=down", PHONE, SESSION, { status: 503 }],
  ["games-refused-phone", "/games/?state=refused", PHONE, SESSION, { status: 403 }],
];
const MAIN_ONLY = [["games-main-only-phone", "/games/", PHONE, SESSION]];
const AFTER = [
  ["games-list-phone", "/games/", PHONE, SESSION],
  ["games-list-guest-phone", "/games/", PHONE, GUEST],
  ["games-search-phone", "/games/?q=er", PHONE, SESSION],
  ["games-followed-phone", `/games/?followed=${DELVERS}`, PHONE, SESSION],
  ["games-followed-unread-phone", `/games/?followed=${DELVERS}&state=unread`, PHONE, SESSION],
  ["games-game-phone", `/games/${PILOTS}`, PHONE, SESSION],
  ["games-game-guest-phone", `/games/${PILOTS}`, PHONE, GUEST],
  ["games-game-small-art-phone", `/games/${ARENA}`, PHONE, SESSION],
  ["games-not-listed-phone", `/games/${PAINTER}`, PHONE, SESSION, { status: 404 }],
  ["games-tournament-my-sessions-phone", "/tournament/", PHONE, PLAYER],
  ["games-tournament-session-phone", `/tournament/crew/sessions/${SESSION_ID}`, PHONE, SESSION],
];
/** The visitors' Games pages in both languages and looks (#1604): [name, path, cookie, Finnish words]. */
const LANGUAGES = [
  ["games-list", "/games/", SESSION, ["Eniten pelattu täällä"]],
  ["games-game", `/games/${PILOTS}`, SESSION, ["Pelit"]],
];
const twins = (list) =>
  list.flatMap((s) => [s, [s[0].replace(/-phone$/, ""), s[1], DESK, ...s.slice(3)]]);
export const SHOTS = [...twins(BEFORE), ...twins(MAIN_ONLY), ...twins(AFTER)];


const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Polls `test` (a promise of a boolean) up to `tries` times, 2 s apart. */
async function until(what, test, tries = 45) {
  for (let i = 0; i < tries; i++) {
    if (await test().catch(() => false)) return;
    await sleep(2000);
  }
  throw new Error(`${what}: not within ${tries * 2} s`);
}

const ok = (r, what) => {
  if (r.status >= 300) throw new Error(`${what}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};

/** The feed's minute `n` as the bot counts it, a second apart from now (as demo-stack-test-games). */
async function minute(feed, n) {
  const counted_at = new Date(Date.now() + n * 1000).toISOString();
  await sendAsBot(
    "bot.activities.counted",
    { counted_at, interval_seconds: feed.interval_seconds, activities: feed.minutes[n] },
    TENANT,
  );
}

/** Players per game in the event's last hours, the oldest first: one counted minute an hour. */
const HISTORY = [
  [["Space Pilots", 2], ["Racing League", 3], ["Block Builders", 1]],
  [["Space Pilots", 3], ["Racing League", 4], ["Block Builders", 2], ["Tactical Arena", 1]],
  [["Space Pilots", 2], ["Racing League", 6], ["Block Builders", 2], ["Kart Party", 2]],
  [["Space Pilots", 4], ["Racing League", 5], ["Block Builders", 3], ["Kart Party", 1], ["Rhythm Rush", 1]],
  [["Space Pilots", 3], ["Racing League", 4], ["Block Builders", 4], ["Tactical Arena", 2]],
  [["Space Pilots", 5], ["Racing League", 6], ["Block Builders", 3], ["Kart Party", 3]],
  [["Space Pilots", 4], ["Racing League", 7], ["Block Builders", 2], ["Tactical Arena", 3]],
  [["Space Pilots", 6], ["Racing League", 5], ["Block Builders", 4], ["Kart Party", 2], ["Rhythm Rush", 2]],
  [["Space Pilots", 5], ["Racing League", 6], ["Block Builders", 3], ["Tactical Arena", 2]],
  [["Space Pilots", 7], ["Racing League", 5], ["Block Builders", 2], ["Kart Party", 2]],
  [["Space Pilots", 4], ["Racing League", 4], ["Block Builders", 3], ["Tactical Arena", 1]],
];
/** After the feed's surge: Space Pilots still rising, and several games played now. */
const NOW = [["Space Pilots", 9], ["Racing League", 5], ["Block Builders", 3], ["Kart Party", 2], ["Tactical Arena", 2], ["Rhythm Rush", 1]]; // prettier-ignore

const APP_IDS = {
  "Racing League": "100000000000000001", "Space Pilots": "100000000000000002",
  "Block Builders": "100000000000000003", "Tactical Arena": "100000000000000004",
  "Kart Party": "100000000000000005", "Rhythm Rush": "100000000000000008",
}; // prettier-ignore

/** One counted minute of `games` at `at`, as the bot sends it. */
const counted = (at, games) =>
  sendAsBot(
    "bot.activities.counted",
    {
      counted_at: at.toISOString(),
      interval_seconds: 60,
      activities: games.map(([name, players]) => ({ application_id: APP_IDS[name], name, players })),
    },
    TENANT,
  );

/**
 * The event's last hours, one minute an hour (Players today), each alone in its 10 minutes so none
 * starts a surge; then the feed, which makes Space Pilots hot; then a minute with more games on.
 */
async function seed() {
  const feed = JSON.parse(await readFile(new URL("../events/demo/games-feed.json", import.meta.url), "utf8"));
  ok(await api("PUT", "/api/games/featured", { game_ids: [KART, BLOCKS] }), "Main games");
  const hour = 3600_000;
  for (const [i, games] of HISTORY.entries())
    await counted(new Date(Date.now() - (HISTORY.length - i) * hour), games);
  await minute(feed, 0);
  // A stream new to games is found at its next rescan (within 30 s) and read from its start.
  await until("the feed's first games in the catalogue", async () => {
    const r = await api("GET", "/api/games/catalogue");
    return r.status === 200 && r.body.games.some((g) => g.id === PILOTS);
  });
  for (let n = 1; n < feed.minutes.length; n++) await minute(feed, n);
  await until("Space Pilots hot on the Games page", async () =>
    (await page("/games/", SESSION)).includes("Hot now"),
  );
  await counted(new Date(Date.now() + feed.minutes.length * 1000), NOW);
  // The art sweep copies the demo list's pictures (events/demo/games-art) once a minute.
  await until("the demo's game art", async () => {
    const r = await api("GET", "/api/games/catalogue");
    const art = (id) => r.body.games.find((g) => g.id === id)?.art ?? {};
    return art(PILOTS).cover != null && art(ARENA).icon != null && art(BLOCKS).cover != null;
  });
  ok(await api("PUT", `/api/games/catalogue/${PAINTER}/ignored`), "ignoring Pixel Painter");
  const wiki = ok(await api("GET", "/api/games/wiki"), "the wiki setting");
  ok(
    await api("PUT", "/api/games/wiki", {
      revision: wiki.revision,
      main_url: "https://wiki.example.org/wiki/Main_Page",
      example_url: "https://wiki.example.org/wiki/Racing_League",
      example_game_id: RACING,
    }),
    "the wiki setting",
  );
  const note = [
    "**Server:** pilots.example.org:27015",
    "Password: ask at the info desk",
    "",
    "Round 1 starts on the hour.",
    "- Team size 5",
    "- No voice chat in the lobby",
  ].join("\n");
  ok(await api("PUT", `/api/games/catalogue/${PILOTS}/note`, { note }), "the crew's note");
  // The follows need Notify's `game` topic, which games registers at start.
  for (const id of [PILOTS, DELVERS])
    await until(`following ${id}`, async () => {
      const r = await api("PUT", `/api/notify/me/follows/game/${id}`);
      return r.status === 200 || r.status === 201;
    }, 30);
  const s = ok(
    await api("POST", "/api/tournament/sessions", {
      game: { id: PILOTS, name: "Space Pilots" },
      label: "5v5",
      starts_at: new Date(Date.now() + 3 * 3600_000).toISOString(),
      registration_closes_at: new Date(Date.now() + 2 * 3600_000).toISOString(),
      mode: "one_match",
    }),
    "Tournament's session",
  );
  return s.session.id;
}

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
const picked = pickGroups(opts.groups).has("games") ? SHOTS : [];

if (opts["dry-run"]) {
  if (picked.length === 0) process.exit(0);
  console.log(
    `dry run, would ${opts.check ? "check, writing no PNG of a page" : `screenshot into ${opts.out}/`}, after demo-screenshots-games.sql gives the bot the hours played here:`,
  );
  for (const [name, path, { width, height }] of picked)
    console.log(`  ${name}.png  ${at(path)}  (${width}×${height}, the demo feed)`);
  for (const line of languagesListed(LANGUAGES, at)) console.log(line);
  process.exit(0);
}
if (picked.length === 0) process.exit(0);

Object.assign(SCREEN, { host: base.hostname, port: Number(base.port || 80) });
const { chromium } = await import("playwright-core");
mkdirSync(opts.out, { recursive: true });
const failures = [];
let count = 0;
const browser = await chromium.launch();
const fail = (what) => {
  failures.push(what);
  console.log(`FAIL ${what}`);
};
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
const take = async (list, to = (p) => p) => {
  for (const [name, path, viewport, cookie, o = {}] of twins(list))
    await shot(name, to(path), viewport, cookie, { touch: viewport === PHONE, ...o });
};
try {
  await take(BEFORE);
  ok(await api("PUT", "/api/games/featured", { game_ids: [KART, BLOCKS] }), "Main games");
  await take(MAIN_ONLY);
  const session = await seed();
  await take(AFTER, (p) => p.replaceAll(SESSION_ID, session));
  await languagesShots({ demo: event(DEMO_HOST), shot, fail }, "games", LANGUAGES);
} catch (err) {
  fail(`games: ${firstLine(err)}`);
} finally {
  await browser.close();
}
if (failures.length) {
  console.log(`demo-screenshots-games: ${failures.length} failed`);
  process.exit(1);
}
console.log(`demo-screenshots-games: ${count} views in ${opts.out}/`);
