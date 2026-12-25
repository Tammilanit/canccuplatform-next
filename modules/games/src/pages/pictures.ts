/**
 * A game's pictures on the Games pages (#1267; the art order, contracts/games.md, Art): the square
 * icon in a list's row, the large picture as the ground of the hot card, a game's cover and the
 * cards of "More games people play here". A large picture is drawn only where it holds up (at most
 * 1.5 times its width); otherwise the ground is the game's generated art with the icon on it at
 * its real size, never upscaled. A game with no art at all wears its generated art everywhere, in
 * a list's row as on its card (#1590, the product owner's choice), never letters.
 */
import { fitsWidth } from "@lanstage/kit/art";
import { html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { Game } from "../model.js";

/** FNV-1a: a stable 32-bit seed from the name, the same everywhere. */
function seedOf(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const STARS: readonly (readonly [number, number])[] = [
  [40, 30], [96, 62], [150, 20], [212, 74], [262, 34], [300, 96], [128, 110],
]; // prettier-ignore

/**
 * The game's generated art as a `data:` image (the page's CSP allows it): the screens' own drawing
 * (modules/screen/player/src/game-art.ts, #1088), a night sky with a nebula in a hue seeded from
 * the name, so a game wears the same art on the screens and in the hub.
 */
export function gameArt(name: string): string {
  const seed = seedOf(name);
  const h = seed % 360;
  const shift = (seed >>> 9) % 320;
  const stars = STARS.map(
    ([x, y]) => `<circle cx="${(x + shift) % 320}" cy="${y}" r="1.1" fill="#fff" opacity=".7"/>`,
  ).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 90" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x2="1"><stop offset="0" stop-color="hsl(${h} 45% 9%)"/><stop offset="1" stop-color="hsl(${h} 40% 16%)"/></linearGradient><radialGradient id="n" cx=".7" cy=".75" r=".55"><stop offset="0" stop-color="hsl(${h} 80% 62%)" stop-opacity=".75"/><stop offset=".6" stop-color="hsl(${(h + 40) % 360} 70% 40%)" stop-opacity=".25"/><stop offset="1" stop-color="hsl(${h} 70% 30%)" stop-opacity="0"/></radialGradient></defs><rect width="320" height="90" fill="url(#s)"/><rect width="320" height="90" fill="url(#n)"/>${stars}<path d="M0 90V80l40-6 50 8 60-12 70 9 50-7 50 6v12Z" fill="hsl(${h} 35% 7%)" opacity=".8"/></svg>`; // prettier-ignore
  // The SVG holds only ASCII (never the name itself), so base64 encodes it as is.
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** A list's square: the icon, else the large picture cropped, else the generated art cropped. */
export function thumb(g: Game): Html {
  return html`<img class="games-thumb" src="${squareOf(g)}" alt="" />`;
}

/** A list's picture of a game: the art order's icon, else its large picture, else the generated art. */
export const squareOf = (g: Game): string => (g.art.icon ?? g.art.cover)?.url ?? gameArt(g.name);

/**
 * A ground drawn `width` px wide at most: the large picture where it holds up, else the generated
 * art with the icon at its real size (`<cls>__icon`, placed by the caller's CSS).
 */
export function ground(g: Game, width: number, cls: string): Html {
  const { cover, icon } = g.art;
  if (cover !== null && fitsWidth(cover.width, width))
    return html`<img class="${cls}__ground" src="${cover.url}" alt="" />`;
  return html`<img class="${cls}__ground" src="${gameArt(g.name)}" alt="" />${
      icon === null
        ? ""
        : html`<img
            class="${cls}__icon"
            src="${icon.url}"
            width="${String(icon.width)}"
            height="${String(icon.height)}"
            alt=""
          />`
    }`;
}
