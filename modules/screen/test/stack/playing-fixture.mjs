// "Playing now" as the redesign's frames draw it (#1088; r3-10a, r2-10b, r2-10c, 10a): per game
// the players' names, the trend of its count, and for a box with room the grow step's two
// facts. Handed, as the demo stack has no bot (handed.mjs); the names come on every zone that
// does not switch them off (`show_names`, #1494), so this is what such a zone's screen is given.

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

/**
 * The first `n` games, with no cover: the player draws each its own art from its name
 * (player/src/game-art.ts), as on a live screen. `counts` replaces the first games' players and
 * names (frame 10b's Demo Quest 4 and Demo Racer 3).
 */
export const playingGames = (n, counts = []) =>
  GAMES.slice(0, n).map(([name, players, trend, names, facts], i) => ({
    game_id: `g_${i + 1}`,
    name,
    players: counts[i] ?? players,
    trend,
    names: counts[i] === undefined ? names : names.slice(0, counts[i]),
    ...(facts.length === 0 ? {} : { facts: facts.map((text) => ({ text })) }),
  }));
