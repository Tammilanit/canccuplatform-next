import sharp from "sharp";

/** A game's art as a store serves it: a PNG of `width` × `height`. */
export const artImage = (width: number, height: number): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: "#3a5f8a" } })
    .png()
    .toBuffer();
