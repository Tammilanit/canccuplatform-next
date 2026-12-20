// The CI stack's game art (LANSTAGE_TOURNAMENT_ART=fake): a Steam header for every game, one
// placeholder picture for every link, and the catalogue as the games module answers it.
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { fakeArt } from "../src/fake-art.js";
import { cleanArt } from "../src/game-art.js";
import type { Games } from "../src/games.js";

const real: Games = {
  catalogue: () => Promise.resolve([{ id: "g_1", name: "Demo Game", cover_url: null }]),
  links: () => Promise.resolve(null),
  art: () => Promise.reject(new Error("asked the store")),
  fetchArt: () => Promise.reject(new Error("asked the network")),
};

describe("the CI stack's game art", () => {
  test("finds a Steam header, or the pasted link's art, without asking the store", async () => {
    const games = fakeArt(real);
    expect(await games.art("Demo Arena", null)).toMatch(/^https:\/\/cdn\..*\/header\.jpg$/);
    expect(await games.art("Demo Arena", "https://store.steampowered.com/app/2310/")).toBe(
      "https://cdn.cloudflare.steamstatic.com/steam/apps/2310/header.jpg",
    );
    expect(await games.catalogue("demo.test")).toHaveLength(1);
  });

  test("reads a picture the copy takes, the size of a Steam header", async () => {
    const bytes = await fakeArt(real).fetchArt("https://cdn.example/a.jpg");
    const clean = await cleanArt(bytes as Buffer);
    expect(clean).not.toBeNull();
    expect(await sharp(clean as Buffer).metadata()).toMatchObject({ width: 460, height: 215 });
  });
});
