/**
 * Game art that asks no store: the CI stack (`LANSTAGE_TOURNAMENT_ART=fake`, dev only) finds a Steam
 * header for every game the catalogue lacks and reads the same placeholder picture for every link,
 * so the screenshot jobs show a session's copied art (game-art.ts) offline and alike on every run.
 */
import sharp from "sharp";
import type { Games } from "./games.js";
import { artFromLink, steamHeader } from "./games.js";

/** A Steam header's size (460 × 215): soft diagonal bands, no text, so no font decides its look. */
const PLACEHOLDER = `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="215">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#1f3b63"/><stop offset="0.55" stop-color="#3f7cac"/>
    <stop offset="1" stop-color="#e0a458"/></linearGradient></defs>
  <rect width="460" height="215" fill="url(#g)"/>
  <path d="M-40 215 L180 -5 L260 -5 L40 215 Z M200 215 L420 -5 L470 -5 L250 215 Z"
    fill="#ffffff" fill-opacity="0.12"/>
</svg>`;

export function fakeArt(games: Games): Games {
  let picture: Promise<Buffer> | null = null;
  return {
    catalogue: (host, q) => games.catalogue(host, q),
    links: (host, cookie, id) => games.links(host, cookie, id),
    art: (_name, link) =>
      Promise.resolve(link !== null && link !== "" ? artFromLink(link) : steamHeader("10")),
    fetchArt: () => (picture ??= sharp(Buffer.from(PLACEHOLDER)).png().toBuffer()),
  };
}
