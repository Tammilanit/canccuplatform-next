import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MAX_UPSCALE, artOrder, fitsWidth, pictures } from "../src/art.js";

const { clean: cleanPicture, cleanArt } = pictures(sharp);

const ID = "100000000000000001";

describe("the art order", () => {
  it("a game with a Steam sku: library_hero, then the capsule, then Discord's cover", () => {
    const order = artOrder({ id: ID, steam_sku: "570", icon_hash: "ic", cover_image_hash: "cv" });
    expect(order.icon).toBe(`https://cdn.discordapp.com/app-icons/${ID}/ic.png?size=256`);
    expect(order.large).toEqual([
      "https://cdn.cloudflare.steamstatic.com/steam/apps/570/library_hero.jpg",
      "https://cdn.cloudflare.steamstatic.com/steam/apps/570/capsule_616x353.jpg",
      `https://cdn.discordapp.com/app-icons/${ID}/cv.png?size=1024`,
    ]);
  });

  it("a game without one gets Discord's cover, else no picture; the icon is never a large one", () => {
    expect(
      artOrder({ id: ID, steam_sku: null, icon_hash: "ic", cover_image_hash: "cv" }).large,
    ).toEqual([`https://cdn.discordapp.com/app-icons/${ID}/cv.png?size=1024`]);
    const bare = artOrder({ id: ID, steam_sku: null, icon_hash: "ic", cover_image_hash: null });
    expect(bare.large).toEqual([]);
    expect(
      artOrder({ id: ID, steam_sku: null, icon_hash: null, cover_image_hash: null }).icon,
    ).toBeNull();
  });

  it("a hash or sku that is not plain is left out", () => {
    const odd = artOrder({ id: ID, steam_sku: "57/0", icon_hash: "../x", cover_image_hash: "a?b" });
    expect(odd).toEqual({ icon: null, large: [] });
  });

  it("a picture is drawn at most 1.5 times its own width", () => {
    expect(MAX_UPSCALE).toBe(1.5);
    expect(fitsWidth(1280, 1920)).toBe(true);
    expect(fitsWidth(1280, 1921)).toBe(false);
    expect(fitsWidth(null, 10)).toBe(false);
  });
});

const picture = (width: number, height: number, format: "png" | "jpeg" = "png") =>
  sharp({ create: { width, height, channels: 3, background: "#336699" } })
    .toFormat(format)
    .toBuffer();

describe("cleaning a picture", () => {
  it("re-encodes as WebP within the edge and tells its own size", async () => {
    const out = await cleanPicture(await picture(3840, 1240, "jpeg"), 2560);
    expect(out?.width).toBe(2560);
    expect(out?.height).toBe(827);
    expect((await sharp(out?.data).metadata()).format).toBe("webp");
  });

  it("never enlarges a small picture", async () => {
    const out = await cleanPicture(await picture(233, 233), 2560);
    expect([out?.width, out?.height]).toEqual([233, 233]);
  });

  it("anything that is no picture is null", async () => {
    expect(await cleanPicture(Buffer.from("<html>"), 2560)).toBeNull();
  });

  it("Tournament's form keeps its 1280 px edge", async () => {
    const out = await cleanArt(await picture(3000, 1000));
    expect((await sharp(out ?? Buffer.alloc(0)).metadata()).width).toBe(1280);
  });
});
