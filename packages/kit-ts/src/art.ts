/**
 * Game art (contracts/games.md, Art; the Games track's L3 note), one implementation for every
 * module that copies art: the art order, reading a picture behind a link, and re-encoding it.
 * Imported as `@lanstage/kit/art`. The kit is linked into a module and pruned to its own
 * dependencies, so it never imports `sharp` itself: the module hands in its own (`pictures`).
 *
 * Screens and pages read images only from the event's hostname (`img-src 'self'`), so art is
 * always copied to the event's files: what a link answers is only ever kept as a re-encoded
 * picture, never shown as it came.
 */
import { isIP } from "node:net";
import type Sharp from "sharp";

/** A picture is used only where it is drawn at most this many times its own width (L3). */
export const MAX_UPSCALE = 1.5;

export const fitsWidth = (own: number | null, drawn: number): boolean =>
  own !== null && drawn <= own * MAX_UPSCALE;

/** A game of Discord's list, as far as its art goes. */
export interface ArtSource {
  /** Discord's application id. */
  id: string;
  steam_sku: string | null;
  icon_hash: string | null;
  cover_image_hash: string | null;
}

export interface ArtOrder {
  /** The square icon, for lists: Discord's application icon. */
  icon: string | null;
  /** The large picture's links, best first, for heroes, cards and banners. */
  large: string[];
}

const STEAM = "https://cdn.cloudflare.steamstatic.com/steam/apps";
const DISCORD = "https://cdn.discordapp.com/app-icons";
const PLAIN = /^[A-Za-z0-9_]{1,64}$/;
const SKU = /^[0-9]{1,10}$/;

/**
 * Lists use the icon; the large picture is Steam's `library_hero.jpg` (3840×1240), then its
 * `capsule_616x353.jpg` through the Steam sku, then Discord's cover. The icon is never a large
 * picture, so a hero never upscales an icon.
 */
export function artOrder(g: ArtSource): ArtOrder {
  const large: string[] = [];
  if (g.steam_sku !== null && SKU.test(g.steam_sku)) {
    large.push(
      `${STEAM}/${g.steam_sku}/library_hero.jpg`,
      `${STEAM}/${g.steam_sku}/capsule_616x353.jpg`,
    );
  }
  const id = /^[0-9]{17,20}$/.test(g.id) ? g.id : null;
  if (id !== null && g.cover_image_hash !== null && PLAIN.test(g.cover_image_hash)) {
    large.push(`${DISCORD}/${id}/${g.cover_image_hash}.png?size=1024`);
  }
  const icon =
    id !== null && g.icon_hash !== null && PLAIN.test(g.icon_hash)
      ? `${DISCORD}/${id}/${g.icon_hash}.png?size=256`
      : null;
  return { icon, large };
}

/** One picture; the screen's own cover limit (modules/screen/src/stage/art.ts). */
const MAX_ART_BYTES = 8 * 1024 * 1024;
const MAX_ART_PIXELS = 40_000_000;
const ART_FORMATS = new Set(["jpeg", "png", "webp"]);
/** The whole read, redirects included: a save may wait for it. */
const READ_DEADLINE_MS = 5000;
const MAX_REDIRECTS = 3;
/** Tournament's edge: larger than any card or stage shows its art (the screen blurs it at 640 px). */
const ART_EDGE = 1280;

/**
 * Whether art may be asked from `url`. A crew member may paste the link, so only https on the
 * default port of a named, dotted host: never an IP address, `localhost` or a one-label name such
 * as the stack's own services.
 */
function mayAsk(url: URL): boolean {
  const host = url.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    isIP(host) === 0 &&
    host.includes(".") &&
    host !== "localhost" &&
    !host.endsWith(".localhost")
  );
}

async function capped(body: ReadableStream<Uint8Array>): Promise<Buffer | null> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.length;
    if (size > MAX_ART_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

/** The bytes behind an art link; null for a link that may not be asked, or anything but a 200. */
export async function readArtLink(
  link: string,
  fetchFn: typeof fetch = fetch,
): Promise<Buffer | null> {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const signal = AbortSignal.timeout(READ_DEADLINE_MS);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!mayAsk(url)) return null;
      // Redirects by hand: each hop is checked as the first link was.
      const res = await fetchFn(url, {
        redirect: "manual",
        signal,
        headers: { accept: "image/*" },
      });
      const to = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && to !== null) {
        await res.body?.cancel();
        url = new URL(to, url);
        continue;
      }
      if (res.status !== 200 || res.body === null) {
        await res.body?.cancel();
        return null;
      }
      return await capped(res.body);
    }
    return null;
  } catch {
    return null;
  }
}

export interface CleanPicture {
  data: Buffer;
  width: number;
  height: number;
}

export interface Pictures {
  /**
   * The picture upright, without metadata, within `edge` px, as WebP (a logo keeps its alpha),
   * with its own size; null: no picture.
   */
  clean: (bytes: Buffer, edge: number) => Promise<CleanPicture | null>;
  /** Tournament's form: within 1280 px, the bytes only. */
  cleanArt: (bytes: Buffer) => Promise<Buffer | null>;
}

/** Cleaning with the module's own `sharp`. */
export function pictures(sharp: typeof Sharp): Pictures {
  const clean = async (bytes: Buffer, edge: number): Promise<CleanPicture | null> => {
    try {
      const meta = await sharp(bytes, { limitInputPixels: false }).metadata();
      if (!ART_FORMATS.has(meta.format) || meta.width * meta.height > MAX_ART_PIXELS) return null;
      const { data, info } = await sharp(bytes, { limitInputPixels: MAX_ART_PIXELS })
        .rotate()
        .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer({ resolveWithObject: true });
      return { data, width: info.width, height: info.height };
    } catch {
      return null;
    }
  };
  return { clean, cleanArt: async (bytes) => (await clean(bytes, ART_EDGE))?.data ?? null };
}
