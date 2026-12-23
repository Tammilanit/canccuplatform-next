/**
 * Who plays a game, drawn on its banner (#1088; frames r3-10a, r2-10b and 10a): up to four letter
 * avatars, the first two nicks and "+N" for the rest of the players; where the second nick has no
 * room, it folds into "+N" (who-fit.ts). `names` is the game's players by their nick on the
 * event's Discord, absent where the zone switched names off and for a guest of the hub
 * (contracts/screen.md, Names on a screen), so a game without it draws no one. A template cannot
 * take the first letter of a string or count a list (templates.ts), so the player derives the
 * fields the default template reads, as the clock's text is derived (widget.ts).
 */
type View = Record<string, unknown>;

const AVATARS = 4;
const NICKS = 2;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The first character as one whole letter, also for a name that opens with an emoji. */
const letterOf = (name: string): string =>
  graphemes.segment(name.trim())[Symbol.iterator]().next().value?.segment.toUpperCase() ?? "";

/**
 * A game with `avatars`, `nicks` and `more` where it names its players; the hot game draws five
 * avatars (#1265, r6-01), a banner four.
 */
export function withWho(game: View, avatars = AVATARS): View {
  const named = Array.isArray(game.names)
    ? (game.names as unknown[]).filter((n): n is string => typeof n === "string" && n.trim() !== "") // prettier-ignore
    : [];
  if (named.length === 0) return game;
  const players = typeof game.players === "number" ? game.players : named.length;
  // Only the names drawn count as shown: a game naming fewer players than NICKS counts the rest.
  const more = players - Math.min(NICKS, named.length);
  // The folded form's "+N": every player but the first nick, never fewer than the names given.
  const foldedMore = Math.max(players, named.length) - 1;
  return {
    ...game,
    avatars: named.slice(0, avatars).map((n) => ({ letter: letterOf(n) })),
    nicks: named.slice(0, NICKS).join(", "),
    ...(more > 0 ? { more } : {}),
    // The line with the second nick folded into "+N", for a banner too narrow for both whole
    // (who-fit.ts): a nick is never cut.
    ...(named.length >= NICKS && foldedMore > 0 ? { folded: { nick: named[0], more: foldedMore } } : {}), // prettier-ignore
  };
}

/** The view with `avatars`, `nicks` and `more` on each game that names its players. */
export function withPlayers(view: View): View {
  if (!Array.isArray(view.games)) return view;
  const games = (view.games as View[]).map((game) => withWho(game));
  const players = (view.games as View[]).reduce((sum, g) => sum + (typeof g.players === "number" ? g.players : 0), 0) + othersOf(view); // prettier-ignore
  const count = (n: number, one: string, many: string): string => `${String(n)} ${n === 1 ? one : many}`; // prettier-ignore
  return {
    ...view,
    games,
    total_text: `${count(view.games.length, "game", "games")} · ${count(players, "player", "players")}`,
    playing_text: `${String(players)} playing`,
  };
}

/** The players of the games not listed (contracts/screen.md, `now_playing`, `others`). */
function othersOf(view: View): number {
  const others = view.others as { players?: unknown } | undefined;
  return typeof others?.players === "number" ? others.players : 0;
}
