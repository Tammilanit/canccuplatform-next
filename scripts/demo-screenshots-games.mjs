// The organiser's Games page for scripts/demo-screenshots.mjs (group `games`; #1266, mockups
// plan-organiser-games and the Games pack's 06 and 10): Main games, an ignored tool, the wiki and a
// game's note, set through the games API as the CI session (an event admin), then the page, its
// Links and notes dialog, the Hot games tab, the merge and the ignore asks, each at phone and
// desktop width (amendment 5).
import { SESSION } from "../modules/screen/test/stack/client.mjs";
import { api } from "./demo-screenshots-tournament-http.mjs";
import { DESK, PHONE, firstLine } from "./demo-screenshots-shot.mjs";

// The demo's stand-in for Discord's list (events/demo/games-list.json).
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
  ["games-ignore-phone", `/games/crew/games/${KART}/ignore`, PHONE],
];
/** Every page at both widths: a phone shot gets its desk twin next. */
const SHOTS = LISTED.flatMap((s) => [s, [s[0].replace(/-phone$/, ""), s[1], DESK]]);

export function gamesListed(at) {
  return SHOTS.map(([name, path, { width, height }]) => `  ${name}.png  ${at(path)}  (${width}×${height}, the demo's games)`);
}

const must = async (what, call) => {
  const r = await call;
  if (r.status >= 400) throw new Error(`${what}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};

async function seed() {
  await must("main games", api("PUT", "/api/games/featured", { game_ids: [RACING, PILOTS, BLOCKS, ARENA] }));
  await must("the ignored tool", api("PUT", `/api/games/catalogue/${PAINTER}/ignored`));
  // A game entered by its note: Most played here lists it after the main games.
  await must("a note", api("PUT", `/api/games/catalogue/${RACING}/note`, {
    note: "Server: racing.example.org:27015\nPassword: ask at the info desk\n\nRound 1 starts on the hour.",
  }));
  await must("Kart Party's note", api("PUT", `/api/games/catalogue/${KART}/note`, { note: "Bring a controller." }));
  const wiki = await must("the wiki read", api("GET", "/api/games/wiki"));
  await must("the wiki", api("PUT", "/api/games/wiki", {
    revision: wiki.revision,
    main_url: "https://wiki.example.org/",
    example_url: "https://wiki.example.org/wiki/Racing_League",
    example_game_id: RACING,
  }));
}

export async function gamesShots({ shot, fail }) {
  try {
    await seed();
  } catch (err) {
    fail(`games: ${firstLine(err)}`);
    return;
  }
  for (const [name, path, viewport] of SHOTS) {
    await shot(name, path, viewport, SESSION, { touch: viewport === PHONE });
  }
}
