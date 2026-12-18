// The hub's Games pages for scripts/demo-screenshots.mjs (group `games`; #1267, mockups
// plan-hub-games and the Games pack's 02, 03, 04 and 10), each at phone and desktop width
// (amendment 5): the states before anyone plays (nothing yet, Games down, Main games only, as with
// no Discord server, E7), then the demo's recorded feed (events/demo/games-feed.json) makes Space
// Pilots hot: the list with the hot card for a member and a guest, the search over Discord's list,
// a follow of a game nobody plays here, one game's page with its store button, wiki link and the
// crew's notes (and a guest's, without them), an ignored game's "Not listed here", and Tournament's
// My sessions and session page with the same links and notes (Q5). A shard of its own: the surge
// reaches the screens.
import { readFile } from "node:fs/promises";
import { SESSION } from "../modules/screen/test/stack/client.mjs";
import { sendAsBot } from "./demo-screenshots-bus.mjs";
import { DESK, PHONE, firstLine } from "./demo-screenshots-shot.mjs";
import { api, page } from "./demo-screenshots-tournament-http.mjs";

const PLAYER = "canccu_session=demo-player-1";
const GUEST = null;
const TENANT = "demo";
const RACING = "g_100000000000000001";
const PILOTS = "g_100000000000000002";
const BLOCKS = "g_100000000000000003";
const KART = "g_100000000000000005";
const PAINTER = "g_100000000000000006";
const DELVERS = "g_100000000000000007";
const SESSION_ID = "<session>";

/** [name, path, viewport, cookie, options]: before the feed, then after it; a phone shot gets its desk twin. */
const BEFORE = [
  ["games-empty-phone", "/games/", PHONE, SESSION],
  ["games-down-phone", "/games/?state=down", PHONE, SESSION, { status: 503 }],
];
const MAIN_ONLY = [["games-main-only-phone", "/games/", PHONE, SESSION]];
const AFTER = [
  ["games-list-phone", "/games/", PHONE, SESSION],
  ["games-list-guest-phone", "/games/", PHONE, GUEST],
  ["games-search-phone", "/games/?q=er", PHONE, SESSION],
  ["games-followed-phone", `/games/?followed=${DELVERS}`, PHONE, SESSION],
  ["games-game-phone", `/games/${PILOTS}`, PHONE, SESSION],
  ["games-game-guest-phone", `/games/${PILOTS}`, PHONE, GUEST],
  ["games-not-listed-phone", `/games/${PAINTER}`, PHONE, SESSION, { status: 404 }],
  ["games-tournament-my-sessions-phone", "/tournament/", PHONE, PLAYER],
  ["games-tournament-session-phone", `/tournament/crew/sessions/${SESSION_ID}`, PHONE, SESSION],
];
const twins = (list) =>
  list.flatMap((s) => [s, [s[0].replace(/-phone$/, ""), s[1], DESK, ...s.slice(3)]]);
export const SHOTS = [...twins(BEFORE), ...twins(MAIN_ONLY), ...twins(AFTER)];

export function gamesListed(at) {
  return SHOTS.map(
    ([name, path, { width, height }]) => `  ${name}.png  ${at(path)}  (${width}×${height}, the demo feed)`,
  );
}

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

/** The feed played, Space Pilots hot, the crew's links and notes and the CI session's follows. */
async function seed() {
  const feed = JSON.parse(await readFile(new URL("../events/demo/games-feed.json", import.meta.url), "utf8"));
  ok(await api("PUT", "/api/games/featured", { game_ids: [KART, BLOCKS] }), "Main games");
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

export async function gamesShots({ shot, fail }) {
  const take = async (list, at = (p) => p) => {
    for (const [name, path, viewport, cookie, o = {}] of twins(list))
      await shot(name, at(path), viewport, cookie, { touch: viewport === PHONE, ...o });
  };
  await take(BEFORE);
  try {
    ok(await api("PUT", "/api/games/featured", { game_ids: [KART, BLOCKS] }), "Main games");
  } catch (err) {
    fail(`games: ${firstLine(err)}`);
    return;
  }
  await take(MAIN_ONLY);
  let session;
  try {
    session = await seed();
  } catch (err) {
    fail(`games: ${firstLine(err)}`);
    return;
  }
  await take(AFTER, (p) => p.replaceAll(SESSION_ID, session));
}
