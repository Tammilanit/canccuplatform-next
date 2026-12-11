// "Playing now" as the redesign's frames draw it (#1088; r3-10a, r2-10b, r2-10c, 10a): per game
// its art, the players' names, the trend of its count, and for a box with room the grow step's two
// facts. Handed, as the demo stack has no bot (handed.mjs); the names come only where a zone
// opts in with `props.show_names`, so this is what that zone's screen is given.

/** [name, players, trend, names, facts] in the frames' order, busiest first. */
const GAMES = [
  ["Demo Quest", 5, "up", ["Juno", "Pike", "Olli", "Lumi", "Rax"], ["since 21:40 · peak 6 at 22:15", "the most played game tonight · 9 h"]],
  ["Demo Racer", 4, "down", ["Kestrel", "Vega", "Tove", "Rain"], ["since 22:05 · peak 5 at 22:20", "Kestrel's best lap tonight 1:02.4"]],
  ["Demo Tactics", 3, "up", ["Ember", "Sable", "Mika"], []],
  ["Demo Kart", 2, "flat", ["Quill", "Brine"], []],
  ["Demo Farm", 2, "up", ["Wren", "ThisNickIsExactlyThirtyTwoChars!"], []],
  ["Demo Chess", 1, "flat", ["Ash"], []],
  ["Demo Puzzle", 1, "flat", ["Nova"], []],
  ["Demo Rally", 1, "flat", ["Pax"], []],
]; // prettier-ignore

/** Each game's hue, so no two banners share their art (frames r3-10a, 10b: a nebula of its own). */
const HUES = [222, 28, 176, 262, 330, 140, 48, 200];

/**
 * A game's own art, drawn here as the demo's covers are (no third-party images in the repo): a night
 * sky, a nebula in the game's hue on the right, where the count stands, a few stars and a ridge.
 */
export function gameArt(i) {
  const h = HUES[i % HUES.length];
  const stars = [
    [40, 30],
    [96, 62],
    [150, 20],
    [212, 74],
    [262, 34],
    [300, 96],
    [128, 110],
  ]
    .map(
      ([x, y]) => `<circle cx="${(x + i * 37) % 320}" cy="${y}" r="1.1" fill="#fff" opacity=".7"/>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 90" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x2="1"><stop offset="0" stop-color="hsl(${h} 45% 9%)"/><stop offset="1" stop-color="hsl(${h} 40% 16%)"/></linearGradient><radialGradient id="n" cx=".7" cy=".75" r=".55"><stop offset="0" stop-color="hsl(${h} 80% 62%)" stop-opacity=".75"/><stop offset=".6" stop-color="hsl(${(h + 40) % 360} 70% 40%)" stop-opacity=".25"/><stop offset="1" stop-color="hsl(${h} 70% 30%)" stop-opacity="0"/></radialGradient></defs><rect width="320" height="90" fill="url(#s)"/><rect width="320" height="90" fill="url(#n)"/>${stars}<path d="M0 90V80l40-6 50 8 60-12 70 9 50-7 50 6v12Z" fill="hsl(${h} 35% 7%)" opacity=".8"/></svg>`; // prettier-ignore
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/**
 * The first `n` games, each as the view-model carries it once Screen has read its cover; `counts`
 * replaces the first games' players and names (frame 10b's Demo Quest 4 and Demo Racer 3).
 */
export const playingGames = (n, counts = []) =>
  GAMES.slice(0, n).map(([name, players, trend, names, facts], i) => ({
    game_id: `g_${i + 1}`,
    name,
    players: counts[i] ?? players,
    trend,
    names: counts[i] === undefined ? names : names.slice(0, counts[i]),
    art_url: gameArt(i),
    ...(facts.length === 0 ? {} : { facts: facts.map((text) => ({ text })) }),
  }));
