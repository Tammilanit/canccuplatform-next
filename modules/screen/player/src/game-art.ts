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

/** A stable run of numbers from the seed (mulberry32): the hero ground's stars and ridges. */
function numbers(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** A Playing now banner's art: a 320 × 90 strip, the banner's own shape. */
function bannerArt(seed: number): string {
  const h = seed % 360;
  const shift = (seed >>> 9) % 320;
  const stars = STARS.map(
    ([x, y]) => `<circle cx="${(x + shift) % 320}" cy="${y}" r="1.1" fill="#fff" opacity=".7"/>`,
  ).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 90" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x2="1"><stop offset="0" stop-color="hsl(${h} 45% 9%)"/><stop offset="1" stop-color="hsl(${h} 40% 16%)"/></linearGradient><radialGradient id="n" cx=".7" cy=".75" r=".55"><stop offset="0" stop-color="hsl(${h} 80% 62%)" stop-opacity=".75"/><stop offset=".6" stop-color="hsl(${(h + 40) % 360} 70% 40%)" stop-opacity=".25"/><stop offset="1" stop-color="hsl(${h} 70% 30%)" stop-opacity="0"/></radialGradient></defs><rect width="320" height="90" fill="url(#s)"/><rect width="320" height="90" fill="url(#n)"/>${stars}<path d="M0 90V80l40-6 50 8 60-12 70 9 50-7 50 6v12Z" fill="hsl(${h} 35% 7%)" opacity=".8"/></svg>`; // prettier-ignore
}

/**
 * The hot game's ground in the hero (frame r6-02, the PO's review of PR #1299): drawn for a box's
 * own shape, so its stars stay small and sharp where the banner's strip would be scaled about 9 ×.
 * The frame's warm glow where the facts end (the hot game is warm, whatever the game's hue) and
 * its ridges low across the foot; the sky and the ridges in the game's hue.
 */
function heroArt(seed: number): string {
  const [W, H] = [1600, 900];
  const h = seed % 360;
  const next = numbers(seed);
  let stars = "";
  for (let i = 0; i < 40; i++) stars += `<circle cx="${(next() * W).toFixed(0)}" cy="${(next() * H * 0.45).toFixed(0)}" r="${(0.6 + next() * 1.4).toFixed(1)}" fill="#fff" opacity="${(0.3 + next() * 0.5).toFixed(2)}"/>`; // prettier-ignore
  const ridge = (base: number, amp: number, n: number): string => {
    let d = `M0 ${String(H)}L0 ${String(base)}`;
    for (let i = 1; i <= n; i++) d += `L${((W * i) / n).toFixed(0)} ${(base - amp * (0.3 + next() * 0.9) * (i % 2 ? 1 : 0.45)).toFixed(0)}`; // prettier-ignore
    return `${d}L${String(W)} ${String(H)}Z`;
  };
  const ridges = ([[520, 160, 9, 24], [620, 150, 7, 16], [720, 120, 11, 10], [820, 80, 6, 6]] as const)
    .map(([base, amp, n, l]) => `<path d="${ridge(base, amp, n)}" fill="hsl(${h} 38% ${l}%)"/>`)
    .join(""); // prettier-ignore
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${h} 50% 8%)"/><stop offset=".55" stop-color="hsl(${h} 45% 20%)"/><stop offset="1" stop-color="hsl(${h} 50% 34%)"/></linearGradient><radialGradient id="g" cx=".74" cy=".38" r=".35"><stop offset="0" stop-color="#ffd27a" stop-opacity=".8"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#s)"/>${stars}<rect width="${W}" height="${H}" fill="url(#g)"/>${ridges}</svg>`; // prettier-ignore
}

/**
 * The game's art as a `data:` image, which the page's CSP and the card's URL check allow: a
 * banner's strip, or the hot game's ground in its hero (`hero`).
 */
export function gameArt(name: string, shape: "banner" | "hero" = "banner"): string {
  const seed = seedOf(name);
  const svg = shape === "hero" ? heroArt(seed) : bannerArt(seed);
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
      if (typeof game.art_url !== "string") return { ...game, art_url: gameArt(name) };
      // A cover of no known width is never too wide: it keeps its picture, as card art does.
      return typeof game.art_width === "number" ? { ...game, art_fallback: gameArt(name) } : game;
    });
    return { ...view, games };
  }
  const name = nameOf(gameOf(type, view));
  const art = (n: string) => gameArt(n, type === "hot_game" ? "hero" : "banner");
  const given = objectOr(view.card_art);
  if (given !== null) {
    return name === null || typeof given.width !== "number"
      ? view
      : { ...view, card_art: { ...given, fallback: art(name) } };
  }
  if (view.card_art != null) return view;
  return name === null
    ? view
    : { ...view, card_art: { url: art(name), veil: VEIL, generated: true } };
}
