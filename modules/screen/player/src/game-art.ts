/**
 * A game's own art where Screen read no cover (#1088, the product owner's decision of 2026-12-12):
 * a night sky with a nebula in the game's own hue where the count stands, a few stars and a ridge,
 * seeded from the game's name. The same game wears the same art on every screen and in the shots
 * (test/stack takes this drawing too), and two games rarely share a hue. No image file and no
 * third-party art; the theme's tint stays for what is not a game. A cover Screen read
 * (`art_url`, `card_art`; src/compose/stage.ts) always wins.
 */
import type { View } from "./widget.js";

/**
 * The veil over a card's generated art: the art is ours and dark, its brightest point the
 * nebula's core, so one veil reads as the server's computed ones do (src/stage/scrim.ts).
 */
const VEIL = 0.72;

const STARS: readonly (readonly [number, number])[] = [
  [40, 30], [96, 62], [150, 20], [212, 74], [262, 34], [300, 96], [128, 110],
]; // prettier-ignore

/** FNV-1a: a stable 32-bit seed from the name, the same in every browser. */
function seedOf(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** The game's art as a `data:` image, which the page's CSP and the card's URL check allow. */
export function gameArt(name: string): string {
  const seed = seedOf(name);
  const h = seed % 360;
  const shift = (seed >>> 9) % 320;
  const stars = STARS.map(
    ([x, y]) => `<circle cx="${(x + shift) % 320}" cy="${y}" r="1.1" fill="#fff" opacity=".7"/>`,
  ).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 90" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x2="1"><stop offset="0" stop-color="hsl(${h} 45% 9%)"/><stop offset="1" stop-color="hsl(${h} 40% 16%)"/></linearGradient><radialGradient id="n" cx=".7" cy=".75" r=".55"><stop offset="0" stop-color="hsl(${h} 80% 62%)" stop-opacity=".75"/><stop offset=".6" stop-color="hsl(${(h + 40) % 360} 70% 40%)" stop-opacity=".25"/><stop offset="1" stop-color="hsl(${h} 70% 30%)" stop-opacity="0"/></radialGradient></defs><rect width="320" height="90" fill="url(#s)"/><rect width="320" height="90" fill="url(#n)"/>${stars}<path d="M0 90V80l40-6 50 8 60-12 70 9 50-7 50 6v12Z" fill="hsl(${h} 35% 7%)" opacity=".8"/></svg>`; // prettier-ignore
  // The SVG holds only ASCII (never the name itself), so btoa encodes it as is.
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

const objectOr = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

const nameOf = (game: unknown): string | null => {
  const name = objectOr(game)?.name;
  return typeof name === "string" && name !== "" ? name : null;
};

/** The game a card shows the art of, as stage.ts `coverOf` picks its cover. */
function gameOf(type: string, view: View): unknown {
  if (type === "hot_game" || type === "countdown") return view.game;
  if (type === "top_games") return Array.isArray(view.games) ? view.games[0] : null;
  if (type === "tournament") return objectOr(view.session)?.game;
  return null;
}

/**
 * The view with the generated art wherever a game's art would show and Screen read no cover:
 * each Playing now banner's `art_url`, and the card's `card_art` of a hot game, a countdown's
 * game, Top games' leader and a tournament session's game. A picture whose own width the view
 * names keeps the generated art beside it (`art_fallback`, `fallback`) for where it would be drawn
 * too wide (art-fit.ts); generated art says so (`generated`).
 */
export function withGameArt(type: string, view: View): View {
  if (type === "now_playing") {
    if (!Array.isArray(view.games)) return view;
    const games = (view.games as unknown[]).map((g) => {
      const game = objectOr(g);
      const name = nameOf(game);
      if (game === null || name === null) return g;
      return typeof game.art_url === "string"
        ? { ...game, art_fallback: gameArt(name) }
        : { ...game, art_url: gameArt(name) };
    });
    return { ...view, games };
  }
  const name = nameOf(gameOf(type, view));
  const given = objectOr(view.card_art);
  if (given !== null) {
    return name === null || typeof given.width !== "number"
      ? view
      : { ...view, card_art: { ...given, fallback: gameArt(name) } };
  }
  if (view.card_art != null) return view;
  return name === null
    ? view
    : { ...view, card_art: { url: gameArt(name), veil: VEIL, generated: true } };
}
