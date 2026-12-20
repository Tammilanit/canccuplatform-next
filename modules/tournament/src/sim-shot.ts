/**
 * The test run's score screens (test harness H3, #1040; dev only): a plausible end-of-match screen
 * drawn from a reading, sent through the real upload route and registered for the dev reader by
 * the hash of the copy the module stored (dev-reader.ts). The simulator (H1, #1041) and the hub's
 * sample shot use it.
 */
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { withTenant } from "@lanstage/kit";
import type { Db } from "./db.js";
import { registerShot } from "./dev-reader.js";
import type { ReadPlayer, ScreenRead } from "./scoring-sheet.js";

/** One side of the match as the screen shows it: its name and its players' in-game names. */
export interface ShotSide {
  name: string;
  players: string[];
}

/**
 * The sides in finishing order, best first. A side of several players makes it a team game, with
 * team scores; `stranger` adds a name nobody in the match is linked to, so the crew settles it.
 */
export function readingOf(sides: ShotSide[], o: { stranger?: string } = {}): ScreenRead {
  const teamGame = sides.some((s) => s.players.length > 1);
  let n = 0;
  const players: ReadPlayer[] = sides.flatMap((side, place) =>
    side.players.map((name) => {
      const i = n++;
      return {
        name,
        team: teamGame ? side.name : null,
        place: place + 1,
        stats: { kills: Math.max(1, 24 - 3 * i), deaths: 3 + 2 * i },
        unsure: false,
      };
    }),
  );
  if (o.stranger !== undefined)
    players.push({
      name: o.stranger,
      team: null,
      place: null,
      stats: { kills: 2, deaths: 11 },
      unsure: false,
    });
  const teams = teamGame
    ? sides.map((side, place) => ({
        name: side.name,
        score: players
          .filter((p) => p.team === side.name)
          .reduce((t, p) => t + (p.stats.kills ?? 0), 0),
        place: place + 1,
      }))
    : [];
  return { players, teams };
}

const W = 1280;
const H = 720;
/** The smallest row step: its text is then 16 px, the least that reads. */
const MIN_ROW = 22;
const FONT = "DejaVu Sans, Arial, sans-serif";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function svgOf(game: string, reading: ScreenRead): string {
  const id = randomBytes(4);
  // The match id also tints the background: each draw differs even where no font renders.
  const tint = `#2a18${(0x30 + ((id[0] ?? 0) % 0x20)).toString(16)}`;
  const teamGame = reading.teams.length > 0;
  const top = teamGame ? 230 : 190;
  // A large field goes in columns, never in smaller rows: the text keeps a readable size (the
  // reader, and the people looking at the shot, need it).
  const maxRows = Math.floor((H - top - 86) / MIN_ROW);
  const nCols = Math.max(1, Math.ceil(reading.players.length / maxRows));
  const per = Math.ceil(reading.players.length / nCols);
  const rowH = Math.min(44, Math.floor((H - top - 86) / Math.max(1, per)));
  const colW = Math.floor((W - 100) / nCols);
  const rel = teamGame ? [0.017, 0.085, 0.5, 0.8, 0.9] : [0.017, 0.085, 0.8, 0.9];
  const colsAt = (c: number) => rel.map((f) => 50 + c * colW + Math.round(f * colW));
  const head = teamGame ? ["#", "PLAYER", "TEAM", "K", "D"] : ["#", "PLAYER", "K", "D"];
  const text = (x: number, y: number, s: string, size: number, fill = "#e8ecf4", weight = 400) =>
    `<text x="${String(x)}" y="${String(y)}" font-family="${FONT}" font-size="${String(size)}" font-weight="${String(weight)}" fill="${fill}">${esc(s)}</text>`;
  const rows = reading.players.map((p, i) => {
    const cols = colsAt(Math.floor(i / per));
    const y = top + 46 + (i % per) * rowH;
    const cells = [
      p.place === null ? "–" : String(p.place),
      p.name,
      ...(teamGame ? [p.team ?? "–"] : []),
      String(p.stats.kills ?? 0),
      String(p.stats.deaths ?? 0),
    ];
    const band =
      (i % per) % 2 === 0
        ? `<rect x="${String(cols[0] ?? 0)}" y="${String(y - rowH + 12)}" width="${String(colW - 20)}" height="${String(rowH)}" fill="#ffffff" fill-opacity="0.05"/>`
        : "";
    return (
      band +
      cells
        .map((c, k) =>
          text(cols[k] ?? 0, y, c, Math.min(26, rowH - 6), "#e8ecf4", k === 1 ? 700 : 400),
        )
        .join("")
    );
  });
  const strip = teamGame
    ? text(
        70,
        180,
        reading.teams.map((t) => `${t.name} ${String(t.score ?? 0)}`).join("   —   "),
        30,
        "#ffd166",
        700,
      )
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${String(W)}" height="${String(H)}">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#141a2e"/><stop offset="1" stop-color="${tint}"/></linearGradient></defs>
  <rect width="100%" height="100%" fill="url(#bg)"/>
  ${text(70, 80, "MATCH RESULTS", 48, "#ffffff", 700)}
  ${text(70, 120, game, 28, "#9fb3d9")}
  ${text(W - 330, 80, `MATCH ID ${id.toString("hex").toUpperCase()}`, 22, "#6f7fa3")}
  ${strip}
  ${Array.from({ length: nCols }, (_, c) => head.map((h, k) => text(colsAt(c)[k] ?? 0, top, h, 20, "#8a96b5", 700)).join("")).join("")}
  ${rows.join("\n  ")}
</svg>`;
}

/**
 * A PNG of the reading, different on every draw (its match id), so two shots never share a hash.
 * `null`: a shot drawn too blurred and dark for anyone to read.
 */
export async function drawScoreScreen(game: string, reading: ScreenRead | null): Promise<Buffer> {
  const svg = Buffer.from(
    svgOf(game, reading ?? readingOf([{ name: "?", players: ["????????"] }])),
  );
  const image = sharp(svg);
  if (reading === null) image.blur(30).modulate({ brightness: 0.4 });
  return image.png().toBuffer();
}

/** The real routes the simulator sends a shot through, as one of its signed-in people. */
export interface ShotRoutes {
  /** `POST …/score-screens` with the PNG; the new screen's id. */
  upload(image: Buffer): Promise<string>;
  /** `GET /api/tournament/score-screens/{id}/image`: the copy the module stored. */
  stored(screenId: string): Promise<Buffer>;
}

/**
 * Draws, uploads, fetches the stored copy back (the upload is re-encoded, so nothing hidden in the
 * sent file would survive) and registers its hash with what it should read as. The screen's id.
 */
export async function sendSimShot(
  db: Db,
  routes: ShotRoutes,
  o: { tenant: string; session: string; game: string; reading: ScreenRead | null },
): Promise<string> {
  const id = await routes.upload(await drawScoreScreen(o.game, o.reading));
  const stored = await routes.stored(id);
  await withTenant(o.tenant, () => db.tenant((c) => registerShot(c, stored, o.session, o.reading)));
  return id;
}
