// @vitest-environment happy-dom
// A game's generated art (#1088, the product owner's decision of 2026-12-12): a game with no cover
// wears a nebula in its own hue, seeded from its name, on every screen and in the shots alike; a
// cover Screen read still wins.
import { describe, expect, it } from "vitest";
import { gameArt, withGameArt } from "../src/game-art.js";
import { drawWidget } from "../src/widget.js";

const svgOf = (url: string): string => atob(url.replace(/^data:image\/svg\+xml;base64,/, ""));
const COVER = "/api/screen/art/aa.webp";

describe("a game's generated art", () => {
  it("gives two games two arts, and the same game the same art twice", () => {
    expect(gameArt("Demo Quest")).not.toBe(gameArt("Demo Racer"));
    expect(gameArt("Demo Quest")).toBe(gameArt("Demo Quest"));
    expect(gameArt("Demo Quest")).toMatch(/^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/);
  });

  it("is a nebula in the game's own hue, not one hue for every game", () => {
    const hues = ["Demo Quest", "Demo Racer", "Demo Tactics", "Demo Kart"].map(
      (name) => /hsl\((\d+) /.exec(svgOf(gameArt(name)))?.[1],
    );
    expect(new Set(hues).size).toBe(hues.length);
  });

  it("draws each Playing now banner without a cover its own art, and keeps a read cover", () => {
    const el = drawWidget("now_playing", null, {
      games: [
        { name: "Demo Quest", players: 5 },
        { name: "Demo Racer", players: 4, art_url: COVER },
      ],
    }, undefined); // prettier-ignore
    const covers = [...el.querySelectorAll("img.lanstage-widget__cover")].map((i) => i.getAttribute("src")); // prettier-ignore
    expect(covers).toEqual([gameArt("Demo Quest"), COVER]);
  });

  // A cover of no known width is never judged too wide (art-fit.ts): it keeps its picture, as card
  // art does (#1412).
  it("gives a Playing now cover the generated art beside it only when its width is known", () => {
    const games = (view: Record<string, unknown>) => view.games as Record<string, unknown>[];
    const unknown = withGameArt("now_playing", { games: [{ name: "Demo Racer", art_url: COVER }] });
    expect(games(unknown)[0]).not.toHaveProperty("art_fallback");
    const known = withGameArt("now_playing", { games: [{ name: "Demo Racer", art_url: COVER, art_width: 600 }] }); // prettier-ignore
    expect(games(known)[0]?.art_fallback).toBe(gameArt("Demo Racer"));
  });

  it.each([
    ["hot_game", { game: { id: "g_1", name: "Demo Quest", cover_url: null }, players: 9 }],
    ["countdown", { game: { id: "g_1", name: "Demo Quest", cover_url: null }, target_at: null }],
    [
      "top_games",
      {
        games: [
          { name: "Demo Quest", hours: 9 },
          { name: "Demo Racer", hours: 4 },
        ],
      },
    ],
    ["tournament", { session: { game: { id: "g_1", name: "Demo Quest", art_url: null } } }],
  ])("puts the game's art behind a %s card with no cover", (type, view) => {
    const art = drawWidget(type, null, view, undefined).querySelector<HTMLElement>(".lanstage-widget__art"); // prettier-ignore
    // The hot game's ground is drawn for its hero's shape (frame r6-02), the others' as a strip.
    expect(art?.style.backgroundImage).toContain(gameArt("Demo Quest", type === "hot_game" ? "hero" : "banner")); // prettier-ignore
  });

  it("keeps the card_art Screen read, and draws none for a card with no game", () => {
    const read = drawWidget("hot_game", null, {
      game: { id: "g_1", name: "Demo Quest" },
      card_art: { url: COVER, veil: 0.8 },
    }, undefined); // prettier-ignore
    expect(read.querySelector<HTMLElement>(".lanstage-widget__art")?.style.backgroundImage).toContain(COVER); // prettier-ignore
    expect(drawWidget("countdown", null, { game: null }, undefined).querySelector(".lanstage-widget__art")).toBeNull(); // prettier-ignore
    expect(drawWidget("stats", null, { online: 4 }, undefined).querySelector(".lanstage-widget__art")).toBeNull(); // prettier-ignore
  });
});
