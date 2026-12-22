// @vitest-environment happy-dom
// The player's choice of a game's art (#1265; contracts/games.md, Art, L3): a picture is drawn only
// where the drawn width is at most 1.5 times its own, else the generated art (game-art.ts) and,
// for the hot game, the small icon at its real size beside the name.
import { describe, expect, it } from "vitest";
import { MAX_UPSCALE, fitArt, fitsWidth } from "../src/art-fit.js";
import { gameArt } from "../src/game-art.js";
import { drawWidget } from "../src/widget.js";

const COVER = "/api/games/art/c1.webp";
const ICON = "/api/games/art/i1.webp";

/** Lays an element out `width` CSS px wide, as happy-dom lays out nothing. */
function laidOut(el: HTMLElement, width: number): void {
  el.getBoundingClientRect = () => ({ width, height: 100, top: 0, left: 0, right: width, bottom: 100, x: 0, y: 0, toJSON: () => ({}) }); // prettier-ignore
  el.getClientRects = () => [el.getBoundingClientRect()] as unknown as DOMRectList;
  // fitArt reads the width at rest (offsetWidth), not the rect a transform scales.
  Object.defineProperty(el, "offsetWidth", { configurable: true, get: () => width });
}

describe("the player's choice of art", () => {
  it("takes a picture only up to 1.5 times its own width", () => {
    expect(MAX_UPSCALE).toBe(1.5);
    expect(fitsWidth(616, 924)).toBe(true);
    expect(fitsWidth(616, 925)).toBe(false);
    expect(fitsWidth(null, 10)).toBe(false);
  });

  it("never draws a banner's picture wider than 1.5 times its own width", () => {
    const el = drawWidget("now_playing", null, {
      games: [
        { name: "Demo Quest", players: 5, art_url: COVER, art_width: 616 },
        { name: "Demo Racer", players: 4, art_url: COVER, art_width: 2560 },
        { name: "Demo Kart", players: 2 },
      ],
    }, undefined); // prettier-ignore
    document.body.append(el);
    const covers = [...el.querySelectorAll<HTMLImageElement>("img.lanstage-widget__cover")];
    for (const img of covers) laidOut(img, 1000);
    fitArt(el);
    expect(covers.map((i) => i.getAttribute("src"))).toEqual([gameArt("Demo Quest"), COVER, gameArt("Demo Kart")]); // prettier-ignore
    // The box narrows: the small picture is good enough again.
    for (const img of covers) laidOut(img, 900);
    fitArt(el);
    expect(covers[0]?.getAttribute("src")).toBe(COVER);
    el.remove();
  });

  // The page's CSP refuses other hosts; the template's own `src` is checked the same way (tree.ts).
  it("never writes a picture from another host into a banner, and draws the generated art", () => {
    const foreign = "https://elsewhere.example/c1.webp";
    const el = drawWidget("now_playing", null, {
      games: [{ name: "Demo Quest", players: 5, art_url: foreign, art_width: 2560 }],
    }, undefined); // prettier-ignore
    document.body.append(el);
    const cover = el.querySelector<HTMLImageElement>("img.lanstage-widget__cover");
    if (cover !== null) laidOut(cover, 1000);
    fitArt(el);
    expect(cover?.getAttribute("src")).toBe(gameArt("Demo Quest"));
    el.remove();
  });

  it("grounds the hot game on its large picture where it is big enough, else its generated art and the icon", () => {
    const view = {
      game: { id: "g_1", name: "Starfall Rally", cover_url: COVER, cover_width: 1200, icon_url: ICON, icon_width: 128 },
      players: 9,
      card_art: { url: COVER, veil: 0.6, width: 1200 },
    }; // prettier-ignore
    const el = drawWidget("hot_game", null, view, undefined);
    document.body.append(el);
    const art = el.querySelector<HTMLElement>(".lanstage-widget__art");
    if (art === null) throw new Error("no card art");
    laidOut(art, 1700);
    fitArt(el);
    expect(art.style.backgroundImage).toContain(COVER);
    expect(el.dataset.art).toBe("picture");
    laidOut(art, 1900);
    fitArt(el);
    expect(art.style.backgroundImage).toContain(gameArt("Starfall Rally", "hero"));
    expect(el.dataset.art).toBe("generated");
    el.remove();
  });

  it("draws a hot game without a large picture on its generated art with the icon", () => {
    const view = { game: { id: "g_1", name: "Starfall Rally", cover_url: null, icon_url: ICON, icon_width: 128 }, players: 9 }; // prettier-ignore
    const el = drawWidget("hot_game", null, view, undefined);
    expect(el.dataset.art).toBe("generated");
    expect(el.querySelector("img.lanstage-widget__game-icon")?.getAttribute("src")).toBe(ICON);
  });
});
